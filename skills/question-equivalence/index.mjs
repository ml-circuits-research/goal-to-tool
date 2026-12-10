import {readRecords} from './archive.mjs';
import {describe, features, makeCandidateIndex, probability} from './ranking.mjs';
import {normalizeQuestion} from '../qa-retrieval/index.mjs';
import {citationOf, source} from '../qa-retrieval/provenance.mjs';
import {coefficients, minimumScore} from './model.mjs';

export function createQuestionEquivalence(records, model = {coefficients, minimumScore}) {
    const index = makeCandidateIndex(records), duplicates = new Map();
    for (const [id, record] of records.entries()) {
        const key = normalizeQuestion(record.question);
        if (!duplicates.has(key)) duplicates.set(key, []);
        duplicates.get(key).push(id);
    }
    function rank(text) {
        if (typeof text !== 'string' || !text.trim() || text.length > 512 || text.trim().slice(0, -1).includes('?')) return [];
        const query = describe(text);
        if (!/^(?:who|what|when|where|which|how|whom|whose|why)$/u.test(query.all[0]) || !query.kind || !query.core.length ||
            /\b(?:currently|current|latest|now|today|yesterday|tomorrow|(?:this|last|next) (?:year|month|week))\b/iu.test(text)) return [];
        return index.fetch(query).map(candidate => {
            const form = index.forms[candidate.id];
            const values = features(query, form, index.weights);
            const score = probability(values, model.coefficients);
            return {...candidate, score, admissible: values[1] && values[2] && values[3] && values[4]};
        }).sort((a, b) => b.score - a.score || b.lexical - a.lexical || a.id - b.id);
    }
    function decide(ranked, threshold = model.minimumScore) {
        const equivalent = ranked.filter(candidate => candidate.admissible && candidate.score >= threshold);
        if (!equivalent.length) return {status: 'unmatched', candidates: []};
        const ids = [...new Set(equivalent.flatMap(({id}) => duplicates.get(normalizeQuestion(records[id].question))))];
        const first = records[ids[0]];
        const normalizeAnswer = answer => answer.normalize('NFC').toLowerCase().trim();
        const compatible = first.answer.find(answer => ids.every(id => records[id].answer.some(
            candidate => normalizeAnswer(candidate) === normalizeAnswer(answer))));
        if (compatible === undefined) return {status: 'ambiguous', candidates: []};
        const scoreById = new Map(equivalent.map(candidate => [candidate.id, candidate.score]));
        const candidates = ids.slice(0, 8).map(id => {
            const record = records[id], line = id + 1;
            const matching = duplicates.get(normalizeQuestion(record.question));
            return {
                answer: record.answer.find(answer => normalizeAnswer(answer) === normalizeAnswer(compatible)),
                sourceQuestion: record.question, source, citation: citationOf(line), recordId: 'nq-open-train:' + line,
                score: Math.max(...matching.map(id => scoreById.get(id) ?? 0))
            };
        });
        return {status: 'equivalent', candidates};
    }
    return {rank, decide, lookup: text => decide(rank(text))};
}

export async function loadQuestionEquivalence(bytes) {
    const ranker = createQuestionEquivalence(await readRecords(bytes));
    return Object.freeze({lookup: ranker.lookup});
}
