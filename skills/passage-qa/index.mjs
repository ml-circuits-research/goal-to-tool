import {unzipSync} from 'fflate';
import {env, InferenceSession, Tensor} from './vendor/ort.mjs';
import {sha256} from '../../knowledge/sha256.mjs';
import {hashes} from './assets.mjs';
import {wordPiece} from './tokenizer.mjs';
import {createPassageReaderV2} from '../passage-reader-v2/index.mjs';

const MAX_PASSAGES = 6, MAX_CONTEXT = 16000, MAX_SEQUENCE = 384, MAX_QUESTION = 64;
const MAX_WINDOWS = 12, BATCH = 4, OVERLAP = 96, MAX_ANSWER = 28, MAX_SPAN = 240;
const DEFAULT_MARGIN = 10, FOCUSED_MARGIN = 8;
const CONFLICT_MARGIN = 2;
const names = Object.keys(hashes);
const decoder = new TextDecoder('utf-8', {fatal: true});
const textField = (value, bound) => typeof value === 'string' && value.trim() && value.length <= bound;
const abstain = (reason, margin) => ({status: 'abstained', reason, ...(Number.isFinite(margin) && {margin})});

async function unpack(input) {
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > 80e6) throw TypeError('Expected a bounded local passage QA ZIP');
    let expanded = 0;
    const files = unzipSync(bytes, {filter(entry) {
        expanded += entry.originalSize;
        if (expanded > 80e6) throw Error('Passage QA ZIP expansion exceeds its budget');
        return names.includes(entry.name);
    }});
    await Promise.all(names.map(async name => {
        if (!files[name] || await sha256(files[name]) !== hashes[name]) throw Error('Passage QA ZIP digest mismatch for ' + name);
    }));
    return files;
}

function eligible({question, passages}) {
    return textField(question, 512) && Array.isArray(passages) && passages.length > 0 &&
        passages.length <= MAX_PASSAGES && passages.every(p => textField(p?.id, 200) && textField(p.text, MAX_CONTEXT) &&
            textField(p.source, 1000) && (p.title === undefined || textField(p.title, 1000)) &&
            (p.url === undefined || textField(p.url, 2000))) &&
        new Set(passages.map(p => p.id)).size === passages.length &&
        passages.reduce((size, p) => size + p.text.length, 0) <= MAX_CONTEXT;
}

const numericTokens = text => new Set(text.toLowerCase().match(/\b[0-9]+\b/gu) ?? []);
function carriesNumbers(question, passage) {
    const numbers = numericTokens(passage);
    return [...numericTokens(question)].every(number => numbers.has(number));
}

function plausibleSpan(question, answer) {
    const q = question.trim().toLowerCase();
    if (/^(?:in )?what year\b/u.test(q)) return /\b[0-9]{3,4}\b/u.test(answer);
    if (/^when\b|^what date\b/u.test(q)) {
        return /[0-9]|\b(?:century|centuries|during|before|after|spring|summer|autumn|winter|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)\b/iu.test(answer);
    }
    return /[\p{L}\p{N}]/u.test(answer);
}

function windowsFor(tokenize, query, passages, question) {
    const width = MAX_SEQUENCE - query.length - 3, windows = [];
    for (const passage of passages) {
        if (!carriesNumbers(question, passage.text)) continue;
        const words = tokenize.pieces(passage.text);
        for (let start = 0; start < words.length;) {
            const block = words.slice(start, start + width);
            windows.push({block, passage});
            if (windows.length > MAX_WINDOWS) return null;
            if (start + width >= words.length) break;
            start += width - OVERLAP;
        }
    }
    return windows;
}

function encodeBatch(batch, query, special) {
    const prefix = [special.CLS, ...query.map(piece => piece.id), special.SEP];
    const width = prefix.length + Math.max(...batch.map(item => item.block.length)) + 1;
    const dims = [batch.length, width];
    const ids = new BigInt64Array(batch.length * width), masks = ids.slice(), segments = ids.slice();
    for (const [i, {block}] of batch.entries()) {
        const base = i * width;
        let cursor = base;
        for (const id of prefix) ids[cursor++] = BigInt(id);
        for (const {id} of block) ids[cursor++] = BigInt(id);
        ids[cursor++] = BigInt(special.SEP);
        masks.fill(1n, base, cursor);
        segments.fill(1n, base + prefix.length, cursor);
    }
    return {width, first: prefix.length, inputs: {
        input_ids: new Tensor('int64', ids, dims),
        attention_mask: new Tensor('int64', masks, dims),
        token_type_ids: new Tensor('int64', segments, dims)
    }};
}

function bestSpan(startLogits, endLogits, {block, passage}, base, first, question) {
    const noAnswer = startLogits[base] + endLogits[base];
    let best = null;
    for (let start = 0; start < block.length; start++) {
        const offset = block[start].start;
        for (let end = start; end < Math.min(block.length, start + MAX_ANSWER); end++) {
            const last = block[end].end;
            if (last - offset > MAX_SPAN) break;
            const margin = startLogits[base + first + start] + endLogits[base + first + end] - noAnswer;
            if (!Number.isFinite(margin) || (best && margin <= best.margin)) continue;
            const text = passage.text.slice(offset, last);
            if (plausibleSpan(question, text)) best = {passage, start: offset, end: last, text, margin};
        }
    }
    return best;
}

let wasmInitialized = false;
/** Local open takes a ZIP byte array. Answering performs no fetch. */
export async function openPassageQA({assets, minimumMargin = DEFAULT_MARGIN} = {}) {
    if (!Number.isFinite(minimumMargin) || minimumMargin < -40 || minimumMargin > 40) {
        throw RangeError('Invalid passage QA answer margin');
    }
    const files = await unpack(assets);
    const tokenize = wordPiece(decoder.decode(files['vocab.txt']));
    if (!wasmInitialized) {
        env.wasm.numThreads = 1;
        env.wasm.proxy = false;
        env.wasm.wasmBinary = files['ort.wasm'];
        wasmInitialized = true;
    }
    const session = await InferenceSession.create(files['model.int8.onnx'], {executionProviders: ['wasm']});
    let closed = false, pending = Promise.resolve();
    async function run(input, signal, margin = minimumMargin) {
        signal?.throwIfAborted();
        if (!eligible(input ?? {})) return abstain('input-budget');
        const {question, passages} = input, query = tokenize.pieces(question);
        if (!query.length || query.length > MAX_QUESTION) return abstain('question-budget');
        const windows = windowsFor(tokenize, query, passages, question);
        if (!windows) return abstain('passage-budget');
        if (!windows.length) return abstain('missing-context');
        const results = [];
        for (let at = 0; at < windows.length; at += BATCH) {
            signal?.throwIfAborted();
            const batch = windows.slice(at, at + BATCH);
            const {first, width, inputs} = encodeBatch(batch, query, tokenize.special);
            const output = await session.run(inputs);
            signal?.throwIfAborted();
            for (const [i, window] of batch.entries()) {
                const candidate = bestSpan(output.start_logits.data, output.end_logits.data, window, i * width, first, question);
                if (candidate) results.push(candidate);
            }
        }
        results.sort((a, b) => b.margin - a.margin);
        const best = results[0];
        if (!best || best.margin < margin) return abstain('low-margin', best?.margin);
        const conflicting = results.find(item => item.passage.id !== best.passage.id &&
            item.text.normalize('NFC').toLowerCase() !== best.text.normalize('NFC').toLowerCase() &&
            item.margin >= margin && best.margin - item.margin < CONFLICT_MARGIN);
        if (conflicting) return abstain('conflicting-passages', best.margin);
        const {id: passageId, source, title, url} = best.passage;
        return {status: 'answered', answer: best.text, margin: best.margin,
            confidence: 1 / (1 + Math.exp(-(best.margin - margin))),
            evidence: {passageId, source, ...(title && {title}), ...(url && {url}),
                start: best.start, end: best.end, text: best.text}};
    }
    const focus = createPassageReaderV2({
        reader: {answer: async () => abstain('observed-first-pass-miss')},
        focusedReader: {answer: (input,{signal} = {}) => run(input,signal,FOCUSED_MARGIN)},
        policy: 'rescue',
    });
    async function focused(input, signal) {
        signal?.throwIfAborted();
        const passage = input?.passages?.length === 1 && input.passages[0];
        if (passage?.sourceType !== 'user' || !eligible(input) ||
            passage.id !== 'user-passage:sha256:' + await sha256(passage.text))
            return abstain('ineligible-selected-source');
        return focus.answer(input,{signal});
    }
    function enqueue(work) {
        if (closed) throw Error('Passage QA is closed');
        const operation = pending.then(work);
        pending = operation.catch(() => {});
        return operation;
    }
    return {
        answer(input,{signal} = {}) { return enqueue(() => run(input,signal)); },
        focusAnswer(input,{signal} = {}) { return enqueue(() => focused(input,signal)); },
        async close() {
            if (closed) return;
            closed = true;
            await pending;
            await session.release();
        },
    };
}
