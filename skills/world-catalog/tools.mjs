import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {readFactualQuery} from '../factual/index.mjs';
import {normalizeKey} from '../factual/keys.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';

import {catalogClarification} from './clarification.mjs';
import {alignPropertyReading} from './nominal-grounding.mjs';

const tool = 'knowledge.lookup-world-catalog';
const noMatch = Object.freeze({status: 'unmatched'});
const functionalWords = /\b(?:if|unless|assuming|except|despite|instead|without|otherwise|only|between|compare|not|currently|latest|today|tomorrow|yesterday|my|mine|our|ours|your|yours)\b/iu;
const slotText = String.raw`[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M} .,'’()/_-]*?`;
const ofQuestion = new RegExp(`^what (?:is|are) (?:the )?(${slotText}) of (?:the )?(${slotText})\\?$`, 'iu');
const possessiveQuestion = new RegExp(`^what (?:is|are) (?:the )?(${slotText})['’]s (?:the )?(${slotText})\\?$`, 'iu');

function literalSlots(text) {
    if (typeof text !== 'string' || text.length > 400 || functionalWords.test(text)) return null;
    const one = text.trim().replace(/\s+/gu, ' ');
    if (/[,;.!?]\s*\S/u.test(one)) return null;
    const of = ofQuestion.exec(one);
    if (of) return {attribute: of[1], entity: of[2]};
    const possessive = possessiveQuestion.exec(one);
    if (possessive && !/['’]s\b/iu.test(possessive[1]) && !/['’]s\b/iu.test(possessive[2]))
        return {entity: possessive[1], attribute: possessive[2]};
    return null;
}

/** Narrow optional natural-language grounding, with no fetch before the whole turn is supported. */
export async function groundWorldCatalogFact(sop, {text, syntax, store, signal} = {}) {
    const witness = literalSlots(text);
    if (!witness || typeof sop !== 'string' || sop.length > 8192 || !checkSemanticGoal(sop).ok ||
        typeof store?.lookup !== 'function') return noMatch;
    const goal = readFactualQuery(sop);
    const direct = goal && normalizeKey(witness.entity) === goal.entity &&
        [goal.attribute, goal.alternativeAttribute].includes(normalizeKey(witness.attribute));
    if (!direct && !alignPropertyReading(sop, syntax, witness)) return noMatch;
    const input = {entity: witness.entity, attribute: witness.attribute};
    const evidence = {originalSemanticGoal: sop, ...(!direct && {alignedSyntax: syntax})};
    const fact = await store.lookup(input, {signal});
    if (fact?.status === 'ambiguous') {
        const complete = fact.found > fact.candidates.length && fact.found <= 64
            ? await store.lookup(input, {limit: fact.found, signal}) : fact;
        if (complete.status === 'ambiguous' && complete.found === complete.candidates.length)
            return catalogClarification(complete.candidates, input, evidence) ?? noMatch;
        return {status: 'needs_input', question: 'Several records have the name “' + input.entity +
            '”. Could you include a more specific name in the question?', evidence};
    }
    if (fact?.status !== 'ok' || !fact.values?.length || !fact.schemaSlot || !fact.entity?.type) return noMatch;
    const requestText = cognitiveRequest(tool, {...input, world: fact.entity.world, type: fact.entity.type});
    return {status: 'grounded', tool, skill: 'world-catalog-attribute', requestText,
        evidence: {...evidence, entity: fact.entity.name, attribute: fact.attribute, schemaSlot: fact.schemaSlot}};
}

export const worldCatalogTools = Object.freeze([{
    name: tool, family: 'knowledge', kind: 'read',
    description: 'Read a declared scalar or set property from a source-attributed world catalog.',
    semantics: 'Returns reported world facts and their provenance. Missing or ambiguous facts remain unresolved.',
    inputFields: [field('entity', 'string'), field('attribute', 'string'),
        field('world', 'string', false), field('type', 'string', false),
        field('record', 'string', false), field('slot', 'string', false), field('maxBytes', 'integer', false)],
    sample: {input: {entity: 'Bison', attribute: 'habitat', type: 'k.animals.animal'}},
    async run(input, {worldCatalog, signal} = {}) {
        if (typeof worldCatalog?.lookup !== 'function')
            return result({}, 'The host has no world catalog.', {status: 'invalid'});
        const {maxBytes, ...selector} = input;
        if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 400_000))
            return result({}, 'The catalog byte budget must be between 1 and 400,000.', {status: 'invalid'});
        const read = await worldCatalog.lookup(selector, {signal, maxBytes});
        if (read?.status !== 'ok') return result({reason: read?.status ?? 'unavailable', ...read},
            'The world catalog could not resolve a complete and unique fact for this question.',
            {status: 'not-found', epistemic: 'summary'});
        const shown = [...new Set(read.values.map(entry => entry.value))].join(', ');
        return result(read, 'The catalog records ' + shown + ' for ' + read.entity.name + ' (' + read.attribute.replaceAll('_', ' ') + ').',
            {epistemic: 'observed', evidence: read.citations});
    },
}]);
