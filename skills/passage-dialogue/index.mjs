import { checkSemanticGoal } from '../../lib/semantic-goal.mjs';
import { parseSop } from '../../lib/sop.mjs';
import { emitSemantic } from '../../lib/values.mjs';
import { cognitiveRequest } from '../../tools/default/catalog.mjs';
import { field, result } from '../../tools/default/reasoning-common.mjs';
import { selectedReadingSource } from '../evidence-qa/reading-source.mjs';
import { groundPassageQuestion, verifyTool } from '../evidence-qa/ground.mjs';

export const recallTool = 'knowledge.recall-passage-source';
const query = 'semantic-goal.query';
const task = 'semantic-goal.task';
const ref = id => ({ $ref: id });
const asList = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const words = value => String(value ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const normalize = value => words(value).join(' ');
const allowed = (wire, fields) => Object.keys(wire).every(key => ['id', 'type', ...fields].includes(key));
const sourceForms = [
    /^(?:what|which) is (?:your|the) source(?: for (?:that|this|the) answer)?$/iu,
    /^which source did you use$/iu,
    /^(?:show|cite|quote)(?: me)? (?:your|the) source(?: for (?:that|this|the) answer)?$/iu,
    /^where did you find that$/iu,
];
function dialogueKnowledge(source) {
    const roles = new Map(), nonhuman = new Set();
    const oneWord = word => typeof word === 'string' && /^[a-z]+$/u.test(word);
    for (const wire of parseSop(source).wires) {
        if (wire.type === 'passage-dialogue.role' && allowed(wire, ['name', 'verb']) && oneWord(wire.name) &&
            !roles.has(wire.name) && wire.verb !== undefined && asList(wire.verb).every(oneWord)) {
            roles.set(wire.name, asList(wire.verb));
        } else if (wire.type === 'passage-dialogue.nonhuman' && allowed(wire, ['noun']) &&
            wire.noun !== undefined && asList(wire.noun).every(oneWord)) {
            for (const noun of asList(wire.noun)) nonhuman.add(noun);
        } else {
            throw new TypeError('Invalid passage dialogue knowledge');
        }
    }
    return { roles, nonhuman, references: new Set(['he', 'she', 'it', ...roles.keys()]) };
}
const participant = ['theme', 'agent', 'possessor', 'topic', 'whole'];
const sourceFields = ['concept', 'possessor', 'purpose', 'inferred'];
const forbidden = ['given', 'depends', 'condition', 'concession', 'exception', 'modality'];

function analyze(sop, syntax) {
    if (typeof sop !== 'string' || sop.length > 8192 ||
        !Array.isArray(syntax) || syntax.length !== 1 || typeof syntax[0] !== 'string' || syntax[0].length > 16384 ||
        !checkSemanticGoal(sop).ok) return null;
    const { wires } = parseSop(sop);
    const selected = parseSop(syntax[0]).wires;
    if (wires.length > 24 || selected.length > 48 ||
        wires.some(wire => forbidden.some(field => Object.hasOwn(wire, field)) || wire.polarity === 'negative') ||
        selected.some(wire => wire.negation !== undefined)) return null;
    return { root: wires[0], wires, selected };
}

function sourceRequest(text, reading) {
    if (!sourceForms.some(pattern => pattern.test(text))) return false;
    const { root, wires, selected } = reading ?? {};
    if (!root || !selected.some(wire => wire.type === 'syntax.nominal' && ['source', 'that'].includes(normalize(wire.head))))
        return false;
    const find = ref => wires.find(wire => wire.id.$ref === ref?.$ref);
    function source(wire) {
        if (wire?.type !== query || wire.concept !== 'source' || !allowed(wire, sourceFields) ||
            (wire.possessor !== undefined && wire.possessor !== 'assistant')) return false;
        const answer = find(wire.purpose);
        return wire.purpose === undefined || (answer?.type === query && answer.concept === 'answer' &&
            allowed(answer, ['concept', 'inferred']));
    }
    if (source(root)) return wires.length <= 2;
    if (![task, query].includes(root.type) || root.agent !== 'assistant') return false;
    if (['show', 'cite', 'quote'].includes(root.concept))
        return wires.length === 2 && allowed(root, ['concept', 'agent', 'theme', 'recipient']) &&
            (root.recipient === undefined || root.recipient === 'user') && source(find(root.theme));
    if (root.type === query && root.concept === 'use')
        return wires.length === 1 && root.source === 'asked' && allowed(root, ['concept', 'agent', 'tense', 'source']);
    if (root.type === query && root.concept === 'find')
        return wires.length === 2 && root.location === 'asked' && allowed(root, ['concept', 'agent', 'tense', 'theme', 'location']) &&
            ['reply', 'answer'].includes(find(root.theme)?.concept);
    return false;
}

function boundedString(value, max) {
    return typeof value === 'string' && value.length > 0 && value.length <= max;
}
function cite(receipt, readingSource) {
    const answer = receipt?.value?.answer;
    const citations = receipt?.value?.citations;
    if (!boundedString(answer, 240) || !Array.isArray(citations) || citations.length !== 1 ||
        receipt.epistemic !== 'observed' || receipt.complete !== true || receipt.status !== 'ok') return null;
    const source = citations[0];
    const local = source?.sourceType === 'user';
    if (local) {
        const active = selectedReadingSource(readingSource, source.id);
        if (!active || receipt.input?.sourceId !== active.id ||
            !Object.keys(active).every(key => source[key] === active[key])) return null;
    } else if (readingSource?.current() || receipt.input?.sourceId) return null;
    if (!source || !['id', 'title', 'url', 'source'].every(key => boundedString(source[key], 1000)) ||
        (!local && !source.url.startsWith('https://')) || !boundedString(source.text, 12_000) ||
        !Number.isSafeInteger(source.start) || !Number.isSafeInteger(source.end) ||
        source.start < 0 || source.end <= source.start || source.end > source.text.length ||
        source.text.slice(source.start, source.end) !== answer) return null;
    const shownStart = Math.max(0, source.start - 64);
    const shownEnd = Math.min(source.text.length, source.end + 64);
    return {
        answer, ...(local && {sourceType: 'user'}), id: source.id, title: source.title, url: source.url, source: source.source,
        text: source.text.slice(shownStart, shownEnd), start: source.start - shownStart, end: source.end - shownStart,
        sourceStart: source.start, sourceEnd: source.end, excerptStart: shownStart,
        ...Object.fromEntries(['license', 'licenseUrl', 'snapshot', 'sourceRevision', 'contributorsUrl']
            .filter(key => boundedString(source[key], 1000)).map(key => [key, source[key]])),
    };
}

function questionInput(receipt) {
    const input = receipt?.input;
    if (!boundedString(input?.text, 900) || !analyze(input.sop, [input.syntax])) return null;
    return { text: input.text, sop: input.sop, syntax: input.syntax };
}

function performed(response, tool) {
    return (response.result?.calls ?? []).some(call => call.tool === tool &&
        response.result?.observations?.some(row => row.tool === tool && row.operation === call.operation));
}

function exactSpan(haystack, needle) {
    const text = ' ' + normalize(haystack) + ' ';
    const fragment = normalize(needle);
    return fragment.length > 1 && text.includes(' ' + fragment + ' ');
}

function anchor(prior, form, { roles, nonhuman }) {
    if (!prior || form === 'he' || form === 'she') return null;
    const { question, citation } = prior;
    if (roles.has(form)) {
        const verbs = roles.get(form);
        const reading = analyze(question.sop, [question.syntax]);
        const priorText = words(question.text);
        const title = citation.title.replace(/\s+\([^()]+\)$/u, '');
        if (priorText[0] !== 'who' || !verbs.includes(reading?.root.concept) ||
            !exactSpan(question.text, title) || !/^\p{Lu}[\p{L}'’-]*(?:\s+(?:\p{Lu}[\p{L}'’-]*|de|del|van|von)){1,5}$/u.test(citation.answer))
            return null;
        return { name: citation.answer, relation: 'verified-person-answer' };
    }
    // Use the titled subject only when the earlier answer was a scalar and
    // the prior question explicitly named that article's entity.
    const title = citation.title.replace(/\s+\([^()]+\)$/u, '');
    const cleanedTitle = normalize(title);
    if (!/^(?:when\b|(?:in )?what year\b|how many\b)/iu.test(question.text) ||
        !/^\d+(?:[.,]\d+)?$/u.test(citation.answer) ||
        ![...nonhuman].some(noun => exactSpan(question.text, noun + ' ' + title))) return null;
    const otherNames = question.text.match(/(?<![\p{L}])\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*)*/gu) ?? [];
    const wh = new Set(['when', 'in', 'what', 'how']);
    if (otherNames.some(name => !wh.has(normalize(name)) && !exactSpan(cleanedTitle, name))) return null;
    return { name: title, relation: 'single-named-subject' };
}

function followupReference(text, reading, { roles, references }) {
    if (!/^(?:who|what|which|when|where|how|why)\b/iu.test(text) ||
        /\b(?:current(?:ly)?|latest|now|today|tomorrow|yesterday|this (?:week|month|year))\b/iu.test(text)) return null;
    const subjects = reading.selected.filter(wire => wire.type === 'syntax.clause' && wire.form === 'interrogative')
        .flatMap(wire => asList(wire.subject));
    if (subjects.length !== 1) return null;
    const noun = reading.selected.find(wire => wire.id.$ref === subjects[0]?.$ref);
    const form = normalize(noun?.head);
    if (noun?.type !== 'syntax.nominal' || !references.has(form) || !allowed(noun, ['head', 'dependent'])) return null;
    if (roles.has(form) && normalize(noun.dependent) !== 'the') return null;
    const phrase = roles.has(form) ? 'the ' + form : form;
    const pattern = new RegExp('\\b' + phrase + '\\b', 'giu');
    if ([...text.matchAll(pattern)].length !== 1) return null;
    return { form, pattern };
}

function revisedGoal(reading, form, name, source, { roles }) {
    if (reading.root.type !== query) return null;
    const additions = [];
    const slots = [];
    for (const field of participant) for (const term of asList(reading.root[field])) {
        const target = reading.wires.find(wire => wire.id.$ref === term?.$ref);
        if (target?.type === query && (
            roles.has(form) && target.concept === form && allowed(target, ['concept', 'inferred']) ||
            !roles.has(form) && target.quantity === 1 && target.animacy === (form === 'it' ? 'nonhuman' : 'human') &&
                allowed(target, ['quantity', 'animacy', 'gender', 'inferred'])
        )) slots.push({ field, term, target });
        else if (typeof term === 'string' && normalize(term) === form) slots.push({ field, term });
    }
    if (slots.length !== 1) return null;
    const { field, term, target } = slots[0];
    const labels = name.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu);
    if (!labels?.length || labels.length > 12) return null;
    const ids = new Set(reading.wires.map(wire => wire.id.$ref));
    let newId = 'verified_referent';
    while (ids.has(newId)) newId += '_';
    const identity = target?.id ?? ref(newId);
    const resolved = { id: identity, type: 'semantic-goal.info', name: labels };
    const wires = reading.wires.map(wire => wire === target ? resolved : wire);
    if (!target) {
        const values = asList(wires[0][field]).map(value => value === term ? identity : value);
        wires[0] = { ...wires[0], [field]: values.length === 1 ? values[0] : values };
        additions.push(resolved);
    }
    const rewritten = emitSemantic([...wires, ...additions], { sourceText: source });
    return checkSemanticGoal(rewritten).ok ? rewritten : null;
}

/** Provides per-session context for one verified encyclopedia result. */
export function createPassageDialogue({ knowledgeText = '', readingSource, groundQuestion = groundPassageQuestion, additionalVerifiers = [] } = {}) {
    if (typeof groundQuestion !== 'function') throw new TypeError('A passage grounder is required');
    const knowledge = dialogueKnowledge(knowledgeText);
    const allowedVerifiers = new Set([verifyTool,...additionalVerifiers]);
    let prior, sequence = 0;
    function observe({ plan, response } = {}) {
        if (plan?.tool === recallTool && response?.status === 'solved' && performed(response, recallTool)) return;
        prior = undefined;
        if (response?.status !== 'solved' || !allowedVerifiers.has(plan?.tool) ||
            response.observation?.tool !== plan.tool || !performed(response, plan.tool)) return;
        try {
            const citation = cite(response.observation, readingSource);
            const question = questionInput(response.observation);
            if (citation && question) prior = { receipt: 'citation_' + ++sequence, citation, question,
                execution: response.result.executionId };
        } catch {
            // Invalid receipts cannot seed question context.
        }
    }
    function ground(sop, { text, syntax } = {}) {
        if (typeof text !== 'string' || text.length > 900) return { status: 'unmatched' };
        if (prior?.citation.sourceType === 'user' && !selectedReadingSource(readingSource, prior.citation.id)) prior = undefined;
        const normalizedText = text.trim().replace(/[.?!]$/u, '');
        try {
            const reading = analyze(sop, syntax);
            if (sourceRequest(normalizedText, reading)) {
                if (!prior) return { status: 'needs_input', reason: 'missing-verified-source',
                    message: 'Which encyclopedia answer would you like a source for?' };
                const tool = recallTool;
                return { status: 'grounded', tool, skill: 'encyclopedia-source',
                    requestText: cognitiveRequest(tool, { receipt: prior.receipt }),
                    evidence: { previousExecution: prior.execution, citationId: prior.citation.id } };
            }
            // The encyclopedia reference resolver searches public articles. A pasted passage stays scoped.
            if (readingSource?.current() || !reading) return { status: 'unmatched' };
            const mention = followupReference(normalizedText, reading, knowledge);
            if (!mention) return { status: 'unmatched' };
            const referent = anchor(prior, mention.form, knowledge);
            const revised = referent && revisedGoal(reading, mention.form, referent.name, sop, knowledge);
            if (!revised) return { status: 'needs_input', reason: 'unresolved-encyclopedia-reference',
                message: 'Which person or subject do you mean? Please restate the question using their name.' };
            const rewrittenText = text.replace(mention.pattern, () => referent.name);
            const plan = groundQuestion(revised, { text: rewrittenText, syntax });
            if (plan.status !== 'grounded' || plan.tool !== verifyTool) return { status: 'unmatched' };
            return { ...plan, skill: 'encyclopedia-followup', evidence: {
                ...plan.evidence, originalText: text, originalSemanticGoal: sop, syntax: syntax[0],
                resolvedText: rewrittenText, referent: referent.name, relation: referent.relation,
                previousQuestion: prior.question.text, previousAnswer: prior.citation.answer,
                citationId: prior.citation.id, previousExecution: prior.execution,
            } };
        } catch {
            return { status: 'unmatched' };
        }
    }
    return { observe, ground, readSource: receipt => prior?.receipt === receipt &&
        (prior.citation.sourceType !== 'user' || selectedReadingSource(readingSource, prior.citation.id)) ? structuredClone(prior) : null };
}

export const passageDialogueTools = [{
    name: recallTool,
    family: 'knowledge',
    kind: 'read',
    inputFields: [field('receipt', 'string')],
    sample: { input: { receipt: 'citation_1' } },
    description: 'Recall the source and exact supporting excerpt of the preceding verified passage answer.',
    semantics: 'Read a bounded verified citation from this conversation.',
    run({ receipt }, { passageDialogue } = {}) {
        const entry = passageDialogue?.readSource(receipt);
        if (!entry) return result({}, 'There is no verified passage source for that request.', { status: 'not-found', epistemic: 'summary' });
        const { citation, question } = entry;
        const credit = citation.license ? ' · ' + citation.license : '';
        return result({ question: question.text, answer: citation.answer, citations: [citation] },
            citation.title + ' · ' + citation.source + credit + '\n' +
            '“' + citation.text + '”\n' + citation.url,
            { epistemic: 'observed', evidence: [citation] });
    },
}];
