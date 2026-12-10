import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkSemanticGoal} from '../../../../lib/semantic-goal.mjs';

const previous = 'tmp/source-proposition-transfer/';
const output = 'tmp/evidence-window-transfer/';
const build = 'nlu-demo/docs/build/agent/';
const sha = input => createHash('sha256').update(input).digest('hex');
const inputs = {};
async function readInput(name) {
    const bytes = await readFile(previous + name);
    inputs[name] = sha(bytes);
    return JSON.parse(bytes);
}
const terms = text => new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const {stories} = await readInput('round9-readings.json');
const turns = await readInput('round9-turns.json');
const ranks = await readInput('round9-predictions.json');
const byKey = new Map(ranks.map(row => [row.key, row]));
const byStory = new Map(stories.map(row => [row.source.id, row]));
if (turns.length !== 269 || byKey.size !== 269 || !turns.every(turn=>byKey.has(turn.key))) throw Error('Unexpected cohort');

function gate(turn) {
    if (turn.failed || turn.verified.length || !['needs_input','tool_stopped'].includes(turn.traceStatus)) return 'baseline-ineligible';
    if (!turn.semantic || turn.semantic.length > 8192) return 'missing-semantic';
    const parsed = checkSemanticGoal(turn.semantic);
    if (!parsed.ok || parsed.wires.find(wire => wire.id === parsed.root).type !== 'semantic-goal.query') return 'invalid-or-non-query';
    const slots = parsed.wires.flatMap(wire=>wire.slots);
    if (slots.some(slot=>slot.key==='either' || (slot.key==='polarity' && slot.value==='asked'))) return 'polar-or-alternative';
    if (!slots.some(slot=>slot.key!=='polarity' && slot.kind==='atom' && slot.value==='asked')) return 'no-explicit-asked-role';
    return null;
}

const moduleBytes = await readFile(build+'passage-qa.mjs');
const assets = await readFile(build+'passage-qa-assets.zip');
globalThis.fetch = async () => { throw Error('This run only permits local model assets'); };
const {openPassageQA} = await import(pathToFileURL(resolve(build+'passage-qa.mjs')));
const started = performance.now();
const reader = await openPassageQA({assets});
const initializationMs = performance.now() - started;
const rows = [];
let reads = 0;
async function readRange(turn, source, range) {
    const text = source.text.slice(range.start, range.end);
    const id = 'user-passage:sha256:'+sha(text);
    reads++;
    const observed = await reader.answer({question:turn.text,passages:[{id, text,source:'User-supplied passage'}]});
    const span = observed?.evidence;
    if (observed?.status !== 'answered') return {reason: observed?.reason ?? 'no-proposal'};
    if (id !== span?.passageId || !Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) ||
        span.start < 0 || span.end > text.length || span.end <= span.start || span.text !== observed.answer ||
        text.slice(span.start,span.end) !== observed.answer) throw Error('Invalid reader coordinates');
    return {start:range.start+span.start,end:range.start+span.end,text:span.text,margin:observed.margin};
}
try {
    for (const turn of turns) {
        const reject = gate(turn);
        if (reject) { rows.push({key:turn.key,status:reject}); continue; }
        const begin = performance.now();
        const {source,assertions} = byStory.get(turn.id);
        const queryTerms = terms(turn.text);
        const candidates = [], windows = [];
        for (const [order,index] of byKey.get(turn.key).ranks.combined.slice(0,3).entries()) {
            const sentence = assertions[index];
            if (!sentence || sentence.text !== source.text.slice(sentence.start,sentence.end)) throw Error('Invalid saved sentence');
            const neighborhood = {start:assertions[Math.max(0,index-1)].start,end:assertions[Math.min(assertions.length-1,index+1)].end};
            if (sentence.end - sentence.start > 600 || neighborhood.end - neighborhood.start > 1200 ||
                (sentence.start===neighborhood.start && sentence.end===neighborhood.end)) continue;
            const narrow = await readRange(turn,source,sentence);
            const wide = narrow.reason ? null : await readRange(turn,source,neighborhood);
            windows.push({index,order,narrow,wide,range:[sentence.start,sentence.end],neighborhood:[neighborhood.start,neighborhood.end]});
            if (!wide || wide.reason || wide.start !== narrow.start || wide.end !== narrow.end || wide.text !== narrow.text ||
                ![...terms(narrow.text)].some(term=>!queryTerms.has(term))) continue;
            candidates.push({...narrow, margin:Math.min(narrow.margin,wide.margin), index, order});
        }
        const sorted = [...candidates].sort((a,b)=>b.margin-a.margin || a.order-b.order || a.start-b.start);
        const winner = sorted[0];
        const conflict = winner && sorted.some(other=>other.text.normalize('NFC').toLowerCase()!==winner.text.normalize('NFC').toLowerCase() &&
            winner.margin-other.margin<2);
        const proposal = winner && !conflict ? winner : null;
        rows.push({key:turn.key,status:proposal?'proposed':conflict?'distractor-conflict':'no-agreement',
            proposal,windows,ms:performance.now()-begin});
    }
} finally {
    await reader.close();
}
const prediction = {inputs,assetsSha256:sha(assets),moduleSha256:sha(moduleBytes),protocolSha256:sha(await readFile(output+'PROTOCOL.md')),
    initializationMs,reads,elapsedMs:performance.now()-started,rows};
const json = JSON.stringify(prediction,null,2)+'\n';
await writeFile(output+'predictions-frozen.json',json,{flag:'wx'});
console.log(JSON.stringify({prediction:sha(json),initializationMs,reads,elapsedMs:prediction.elapsedMs,
    counts:Object.fromEntries([...new Set(rows.map(row=>row.status))].map(status=>[status,rows.filter(row=>row.status===status).length]))}));
