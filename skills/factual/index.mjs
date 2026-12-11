import {field, result} from '../../tools/default/reasoning-common.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {readPropertyGoal,readUnqualifiedProperty} from '../property-goal/index.mjs';

const QUERY_LIMIT = 16;
const unresolved = (status, summary, value = {}) => result(value, summary, {status, epistemic: 'summary'});

export const readFactualQuery=readUnqualifiedProperty;

function relatedProperty(sop){
    const request=readPropertyGoal(sop);
    return request?.operation==='property'&&request.obligations.length&&
        request.obligations.every(row=>['whole','purpose','association'].includes(row.role))?request:null;
}

/** Compatibility projection for hosts explicitly selecting direct factual reads. */
export function groundLegacyFactualQuery(sop) {
    return (readFactualQuery(sop)??relatedProperty(sop)) ? {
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
    const related = relatedProperty(sop);
    const request = readFactualQuery(sop) ?? related;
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
    if(related) return result({entity:entity.label,attribute:attribute.attribute,values,pending:related.obligations},
        'For '+entity.label+', '+sources.join(', ')+' lists '+shown+' under '+attribute.label+
            '. The original relation or scope remains unresolved.',
        {status:'partial',epistemic:'candidate',evidence:values.map(({id,source,observedAt})=>({id,source,observedAt}))});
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
