import {readZipFiles} from '../../knowledge/zip-files.mjs';
import {sha256} from '../../knowledge/sha256.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';
import {citationOf, datasetLicense, revision, rows, source, sourceSha256, sourceURL} from './provenance.mjs';

const TOOL = 'knowledge.answer-question';
const WH = /^(?:who|what|when|where|which|why|how|whose|whom)\s/u;
const WRAPPER = /^(?:please tell me|could you tell me|can you tell me|i would like to know)\s+/u;
const VOLATILE = /\b(?:now|today|currently|current|latest|tomorrow|yesterday|(?:this|last|next) (?:week|month|year))\b/u;
const DEICTIC = /\b(?:this|that|these|those) (?:person|place|thing|one|day|week|year)\b/u;
const STOP = new Set(['a', 'an', 'the', 'is', 'was', 'are', 'were', 'in', 'of', 'on', 'by', 'at', 'for', 'to',
    'does', 'did', 'do', 'has', 'have', 'had', 'who', 'what', 'which', 'where', 'when', 'why', 'how', 'with']);
const LIMIT = 0.84;
const MARGIN = 0.04;

export const normalizeQuestion = text => text.normalize('NFC').trim().replace(/\s+/gu, ' ').replace(/\s*\?$/u, '').toLowerCase();
const terms = text => [...new Set((text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? []).filter(word => !STOP.has(word)))];
const questionClass = text => text.startsWith('which person ') ? 'who' : year.test(text) ? 'when' : text.split(' ', 1)[0];
const protectedScope = text => (text.match(/\b(?:[0-9]+|no|not|never|without|except|before|after|from|to|between|since|until)\b/gu) ?? []).join(' ');

function sameSharedOrder(query, candidate) {
    const other = terms(candidate);
    const left = query.filter(word => other.includes(word));
    const right = other.filter(word => query.includes(word));
    return left.every((word, i) => word === right[i]);
}

function standAlone(sop) {
    if (typeof sop !== 'string' || sop.length > 8192 || !checkSemanticGoal(sop).ok) return false;
    const wires = parseSop(sop).wires;
    return wires[0]?.type === 'semantic-goal.query' && wires.every(wire => ['semantic-goal.query', 'semantic-goal.info'].includes(wire.type) &&
        !['given', 'depends', 'inferred', 'speaker', 'condition', 'concession', 'exception'].some(key => wire[key] !== undefined));
}

const author = /^who (?:wrote|is the author of) (.+)$/u;
const year = /^(?:in )?what year ((?:did|was|were|is|are|had|has|have|will) .+)$/u;
const scopeWords = /\b(?:of|in|for|at|as|on|from|to|by|or|and|before|after|against|since|except|not|never|without|with|during|if|when|where|which|who|than)\b/u;
const literalEntity = name => /^[\p{L}\p{N}][\p{L}\p{N} -]{0,120}$/u.test(name) &&
    !scopeWords.test(name) && !/\b[0-9]{4}\b/u.test(name);

// Each pattern consumes the full question. Keys retain the requested relation
// and verbatim entity or clause. Qualified or coordinated entities are excluded.
function createEquivalence(roles) {
    const role = '(' + roles.join('|') + ')';
    const ofRole = new RegExp('^what is the ' + role + ' of (.+)$', 'u');
    const hasRole = new RegExp("^what is (.+)['’]s " + role + '$', 'u');
    return text => {
        const temporal = year.exec(text);
        if (temporal) return JSON.stringify(['year', temporal[1]]);
        const writer = author.exec(text);
        if (writer && literalEntity(writer[1])) return JSON.stringify(['author', writer[1]]);
        const of = ofRole.exec(text), possessive = hasRole.exec(text);
        const parts = of ? [of[1], of[2]] : possessive ? [possessive[2], possessive[1]] : null;
        return parts && literalEntity(parts[1]) ? JSON.stringify(parts) : null;
    };
}

function questionText(text) {
    if (typeof text !== 'string' || text.length > 1024) return null;
    const query = normalizeQuestion(text);
    const unwrapped = query.replace(WRAPPER, '');
    const root = unwrapped === query ? query :
        unwrapped.replace(/^(?:"([^"]+)"|“([^”]+)”)$/u, (_, plain, curly) => normalizeQuestion(plain ?? curly));
    return (WH.test(root) || year.test(root)) && !root.includes('?') && !VOLATILE.test(root) && !DEICTIC.test(root) ? {query, root} : null;
}

export function isQuestionCandidate(sop, text) {
    return questionText(text) !== null && standAlone(sop);
}

function createIndex(records, roles) {
    const equivalence = createEquivalence(roles);
    const exact = new Map(), equivalents = new Map(), posting = new Map(), docNorm = [];
    for (const [id, record] of records.entries()) {
        const key = normalizeQuestion(record.question);
        if (!exact.has(key)) exact.set(key, []);
        exact.get(key).push(id);
        const pattern = equivalence(key);
        if (pattern) {
            if (!equivalents.has(pattern)) equivalents.set(pattern, []);
            equivalents.get(pattern).push(id);
        }
        for (const term of terms(key)) {
            if (!posting.has(term)) posting.set(term, []);
            posting.get(term).push(id);
        }
        docNorm.push(0);
    }
    const weights = new Map();
    for (const [term, ids] of posting) {
        const weight = Math.log1p((records.length - ids.length + 0.5) / (ids.length + 0.5)) ** 2;
        weights.set(term, weight);
        for (const id of ids) docNorm[id] += weight;
    }
    function resultFor(ids, match) {
        // Duplicate questions with conflicting answers need clarification.
        const first = records[ids[0]];
        const compatible = first.answer.find(answer => ids.every(id =>
            records[id].answer.some(candidate => candidate.normalize('NFC').toLowerCase() === answer.normalize('NFC').toLowerCase())));
        if (compatible === undefined) return {status: 'ambiguous', sourceQuestion: first.question};
        const line = ids[0] + 1;
        return {status: 'answered', match, answer: compatible, sourceQuestion: first.question, source,
            citation: citationOf(line), recordId: 'nq-open-train:' + line};
    }
    function lookup(text, {exactOnly = false, threshold = LIMIT} = {}) {
        const compatible = questionText(text);
        if (!compatible) return {status: 'unmatched'};
        const {query, root} = compatible;
        if (exact.has(query)) return resultFor(exact.get(query), 'exact');
        if (exactOnly) return {status: 'unmatched'};
        if (query !== root && exact.has(root)) return resultFor(exact.get(root), 'paraphrase');
        const pattern = equivalence(root);
        if (pattern && equivalents.has(pattern)) return resultFor(equivalents.get(pattern), 'paraphrase');

        const overlap = new Map();
        let norm = 0, known = 0;
        const queryTerms = terms(root);
        for (const term of queryTerms) {
            const weight = weights.get(term) ?? Math.log1p(records.length) ** 2;
            norm += weight;
            if (!posting.has(term)) continue;
            known++;
            for (const id of posting.get(term)) overlap.set(id, (overlap.get(id) ?? 0) + weight);
        }
        if (known < 2) return {status: 'unmatched'};
        const scope = protectedScope(root), kind = questionClass(root);
        const ranked = [...overlap].map(([id, weight]) => ({id, score: weight / Math.sqrt(norm * docNorm[id])}))
            .filter(({id, score}) => {
                if (score < threshold - MARGIN) return false;
                const candidate = normalizeQuestion(records[id].question);
                return questionText(candidate) !== null && protectedScope(candidate) === scope &&
                    questionClass(candidate) === kind && sameSharedOrder(queryTerms, candidate);
            }).sort((a, b) => b.score - a.score || a.id - b.id);
        if (!ranked.length || ranked[0].score < threshold) return {status: 'unmatched'};
        const best = ranked[0], question = records[best.id].question;
        const next = ranked.find(candidate => normalizeQuestion(records[candidate.id].question) !== normalizeQuestion(question));
        if (next && best.score - next.score < MARGIN) return {status: 'unmatched'};
        return {status: 'related', sourceQuestion: question, score: best.score};
    }
    return Object.freeze({size: records.length, lookup});
}

/** Open bytes from a local packaged asset. Queries never fetch a remote source. */
export async function loadQuestionIndex(bytes) {
    const files = await readZipFiles(bytes, {maxBytes: 10 * 1024 * 1024, maxFiles: 4});
    const [metadata, ...extra] = parseSop(files.get('metadata.sop') ?? '').wires;
    const data = files.get('NQ-open.train.jsonl');
    if (metadata?.type !== 'qa.archive' || extra.length || metadata.source !== source || metadata.revision !== revision ||
        metadata.license !== datasetLicense || metadata.url !== sourceURL || (metadata.digest ?? metadata.sha256) !== sourceSha256 || (metadata.sha256 !== undefined && metadata.sha256 !== sourceSha256) || metadata.rows !== rows ||
        !data || !files.get('NOTICE.txt') || await sha256(new TextEncoder().encode(data)) !== sourceSha256) {
        throw Error('Expected the pinned Natural Questions Open training index');
    }
    const roleWires = parseSop(files.get('roles.sop') ?? '').wires;
    const roles = roleWires.map(wire => wire.phrase);
    if (!roles.length || roles.length > 64 || new Set(roles).size !== roles.length ||
        roleWires.some(wire => wire.type !== 'qa.role' || Object.keys(wire).length !== 3 ||
            typeof wire.phrase !== 'string' || !/^[a-z]+(?: [a-z]+)*$/u.test(wire.phrase))) {
        throw Error('Invalid standalone question roles');
    }
    const records = data.trimEnd().split('\n').map(line => JSON.parse(line));
    if (records.length !== rows || records.some(row => typeof row.question !== 'string' || !Array.isArray(row.answer) ||
        !row.answer.length || row.answer.some(answer => typeof answer !== 'string' || !answer.trim()))) {
        throw Error('Invalid Natural Questions Open training rows');
    }
    return createIndex(records, roles);
}

export function createQuestionGrounder(questionIndex) {
    return (sop, {text} = {}) => {
        if (!isQuestionCandidate(sop, text)) return {status: 'unmatched'};
        const match = questionIndex.lookup(text);
        if (match.status === 'related' || match.status === 'ambiguous') {
            return {status: match.status, sourceQuestion: match.sourceQuestion,
                message: match.status === 'related' ? 'I found a related question. Did you mean “' + match.sourceQuestion + '”?' :
                    'The archived annotations disagree for this question.'};
        }
        if (match.status !== 'answered') return {status: 'unmatched'};
        return {status: 'grounded', tool: TOOL, skill: 'question-retrieval',
            requestText: cognitiveRequest(TOOL, {sop, text})};
    };
}

export const qaTools = Object.freeze([{
    name: TOOL, family: 'knowledge', kind: 'read',
    description: 'Retrieve a source-attributed answer to a standalone question in the pinned training archive.',
    semantics: 'Answer an exact match or an explicitly recognized grammatical paraphrase. Lexical similarity only proposes a question for confirmation.',
    limits: 'Only the local NQ-Open training archive. One standalone semantic-goal query and at most 1,024 source-text characters.',
    inputFields: [field('sop', 'string'), field('text', 'string')],
    sample: {input: {sop: '@g semantic-goal.query concept="film" location=asked', text: 'where did they film hot tub time machine'}},
    run({sop, text}, {questionIndex} = {}) {
        const match = questionIndex && isQuestionCandidate(sop, text) ? questionIndex.lookup(text) : {status: 'unmatched'};
        if (match.status !== 'answered') {
            return result({}, 'The training archive has no confirmed answer for this question.', {status: 'not-found', epistemic: 'summary'});
        }
        const {status, ...value} = match;
        const evidence = [{recordId: value.recordId, source: value.source, citation: value.citation}];
        return result(value, 'The training annotation lists “' + value.answer + '”. Source ' + source + '.', {epistemic: 'observed', evidence});
    },
}]);
