import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';

const weight = 0.35;
const words = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const unique = items => [...new Set(items)];
const omitted = new Set(['concept', 'tense', 'polarity', 'aspect']);
const nominal = new Set(['concept', 'name']);
const bounded = (number, min, max) => Number.isSafeInteger(number) && number >= min && number <= max;
const textWithin = (text, limit) => typeof text === 'string' && text.length <= limit &&
    !/[\uD800-\uDFFF]/u.test(text);
const wellFormedBoundary = (text, index) => {
    const unit = text.charCodeAt(index);
    return !(unit >= 0xdc00 && unit <= 0xdfff);
};
const hasRange = ({start, end}, text) => bounded(start, 0, text.length - 1) &&
    bounded(end, start + 1, text.length) && wellFormedBoundary(text, start) && wellFormedBoundary(text, end);

function semanticReading(sop) {
    if (sop === undefined || sop === '') return {status: 'missing', terms: []};
    const parsed = checkSemanticGoal(sop);
    if (!parsed.ok) return {status: 'invalid', terms: []};
    const byId = new Map(parsed.wires.map(wire => [wire.id, wire]));
    const terms = [];
    for (const wire of parsed.wires) {
        if (typeof wire.attrs.concept !== 'string') continue;
        const event = wire.attrs.concept.toLowerCase();
        terms.push('event:' + event);
        for (const slot of wire.slots) {
            if (omitted.has(slot.key)) continue;
            const nested = slot.kind === 'ref' ? byId.get(slot.value.$ref) : null;
            const values = nested
                ? nested.slots.filter(value => value.kind === 'string' && nominal.has(value.key)).map(value => value.value)
                : slot.kind === 'string' ? [slot.value] : [];
            for (const value of values) {
                for (const term of unique(words(value))) terms.push(event + '/' + slot.key + ':' + term);
            }
        }
    }
    return {status: terms.length ? 'usable' : 'no-tuples', terms: unique(terms)};
}

function bm25(query, documents) {
    const frequencies = documents.map(document => {
        const map = new Map();
        for (const word of document) map.set(word, (map.get(word) ?? 0) + 1);
        return map;
    });
    const mean = documents.reduce((sum, terms) => sum + terms.length, 0) / documents.length || 1;
    const scores = documents.map(() => 0);
    for (const term of unique(query)) {
        const frequency = frequencies.map(map => map.get(term) ?? 0);
        const df = frequency.filter(Boolean).length;
        const idf = Math.log1p((documents.length - df + .5) / (df + .5));
        for (const [index, tf] of frequency.entries()) {
            scores[index] += idf * tf * 2.2 / (tf + 1.2 * (.25 + .75 * documents[index].length / mean));
        }
    }
    const max = Math.max(...scores);
    return max ? scores.map(score => score / max) : scores;
}

function verifiedPrior(priorReceipts, source, turn) {
    for (let age = 1; age <= 3 && age < turn; age++) {
        const atTurn = priorReceipts.filter(receipt => receipt?.turn === turn - age && receipt.verified === true &&
            receipt.id === source.id && hasRange(receipt, source.text) &&
            (receipt.text === undefined || receipt.text === source.text.slice(receipt.start, receipt.end)));
        const [receipt] = atTurn;
        if (!receipt) continue;
        if (atTurn.some(other => other.start !== receipt.start || other.end !== receipt.end)) return null;
        const {id, start, end} = receipt;
        return {id, start, end, turn: receipt.turn, age};
    }
    return null;
}

/**
 * Rank literal ranges within one selected, immutable source. Prior receipts are
 * host-owned verified observations, never candidate spans or user-provided claims.
 */
export function rankSemanticEvidence({source, assertions, question, turn, priorReceipts = [], limit = 5} = {}) {
    const invalid = reason => ({status: 'invalid', reason, candidates: [], priorReceipt: null});
    if (!source?.id || !textWithin(source.id, 256) || !textWithin(source.text, 10_000) || !source.text.trim()) {
        return invalid('invalid-source');
    }
    if (!question || !textWithin(question.text, 1000) || !question.text.trim() ||
        (question.sop !== undefined && !textWithin(question.sop, 8192))) return invalid('invalid-question');
    if (!bounded(limit, 1, 256) || !Array.isArray(priorReceipts) || priorReceipts.length > 64 ||
        (turn !== undefined && !bounded(turn, 1, Number.MAX_SAFE_INTEGER)) ||
        (priorReceipts.length && turn === undefined)) return invalid('invalid-options');
    if (!Array.isArray(assertions) || !bounded(assertions.length, 1, 256)) return invalid('invalid-sentences');

    let previousEnd = 0, semanticBytes = 0;
    for (const sentence of assertions) {
        if (!sentence || !hasRange(sentence, source.text) || sentence.start < previousEnd ||
            sentence.text !== source.text.slice(sentence.start, sentence.end) || !sentence.text.trim()) {
            return invalid('invalid-sentence-range');
        }
        if (source.text.slice(previousEnd, sentence.start).trim()) return invalid('non-whitespace-gap');
        previousEnd = sentence.end;
        const goals = sentence.goals === undefined ? [] : sentence.goals;
        if (!Array.isArray(goals) || goals.length > 16 || goals.some(sop => !textWithin(sop, 8192))) {
            return invalid('invalid-sentence-goals');
        }
        for (const sop of goals) semanticBytes += sop.length;
        if (semanticBytes > 512_000) return invalid('semantic-input-limit');
    }
    if (source.text.slice(previousEnd).trim()) return invalid('non-whitespace-gap');

    const questionReading = semanticReading(question.sop);
    const sentenceReadings = assertions.map(sentence => (sentence.goals ?? []).map(semanticReading));
    const documents = assertions.map(sentence => words(sentence.text));
    const lexical = bm25(words(question.text), documents);
    const semantic = bm25(questionReading.terms, sentenceReadings.map(readings => readings.flatMap(reading => reading.terms)));
    const priorReceipt = verifiedPrior(priorReceipts, source, turn);
    const history = bm25(priorReceipt ? words(source.text.slice(priorReceipt.start, priorReceipt.end)) : [], documents);
    const candidates = assertions.map(({start, end, text}, index) => {
        const components = {lexical: lexical[index], semantic: semantic[index], history: history[index]};
        const score = components.lexical + weight * components.semantic +
            (priorReceipt ? weight * components.history / priorReceipt.age : 0);
        const readings = sentenceReadings[index];
        const neighborhood = {start: assertions[Math.max(0, index - 1)].start,
            end: assertions[Math.min(assertions.length - 1, index + 1)].end};
        return {id: source.id, start, end, text, neighborhood, score, components, signal: score > 0 ? 'matched' : 'missing',
            pedigree: {
                questionSemantic: questionReading.status,
                sentenceSemantic: !readings.length ? ['missing'] : unique(readings.map(reading => reading.status)),
                priorReceipt: components.history > 0 ? priorReceipt : null
            }};
    }).sort((left, right) => right.score - left.score || left.start - right.start).slice(0, limit);
    return {status: 'ranked', candidates, priorReceipt, hasSignal: candidates.some(candidate => candidate.signal === 'matched')};
}
