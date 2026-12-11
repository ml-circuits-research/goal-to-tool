import {parseSop} from '../../lib/sop.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {normalizeKey} from './keys.mjs';

const ASSOCIATION = new Set(['have', 'use']);
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const QUERY = 'semantic-goal.query';
const MAX_WIRES = 24;
const QUERY_LIMIT = 16;
const ROOT_FIELDS = new Set(['id', 'type', 'concept', 'possessor', 'whole', 'purpose', 'property', 'tense', 'inferred']);
const ENTITY_FIELDS = new Set(['id', 'type', 'concept', 'name', 'animacy', 'gender', 'quantity']);
const LINK_FIELDS = new Set(['id', 'type', 'concept', 'agent', 'tense']);
const allows = (wire, fields) => Object.keys(wire).every(key => fields.has(key));
const unresolved = (status, summary, value = {}) => result(value, summary, {status, epistemic: 'summary'});

function namesOf(wire) {
    if (!wire || ![QUERY, 'semantic-goal.info'].includes(wire.type) || !allows(wire, ENTITY_FIELDS)) return [];
    const names = list(wire.name);
    if(wire.quantity!==undefined&&(!names.length||wire.quantity!==1))return [];
    if (names.length && names.every(name => typeof name === 'string' && name.length > 0)) return [names.join(' ')];
    return typeof wire.concept === 'string' && !wire.possessor && !wire.theme ? [wire.concept] : [];
}

/** Project a scalar semantic query onto the corpus' entity and attribute aliases. */
export function readFactualQuery(sop,{openRole,normalize=normalizeKey}={}) {
    if (typeof sop !== 'string' || sop.length > 8192) return null;
    let wires;
    try { ({wires} = parseSop(sop)); } catch { return null; }
    const [root] = wires;
    if (root?.type !== QUERY || wires.length > MAX_WIRES || typeof root.concept !== 'string') return null;
    if (!allows(root, ROOT_FIELDS) || (root.tense !== undefined && root.tense !== 'present')) return null;
    const byId = new Map(wires.map(wire => [wire.id.$ref, wire]));
    const entities = [], modifiers = [], consumed = new Set([root.id.$ref]);
    function addEntity(value) {
        if (typeof value === 'string' && !['user', 'assistant', 'asked'].includes(value)) {
            entities.push(value);
            return true;
        }
        if (!value?.$ref) return false;
        const names = namesOf(byId.get(value.$ref));
        if (!names.length) return false;
        entities.push(...names);
        consumed.add(value.$ref);
        return true;
    }
    if (openRole && (openRole!=='possessor'||!root.possessor?.$ref))return null;
    if (['possessor', 'whole', 'purpose'].some(slot => {
        if (slot!==openRole)return !list(root[slot]).every(addEntity);
        const owner=byId.get(root.possessor.$ref);
        if(owner?.type!==QUERY||owner.quantity!==1||
            !allows(owner,new Set(['id','type','quantity','animacy'])))return true;
        consumed.add(owner.id.$ref);
        return false;
    })) return null;
    for (const property of list(root.property)) {
        if (typeof property === 'string') {
            modifiers.push(property);
            continue;
        }
        const relation = byId.get(property?.$ref);
        if (relation?.type !== QUERY || !ASSOCIATION.has(relation.concept) || !allows(relation, LINK_FIELDS) ||
            (relation.tense !== undefined && relation.tense !== 'present') || !list(relation.agent).every(addEntity)) return null;
        consumed.add(relation.id.$ref);
    }
    const entity = [...new Set(entities.map(normalize).filter(Boolean))];
    const attribute = normalize([...modifiers, root.concept].join(' '));
    const postpositive = modifiers.length === 1 ? normalize(root.concept + ' ' + modifiers[0]) : attribute;
    return entity.length === (openRole ? 0 : 1) && attribute && consumed.size === wires.length ?
      {entity: entity[0], attribute, ...(postpositive !== attribute && {alternativeAttribute: postpositive})} : null;
}

/** Compatibility projection for hosts explicitly selecting direct factual reads. */
export function groundLegacyFactualQuery(sop) {
    return readFactualQuery(sop) ? {
        status:'grounded', tool:'knowledge.lookup-fact', skill:'entity-attribute',
        requestText:cognitiveRequest('knowledge.lookup-fact',{sop}),
    } : {status:'unmatched'};
}

async function records(store, pattern, signal, snapshot = null) {
    signal?.throwIfAborted();
    let page;
    try { page = await store.query(pattern, {limit: QUERY_LIMIT, maxExamined: 128, signal, snapshot}); }
    catch (error) {
        if (error.code === 'stale_cursor') return {records: [], complete: false};
        throw error;
    }
    signal?.throwIfAborted();
    if (!Array.isArray(page.records) || typeof page.complete !== 'boolean' || typeof page.snapshot !== 'string' ||
        (snapshot !== null && page.snapshot !== snapshot)) throw Error('Invalid fact-store result');
    return page;
}

/** Fetch asserted entity attributes through the shared read-only, bounded fact-store interface. */
export async function answerFactualQuery(sop, {store, signal, includeIdentity = false} = {}) {
    const request = readFactualQuery(sop);
    if (!request) return unresolved('unsupported', 'This lookup needs a semantic query for one entity and one attribute.');
    if (typeof store?.query !== 'function') return unresolved('unavailable', 'The host has no factual knowledge store.');
    const entityPage = await records(store, {concept: 'world-entity-alias', alias: request.entity}, signal);
    if (!entityPage.complete) return unresolved('partial', 'Entity lookup did not complete within the fact-store budget.', request);
    const entities = entityPage.records.map(row => row.fact);
    if (entities.length === 0) return unresolved('unknown', 'There is no known entity for this name in the registered facts.', request);
    if (entities.length > 1) return unresolved('ambiguous', 'This name matches more than one entity.', {...request, options: entities.map(entity => entity.label)});
    const [entity] = entities;
    const attributes = new Map();
    for (const alias of [request.attribute, request.alternativeAttribute].filter(Boolean)) {
        const page = await records(store, {concept: 'world-attribute-alias', alias}, signal, entityPage.snapshot);
        if (!page.complete) return unresolved('partial', 'Attribute lookup did not complete within the fact-store budget.', request);
        for (const {fact} of page.records) attributes.set(fact.attribute, fact);
    }
    if (!attributes.size) return unresolved('unknown', 'This attribute is absent from the registered vocabulary.', request);
    if (attributes.size > 1) return unresolved('ambiguous', 'This name matches more than one attribute.', request);
    const [attribute] = attributes.values();
    const page = await records(store, {concept: 'world-attribute', entity: entity.entity, attribute: attribute.attribute}, signal, entityPage.snapshot);
    if (!page.complete) return unresolved('partial', 'Fact lookup did not complete within the fact-store budget.', request);
    if (!page.records.length) return unresolved('unknown', 'The registered source has no value for this entity and attribute.', request);
    if (includeIdentity && page.records.some(({fact})=>fact?.concept!=='world-attribute'||
        fact.entity!==entity.entity||fact.attribute!==attribute.attribute))
        return unresolved('unavailable', 'The source rows do not match the resolved entity and attribute.');
    const values = page.records.map(({fact, id, source, observedAt}) => ({value: fact.value, ...(fact.unit && {unit: fact.unit}),
        id, source, observedAt: observedAt ?? null}));
    const shown = values.map(({value, unit}) => unit ? value + ' ' + unit : value).join(', ');
    const sources = [...new Set(values.map(({source}) => source))];
    return result({entity: entity.label, ...(includeIdentity && {identity: entity.entity}), attribute: attribute.attribute, values},
        attribute.label + ' of ' + entity.label + ' is ' + shown + '. Source ' + sources.join(', ') + '.', {
            epistemic: 'observed',
            evidence: values.map(({id, source, observedAt}) => ({id, source, observedAt})),
        });
}

export const factualTools = Object.freeze([{
    name: 'knowledge.lookup-fact', family: 'knowledge', kind: 'read',
    inputFields: [field('sop', 'string', true, 'A semantic-goal query about a named entity and attribute.')],
    description: 'Read an exact attribute of a named entity from an imported factual knowledge package.',
    semantics: 'A successful result reports source-asserted values. Unmatched and ambiguous names remain unresolved.',
    limits: 'A bounded scalar semantic query and at most 16 returned facts per store lookup.',
    sample: {input: {sop: '@g semantic-goal.query concept="capital" possessor="Andorra"'}},
    async run(input, {factualStore, signal} = {}) {
        const answer = await answerFactualQuery(input?.sop, {store: factualStore, signal});
        if (['ok', 'partial'].includes(answer.status)) return answer;
        const status = ['unsupported', 'unavailable'].includes(answer.status) ? 'invalid' : 'not-found';
        return {...answer, status, value: {...answer.value, reason: answer.status}};
    },
}]);
