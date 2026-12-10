import {buildToolCatalog,cognitiveRequest,cognitiveResult} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {readFactualQuery,factualTools} from '../factual/index.mjs';
import {publicQuestion,verifyTool} from '../evidence-qa/ground.mjs';
import {evidenceTools} from '../evidence-qa/index.mjs';
import {installIntentRoles} from './catalog.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {selectedPassageTools,selectedVerifier} from './supplied.mjs';
import {stableKey,unboxData} from '../../lib/terms.mjs';
import {groundRelationalProof,inspectRelationalFact,relationalTarget,resolvedRelationalType} from '../relational-proof/index.mjs';
import {groundWorldCatalogFact,worldCatalogTools} from '../world-catalog/index.mjs';

const first = 'knowledge.relational.first';
const last = 'knowledge.relational.finish';
const standaloneFields = [field('sop','string'),field('text','string'),field('syntax','string')];
const requestFields = [field('entity','string'),field('attributes','Strings')];
const stop = (reason, status = 'not-found') => result({reason},'The source chain is unresolved.', {status, epistemic:'summary'});
const lookup = worldCatalogTools[0].run;
const chainBytes = 96_000;
const chainMs = 1500;
async function chainRead(context, deadline, read) {
    const remaining = Math.ceil(deadline-performance.now());
    if (remaining <= 0) return undefined;
    const timeout = AbortSignal.timeout(remaining);
    const signal = context.signal ? AbortSignal.any([context.signal,timeout]) : timeout;
    try {
        const observed = await read({...context,signal});
        return timeout.aborted || performance.now() >= deadline ? undefined : observed;
    } catch (error) {
        if (timeout.aborted && !context.signal?.aborted) return undefined;
        throw error;
    }
}
const validBytes = (value, limit) => Number.isSafeInteger(value) && value >= 0 && value <= limit;

const worldIntentTool = {
    name:'knowledge.resolve-catalog-property',kind:'read',family:'knowledge',
    description:'Resolve one standalone property in the typed world catalog.',
    inputFields:standaloneFields,
    async run(input,context) {
        const {worldCatalog,signal}=context;
        if (!worldCatalog?.lookup) return stop('catalog-unavailable','invalid');
        let observed;
        const plan = await groundWorldCatalogFact(input.sop,{
            text:input.text,syntax:[input.syntax],signal,
            store:{async lookup(selector, options) {
                return observed = await worldCatalog.lookup(selector,{maxBytes:40_000,...options});
            }},
        });
        if (plan.status === 'needs_input')
            return result({reason:'ambiguous',question:plan.question,...(plan.choices && {choices:plan.choices})},
                plan.question,{status:'invalid',epistemic:'summary'});
        if (plan.status !== 'grounded')
            return observed && !['not-found','ok'].includes(observed.status) ? stop(observed.status,'invalid') :
                stop('catalog-property-not-found');
        const shown = [...new Set(observed.values.map(row=>row.value))].join(', ');
        return result(observed,'The catalog records ' + shown + ' for ' + observed.entity.name +
            ' (' + observed.attribute.replaceAll('_', ' ') + ').',{epistemic:'observed',evidence:observed.citations});
    },
};

export const relationalIntentTools = [
    {name:first,kind:'read',family:'knowledge',description:'Observe the unique typed intermediate of the requested property path.',
        inputFields:requestFields,
        async run(input,context) {
            if (input.attributes.length !== 2) return stop('invalid-length','invalid');
            const deadline = performance.now()+chainMs;
            const found = await chainRead(context,deadline,within =>
                lookup({entity:input.entity,attribute:input.attributes[0],maxBytes:chainBytes},within));
            if (!found) return stop('budget');
            if (found.status !== 'ok') return found;
            const fact = inspectRelationalFact(found.value);
            if (!fact) return stop('uncited-or-mismatched-observation');
            let bytes = found.value.bytes;
            if (!validBytes(bytes,chainBytes)) return stop('budget');
            const {entity,targets,reason} = relationalTarget(found.value,fact.values);
            const fail = why => result({reason:why,citations:fact.citations},'The source chain is unresolved.',
                {status:'not-found',epistemic:'summary',evidence:fact.citations});
            if (reason) return fail(reason);
            let type = targets[0];
            if (targets.length > 1) {
                if (bytes === chainBytes) return fail('budget');
                if (!context.worldCatalog?.find) return fail('unresolved-target-type');
                const discovered = await chainRead(context,deadline,within => within.worldCatalog.find(entity,
                    {limit:64,signal:within.signal,maxBytes:chainBytes-bytes}));
                if (!validBytes(discovered?.bytes,chainBytes-bytes)) return fail('budget');
                bytes += discovered.bytes;
                type = resolvedRelationalType({...discovered,candidates:discovered.candidates?.filter(row=>targets.includes(row.type))},targets);
                if (!type) return fail(discovered?.status === 'budget' ? 'budget' : 'unresolved-target-type');
            }
            return result({entity,type,key:fact.key,bytes,deadline,citations:fact.citations},
                'Observed one catalog-linked entity with its declared type.',
                {epistemic:'observed',evidence:fact.citations});
        }},
    {name:last,kind:'read',family:'knowledge',description:'Observe the requested property for the verified linked entity.',
        inputFields:requestFields,dependencies:[{tool:first,as:'link'}],
        async run(input,context) {
            const link = context.evidence?.link;
            if (!link?.entity || !link.type || !link.key || !link.citations?.length ||
                !validBytes(link.bytes,chainBytes) || !Number.isFinite(link.deadline)) return stop('missing-observed-binding','invalid');
            const fail = (reason,status='not-found',summary='The source chain is unresolved.',data={}) =>
                result({...data,reason,citations:link.citations},summary,{status,epistemic:'summary',evidence:link.citations});
            if (link.bytes === chainBytes) return fail('budget');
            const next = await chainRead(context,link.deadline,within =>
                lookup({entity:link.entity,type:link.type,attribute:input.attributes[1],maxBytes:chainBytes-link.bytes},within));
            if (!next) return fail('budget');
            if (next.status !== 'ok') return fail(next.value?.reason,next.status,next.summary,next.value);
            const fact = inspectRelationalFact(next.value,link.type);
            if (!fact) return fail('uncited-or-mismatched-observation');
            if (!validBytes(next.value.bytes,chainBytes-link.bytes)) return fail('budget');
            if (fact.key === link.key) return fail('cyclic');
            const citations = [...link.citations,...fact.citations];
            return result({values:fact.values,citations,hopCitations:[link.citations,fact.citations]},
                'The cited records give ' + fact.values.join(', ') + '.',
                {epistemic:'observed',evidence:citations});
        }},
];

/** Lower only the fully qualified query into a symbolic intent. No provider is chosen here. */
export function lowerReferenceIntent(sop,{text,syntax,wholeQuestion,allowPassage=false}={}) {
    if (!wholeQuestion || typeof sop !== 'string' || sop.length > 8192 || !checkSemanticGoal(sop).ok ||
        typeof text !== 'string' || typeof syntax !== 'string') return null;
    const composition = groundRelationalProof(sop,{text});
    if (composition.status === 'grounded' && composition.input.attributes.length === 2)
        return cognitiveRequest('answer.composed-property', composition.input);
    if ((!allowPassage && !readFactualQuery(sop)) || !publicQuestion({sop,text,syntax})) return null;
    return cognitiveRequest('answer.source-question',{sop,text,syntax});
}

const factualAdapter = {
    ...factualTools[0], name:'knowledge.intent.lookup-fact',
    async run(input,context) {
        if (!readFactualQuery(input?.sop)) return stop('no-factual-projection');
        const observed = await factualTools[0].run(input,context);
        return observed.status === 'not-found' && observed.value?.reason === 'ambiguous' ?
            {...observed,status:'invalid'} : observed;
    },
};
const passageAdapter = {...evidenceTools.find(tool => tool.name === verifyTool),
    name:'knowledge.intent.verify-passage-answer'};

export function prepareReferenceIntents(definitions,source,base) {
    const hasSelectedSpan = parseSop(source).wires.some(row => row.type === 'routing.need' && row.tool === selectedVerifier);
    const all = [...definitions,factualAdapter,worldIntentTool,passageAdapter,...relationalIntentTools,
        ...(hasSelectedSpan ? selectedPassageTools : [])];
    const generated = buildToolCatalog(all);
    const combined = {...generated,...base};
    if (base) for (const key of ['catalogText','bindingText','interpretationText','knowledgeText','manifestText']) {
        const original = parseSop(base[key]).wires;
        const ids = new Set(original.map(wire => wire.id.$ref));
        const added = parseSop(generated[key]).wires.filter(wire => !ids.has(wire.id.$ref));
        combined[key] = serializeCircuit([...original,...added]);
    }
    return {definitions:all, compiled:installIntentRoles(combined,source)};
}

export function readReferenceIntentResult(response) {
    if (response?.status !== 'solved') return null;
    const answer = response.result?.facts?.findLast(fact => fact.concept === 'intent-result');
    if (!answer || !response.result.calls.some(call => call.tool === answer.tool &&
        stableKey(call.args.input) === stableKey(unboxData(answer.input)))) return null;
    const observation = cognitiveResult(response.result,answer.tool);
    return observation?.status === 'ok' && observation.complete &&
        stableKey(observation.value) === stableKey(unboxData(answer.value)) ? observation : null;
}

export function readReferenceIntentStop(response) {
    const tool = response?.result?.calls?.at(-1)?.tool;
    const receipt = tool && cognitiveResult(response.result,tool);
    return receipt && receipt.status !== 'ok' ? receipt : null;
}

// Passage-reference retention uses the verifier's original semantic effect.
export function referenceObservationForDialogue(observation) {
    return [passageAdapter.name,selectedVerifier].includes(observation?.tool) ? {...observation,tool:verifyTool} : observation;
}
