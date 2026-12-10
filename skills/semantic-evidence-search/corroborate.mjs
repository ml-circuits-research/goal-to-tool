import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {sha256} from '../../knowledge/sha256.mjs';

const maxSentence = 600, maxNeighborhood = 1200, conflictMargin = 2;
const terms = text => new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const isRange = (span, length) => Number.isSafeInteger(span?.start) && Number.isSafeInteger(span?.end) &&
    span.start >= 0 && span.end > span.start && span.end <= length;
const sameSpan = (left, right) => left?.start === right?.start && left?.end === right?.end && left?.text === right?.text;

export function isWhEvidenceQuestion(question) {
    if (typeof question?.text !== 'string' || !question.text.trim() || question.text.length > 512 ||
        typeof question.sop !== 'string' || !question.sop || question.sop.length > 8192) return false;
    const checked = checkSemanticGoal(question.sop);
    if (!checked.ok || checked.wires.find(wire => wire.id === checked.root)?.type !== 'semantic-goal.query') return false;
    const slots = checked.wires.flatMap(wire => wire.slots);
    return !slots.some(slot => slot.key === 'either' || (slot.key === 'polarity' && slot.value === 'asked')) &&
        slots.some(slot => slot.key !== 'polarity' && slot.kind === 'atom' && slot.value === 'asked');
}

const abstain = reason => ({status: 'abstained', reason});
const invalid = reason => ({status: 'invalid', reason});
/** Recheck both reader views and the exact source quote. This verifies span provenance only. */
export function checkCorroboratedSpan(source, proposal) {
    if (typeof source?.text !== 'string' || proposal?.id !== source.id || !isRange(proposal, source.text.length) ||
        proposal.text !== source.text.slice(proposal.start, proposal.end)) return false;
    const {narrow, wide} = proposal.views ?? {};
    if (!isRange(narrow?.range, source.text.length) || !isRange(wide?.range, source.text.length)) return false;
    return sameSpan(proposal, narrow) && sameSpan(proposal, wide) &&
        proposal.start >= narrow.range.start && proposal.end <= narrow.range.end &&
        wide.range.start <= narrow.range.start && wide.range.end >= narrow.range.end &&
        (wide.range.start !== narrow.range.start || wide.range.end !== narrow.range.end) &&
        narrow.range.end - narrow.range.start <= maxSentence &&
        wide.range.end - wide.range.start <= maxNeighborhood &&
        Number.isFinite(narrow.margin) && Number.isFinite(wide.margin) &&
        proposal.margin === Math.min(narrow.margin, wide.margin);
}

async function readView(reader, question, source, {start, end}, signal) {
    const text = source.text.slice(start, end);
    const id = 'user-passage:sha256:' + await sha256(text);
    signal?.throwIfAborted();
    const result = await reader.answer({question, passages: [{id, text, source: 'User-supplied passage'}]}, {signal});
    signal?.throwIfAborted();
    if (result?.status !== 'answered') return null;
    const span = result.evidence;
    if (span?.passageId !== id || !isRange(span, text.length) ||
        span.text !== result.answer || text.slice(span.start, span.end) !== result.answer ||
        !Number.isFinite(result.margin)) throw new RangeError('Reader returned invalid evidence coordinates or margin');
    return {start:span.start + start, end:span.end + start, text:span.text, margin:result.margin, range:{start, end}};
}

/** Read at most three ranked ranges with a local reader implementing the passage QA interface. */
export async function readCorroboratedEvidence({source, question, ranking, reader, signal} = {}) {
    if (!isWhEvidenceQuestion(question)) return invalid('unsupported-question');
    if (typeof source?.id !== 'string' || !source.id || typeof source.text !== 'string' || source.text.length > 10_000 ||
        ranking?.status !== 'ranked' || !Array.isArray(ranking.candidates) || typeof reader?.answer !== 'function') {
        return invalid('missing-source-ranking-or-reader');
    }
    const queryTerms = terms(question.text);
    const candidates = [];
    for (const [order, row] of ranking.candidates.slice(0, 3).entries()) {
        const {neighborhood} = row ?? {};
        if (row?.id !== source.id || !isRange(row, source.text.length) || !isRange(neighborhood, source.text.length) ||
            row.text !== source.text.slice(row.start, row.end) || neighborhood.start > row.start || neighborhood.end < row.end) {
            return invalid('invalid-ranked-range');
        }
        if (row.end - row.start > maxSentence || neighborhood.end - neighborhood.start > maxNeighborhood ||
            (row.start === neighborhood.start && row.end === neighborhood.end)) continue;
        const narrow = await readView(reader, question.text, source, row, signal);
        if (!narrow) continue;
        const wide = await readView(reader, question.text, source, neighborhood, signal);
        if (!wide || !sameSpan(narrow, wide) || ![...terms(narrow.text)].some(term => !queryTerms.has(term))) continue;
        const proposal = {id:source.id, text:narrow.text, start:narrow.start, end:narrow.end, order,
            margin:Math.min(narrow.margin, wide.margin), views:{narrow, wide}};
        if (!checkCorroboratedSpan(source, proposal)) return invalid('invalid-corroboration');
        candidates.push(proposal);
    }
    candidates.sort((left, right) => right.margin - left.margin || left.order - right.order || left.start - right.start);
    const [winner] = candidates;
    if (!winner) return abstain('no-agreement');
    const normalized = text => text.normalize('NFC').toLowerCase();
    if (candidates.some(other => normalized(other.text) !== normalized(winner.text) &&
        winner.margin - other.margin < conflictMargin)) return abstain('distractor-conflict');
    return {status:'proposed', proposal:winner};
}
