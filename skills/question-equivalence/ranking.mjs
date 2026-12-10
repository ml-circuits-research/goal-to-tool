import {normalizeQuestion} from '../qa-retrieval/index.mjs';

const functionWords = new Set('a an the in of on at by for to is was are were be do does did has have had can could would will please tell me i you know what who when where which whom whose'.split(' '));
const scopeWords = new Set('not no never except without before after until since first last only between most least from to and or with under over former current would was is were are will in on at by for against during within outside beyond'.split(' '));
const relationGroups = [
    ['write', 'written', 'wrote', 'author', 'authored'],
    ['direct', 'directed', 'director'],
    ['produce', 'produced', 'producer'],
    ['make', 'made', 'maker'],
    ['create', 'created', 'creator'],
    ['invent', 'invented', 'inventor'],
    ['found', 'founded', 'founder'],
    ['compose', 'composed', 'composer'],
    ['sing', 'sung', 'sang', 'singer'],
    ['born', 'birth', 'birthplace'],
    ['die', 'died', 'death'],
    ['act', 'played', 'plays', 'actor'],
    ['movie', 'film', 'picture'],
    ['capital', 'capital-city'],
];
const relation = new Map(relationGroups.flatMap(group => group.map(token => [token, group[0]])));
const role = new Set(relationGroups.slice(0, 12).map(group => group[0]));
const tokens = text => normalizeQuestion(text).match(/[\p{L}\p{N}]+/gu) ?? [];
const unique = values => [...new Set(values)];
const coverage = (left, right) => left.filter(value => right.includes(value)).length / (left.length || 1);
const eq = (left, right) => Number(left.length === right.length && left.every((value, i) => value === right[i]));

export function describe(text) {
    const all = tokens(text).join(' ').replace(/^(?:(?:could|can) you tell me|please tell me|i would like to know) /u, '').replace(/^in (?=(?:what|which) year )/u, '').split(' ');
    const wh = all.find(token => /^(who|what|when|where|which|how|whom|whose|why)$/u.test(token)) ?? '';
    const kind = all.includes('year') && ['when', 'what', 'which'].includes(wh) ? 'when' :
        all.includes('person') && ['who', 'which', 'what'].includes(wh) ? 'who' : wh;
    const core = all.filter(token => !functionWords.has(token) &&
        !(kind === 'when' && token === 'year') && !(kind === 'who' && token === 'person')).map(token => relation.get(token) ?? token);
    const adjacent = all.slice(1).map((token, index) => all[index] + ' ' + token);
    return {
        all, core, adjacent, kind,
        scope: all.filter(token => scopeWords.has(token) || /^\d+$/u.test(token)),
        roles: core.filter(token => role.has(token))
    };
}

export function features(a, b, weights) {
    const left = unique(a.core), right = unique(b.core);
    const overlap = left.filter(token => right.includes(token));
    const weighted = list => list.reduce((sum, token) => sum + (weights.get(token) ?? 10), 0);
    const sum = weighted(overlap);
    return [1, Number(a.kind === b.kind && a.kind !== ''), eq(a.scope, b.scope), eq(a.roles, b.roles),
        eq(a.core, b.core), coverage(left, right), coverage(right, left),
        sum / Math.max(1e-9, weighted(left)), sum / Math.max(1e-9, weighted(right)),
        coverage(a.adjacent, b.adjacent), coverage(b.adjacent, a.adjacent),
        eq(a.core.filter(token => right.includes(token)), b.core.filter(token => left.includes(token))),
        Math.min(a.core.length, b.core.length) / Math.max(1, a.core.length, b.core.length)];
}

export function makeCandidateIndex(records) {
    const forms = records.map(record => describe(record.question));
    const posting = new Map();
    for (const [id, form] of forms.entries()) {
        for (const term of unique(form.core)) {
            if (!posting.has(term)) posting.set(term, []);
            posting.get(term).push(id);
        }
    }
    const weights = new Map([...posting].map(([term, docs]) => [term, Math.log1p(records.length / docs.length)]));
    const norms = forms.map(form => unique(form.core).reduce((sum, term) => sum + weights.get(term) ** 2, 0));
    function fetch(form, limit = 24) {
        const overlap = new Map();
        let norm = 0;
        for (const term of unique(form.core)) {
            const square = (weights.get(term) ?? 10) ** 2;
            norm += square;
            for (const id of posting.get(term) ?? []) overlap.set(id, (overlap.get(id) ?? 0) + square);
        }
        return [...overlap].map(([id, shared]) => ({id, lexical: shared / Math.sqrt(norm * norms[id])}))
            .sort((a, b) => b.lexical - a.lexical || a.id - b.id).slice(0, limit);
    }
    return {forms, weights, fetch};
}

export const probability = (values, coefficients) => 1 / (1 + Math.exp(-values.reduce((sum, value, i) => sum + value * coefficients[i], 0)));
