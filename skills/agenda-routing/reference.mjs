import {declareFocusedCatalog,focusedCatalogTool,namedCatalogTool,readCatalogGoalResult} from '../catalog-read/native-focus.mjs';
import {attestedPassageTools} from '../catalog-read/attested-passage.mjs';
import {attestedCatalogTool} from '../catalog-read/attested-tools.mjs';
import {relatedSemanticPropertyTools} from '../catalog-read/related-semantic-property.mjs';
import {propertyInvestigation} from '../property-goal/patterns.generated.mjs';
import {passagePropertyTools} from '../catalog-read/passage-property.mjs';
import {sourceRecordFacts} from '../catalog-read/facts.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {buildToolCatalog,cognitiveRequest,cognitiveResult} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {readFactualQuery,factualTools} from '../factual/index.mjs';
import {publicQuestion,verifyTool} from '../evidence-qa/ground.mjs';
import {evidenceTools} from '../evidence-qa/index.mjs';
import {installIntentRoles} from './catalog.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {selectedPassageTools,selectedVerifier} from './supplied.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {stableKey,unboxData} from '../../lib/terms.mjs';
import {groundRelationalProof,groundRelationalSemantic,inspectRelationalFact,relationalTarget,resolvedRelationalType,validPart,maxHops} from '../relational-proof/index.mjs';
import {definitionIntent,lowerReferenceRequest,overviewIntent} from '../reference-request/index.mjs';
import {referenceRequestTools} from '../reference-request/tools.mjs';
import {groundWorldCatalogFact,worldCatalogTools} from '../world-catalog/index.mjs';

import {readRelationalTrace,relationalRead as stepTool,relationalFinish as last} from '../relational-proof/trace.mjs';

const stepFact = 'relational-observation';
const unrepresentedPolarity = /(?:\b(?:not|never)\b|n['’]t\b)/iu;
const standaloneFields = [field('sop','string'),field('text','string'),field('syntax','string')];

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
    observedFacts:sourceRecordFacts,
    name:'knowledge.resolve-catalog-property',kind:'read',family:'knowledge',
    description:'Resolve one standalone property in the typed world catalog.',
    inputFields:[...standaloneFields,field('catalogChoice','string',false)],
    async run(input,context) {
        const {worldCatalog,signal,catalogFacts}=context;
        const fromIndexedSource=await catalogFacts?.read(input,{signal});
        if(fromIndexedSource)return fromIndexedSource;
        if(input.catalogChoice!==undefined||input.catalogBinding!==undefined)return stop('unresolved-catalog-choice','invalid');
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

const chainFields = [field('entity','string'),field('attributes','Strings')];
const ref = id => ({$ref:id});
const chainSeed = input => input && validPart(input.entity) && Array.isArray(input.attributes) &&
    input.attributes.length>=2 && input.attributes.length<=maxHops && input.attributes.every(validPart);
const traceFields = input => input.path ?? [];
const sourceRows = path => path.flatMap(row=>row.citations);
const failChain = (reason,path,summary='The source chain is unresolved.',data={}) => {
    const citations=sourceRows(path);
    return result({...data,reason,citations,...(path.length && {verifiedStep:path.at(-1)})},summary,{status:'not-found',epistemic:'summary',evidence:citations});
};
function certifiedPath(path) {
    return Array.isArray(path) && path.every(step=>step &&
        typeof step.key==='string' && Array.isArray(step.citations) && step.citations.length &&
        step.citations.every(row=>row?.id && typeof row.url==='string' && row.url.startsWith('https://'))) &&
        new Set(path.map(step=>step.key)).size===path.length;
}
function relationalRequest(input) {
    const writer=createValueWriter('relational');
    let source=writer.lower('source',input);
    const queries=input.attributes.map((attribute,i)=>{
        const id=ref('hop_'+(i+1));
        const query={id,type:'semantic-goal.query',concept:stepFact,possessor:source,property:writer.lower('property',attribute)};
        source=id;
        return query;
    });
    return emitSemantic([{id:ref('task'),type:'semantic-goal.task',concept:'answer.composed-property',
        agent:'assistant',theme:source},...queries.reverse(),...writer.wires]);
}

export const relationalIntentTools = [
    {name:stepTool,nativeParameters:true,kind:'read',family:'knowledge',description:'Read one catalog property and bind its next typed entity.',
        inputFields:chainFields,
        async run(input,context) {
            const attribute=context.parameters?.attribute;
            const path=traceFields(input), index=path.length;
            const deadline=index ? input.deadline : performance.now()+chainMs;
            let bytes=index ? input.bytes : 0;
            if (!chainSeed(input) || !certifiedPath(path) || index>=input.attributes.length || attribute!==input.attributes[index] ||
                index && (!Number.isFinite(deadline) || typeof input.type!=='string') ||
                !validBytes(bytes,chainBytes)) return stop('invalid-chain-state','invalid');
            if (bytes===chainBytes) return failChain('budget',path);
            const found=await chainRead(context,deadline,within=>lookup({entity:input.entity,
                attribute,...(index && {type:input.type}),maxBytes:chainBytes-bytes},within));
            if (!found) return failChain('budget',path);
            if (found.status!=='ok') return failChain(found.value?.reason,path,found.summary,found.value);
            const fact=inspectRelationalFact(found.value,index ? input.type : undefined);
            if (!fact) return failChain('uncited-or-mismatched-observation',path);
            if (!validBytes(found.value.bytes,chainBytes-bytes)) return failChain('budget',path);
            if (path.some(step=>step.key===fact.key)) return failChain('cyclic',path);
            bytes+=found.value.bytes;
            const nextPath=[...path,{key:fact.key,input:{entity:input.entity,attribute},
                values:fact.values,citations:fact.citations}];
            const citations=sourceRows(nextPath);
            const state={...input,path:nextPath,bytes,deadline};
            const observed=(value,summary)=>result(value,summary,{epistemic:'observed',evidence:citations,
                facts:[{concept:stepFact,possessor:input,property:attribute,theme:value}]});
            if (nextPath.length===input.attributes.length)
                return observed({...state,values:fact.values},'Observed the terminal catalog property.');
            const {entity,targets,reason}=relationalTarget(found.value,fact.values);
            if (reason) return failChain(reason,nextPath);
            let type=targets[0];
            if (targets.length>1) {
                if (bytes===chainBytes) return failChain('budget',nextPath);
                if (!context.worldCatalog?.find) return failChain('unresolved-target-type',nextPath);
                const discovered=await chainRead(context,deadline,within=>within.worldCatalog.find(entity,
                    {limit:64,signal:within.signal,maxBytes:chainBytes-bytes}));
                if (!validBytes(discovered?.bytes,chainBytes-bytes)) return failChain('budget',nextPath);
                bytes+=discovered.bytes;
                type=resolvedRelationalType({...discovered,candidates:discovered.candidates?.filter(row=>targets.includes(row.type))},targets);
                if (!type) return failChain(discovered.status==='budget'?'budget':'unresolved-target-type',nextPath);
            }
            return observed({...state,entity,type,bytes},'Observed one catalog-linked entity with its declared type.');
        }},
    {name:last,kind:'pure',family:'knowledge',description:'Verify and render the terminal fact of an observed source chain.',
        inputFields:chainFields,
        async run(input) {
            const path=traceFields(input);
            if (!chainSeed(input) || path.length!==input.attributes.length || !certifiedPath(path) ||
                !Array.isArray(input.values) || !input.values.length) return stop('missing-observed-binding','invalid');
            const citations=sourceRows(path);
            if (!Number.isFinite(input.deadline) || performance.now()>=input.deadline) return failChain('budget',path);
            return result({values:input.values,citations,hopCitations:path.map(step=>step.citations)},
                'The cited records give '+input.values.join(', ')+'.',{epistemic:'observed',evidence:citations});
        }},
];

/** Native nested queries derived from the complete semantic path. */
export function lowerRelationalIntent(sop,{text,syntax,wholeQuestion,syntaxAssist=true}={}) {
    if (!wholeQuestion || typeof text==='string' && unrepresentedPolarity.test(text)) return null;
    const semantic=groundRelationalSemantic(sop);
    const possession=syntaxAssist&&semantic.evidence?.projection==='semantic-possession' && typeof text==='string';
    const projected=semantic.status==='grounded' && !possession ? semantic :
        syntax && (syntaxAssist || possession) ? groundRelationalProof(sop,{text,syntax}) : null;
    return projected?.status==='grounded' ? {requestText:relationalRequest(projected.input),evidence:projected.evidence} : null;
}

/** Lower only the fully qualified query into a symbolic intent. No provider is chosen here. */
export function lowerReferenceIntent(sop,{text,syntax,wholeQuestion,allowPassage=false,syntaxAssist=true}={}) {
    const relational=lowerRelationalIntent(sop,{text,syntax,wholeQuestion,syntaxAssist});
    if (relational) return relational.requestText;
    if (!wholeQuestion || typeof sop !== 'string' || sop.length > 8192 || !checkSemanticGoal(sop).ok ||
        typeof text !== 'string') return null;
    const single=Array.isArray(syntax) && syntax.length===1 ? syntax[0] : syntax;
    if (typeof single!=='string') return null;
    if ((!allowPassage && !readFactualQuery(sop)) || !publicQuestion({sop,text,syntax:single})) return null;
    return cognitiveRequest('answer.source-question',{sop,text,syntax:single});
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

function declareRelationalObservation(compiled) {
    const catalog=parseSop(compiled.catalogText).wires;
    const row=(destination,id,type,fields)=>destination.push({id:ref('relational_'+id),type,...fields});
    const native=(id,type,fields)=>row(catalog,id,type,fields);
    const variable=$var=>({$var});
    const provider=catalog.find(wire=>wire.type==='tool.spec'&&wire.name===stepTool);
    const terminal=catalog.find(wire=>wire.type==='tool.spec'&&wire.name===last);
    const outcome=catalog.find(wire=>wire.type==='tool.outcome'&&wire.tool.$ref===provider.id.$ref&&wire.name==='ok');
    const fact=ref('relational_receipt');
    native('receipt','fact.spec',{concept:stepFact,mode:'receipt'});
    for (const [role,datatype] of [['possessor','Record'],['property','string'],['theme','Record']])
        native('slot_'+role,'fact.slot',{fact,role,datatype,required:true});
    native('value','query.binding',{concept:stepFact,role:'theme'});
    native('attribute','tool.param',{tool:provider.id,name:'attribute',variable:variable('attribute'),datatype:'string',required:true});
    const pattern=ref('relational_observed');
    native('observed','kb.pattern',{concept:stepFact,possessor:variable('input'),property:variable('attribute'),theme:variable('value')});
    native('provide','tool.provide',{tool:provider.id,pattern});
    native('observe','tool.observe',{outcome:outcome.id,pattern,required:true});
    native('terminal_pattern','kb.pattern',{concept:stepFact,theme:variable('input')});
    native('terminal_need','tool.need',{tool:terminal.id,order:1,pattern:ref('relational_terminal_pattern')});
    return {...compiled,catalogText:serializeCircuit(catalog)};
}

export function prepareReferenceIntents(definitions,source,base,{catalogExtensions=[]}={}) {
    const declarations=parseSop(source).wires;
    const effects=declarations.filter(row=>row.type==='routing.effect');
    const providers=referenceRequestTools.filter(tool=>effects.some(row=>row.tool===tool.name));
    const availableIntents=new Set(declarations.filter(row=>row.type==='routing.intent' &&
        [overviewIntent,definitionIntent].includes(row.name) &&
        effects.some(effect=>effect.intent.$ref===row.id.$ref)).map(row=>row.name));
    const hasSelectedSpan = declarations.some(row => row.type === 'routing.need' && row.tool === selectedVerifier);
    const all = [...definitions,factualAdapter,worldIntentTool,passageAdapter,...relationalIntentTools,...providers,
        ...(base?.catalogGoalText ? [focusedCatalogTool,namedCatalogTool,...passagePropertyTools,...relatedSemanticPropertyTools] : []),
        ...(base?.catalogAttestationText ? [attestedCatalogTool,...attestedPassageTools] : []),
        ...(hasSelectedSpan ? selectedPassageTools : [])].map(semanticTool);
    const generated = buildToolCatalog(all);
    const combined = {...generated,...base};
    if (base) for (const key of ['catalogText','bindingText','interpretationText','knowledgeText','manifestText']) {
        const original = parseSop(base[key]).wires;
        const ids = new Set(original.map(wire => wire.id.$ref));
        const added = parseSop(generated[key]).wires.filter(wire => !ids.has(wire.id.$ref));
        combined[key] = serializeCircuit([...original,...added]);
    }
    // Native extensions can supply required parameter premises of their own tools.
    if(catalogExtensions.length)combined.catalogText=serializeCircuit([combined.catalogText,...catalogExtensions]
        .flatMap(text=>parseSop(text).wires));
    const compiled=declareFocusedCatalog(declareRelationalObservation(installIntentRoles(combined,source)));
    if(base?.catalogGoalText)compiled.catalogText=serializeCircuit([compiled.catalogText,propertyInvestigation]
        .flatMap(text=>parseSop(text).wires));
    return {definitions:all, compiled,
        lowerReferenceRequest:(sop,evidence)=>lowerReferenceRequest(sop,{...evidence,availableIntents})};
}

export function readReferenceIntentResult(response) {
    if (response?.status !== 'solved') return null;
    const focused=readCatalogGoalResult(response);
    if(focused)return focused;
    const answer = response.result?.facts?.findLast(fact => fact.concept === 'intent-result');
    if (!answer || !response.result.calls.some(call => call.tool === answer.tool &&
        stableKey(call.args.input) === stableKey(unboxData(answer.input)))) return null;
    const observation = cognitiveResult(response.result,answer.tool);
    if (observation?.status!=='ok' || !observation.complete ||
        stableKey(observation.value)!==stableKey(unboxData(answer.value))) return null;
    if (observation.tool===last && !readRelationalTrace({status:response.status,observation,
        calls:response.result.calls,attempts:response.result.facts})?.complete) return null;
    return observation;
}

export function readReferenceIntentStop(response) {
    if(response?.status==='solved')return null;
    const run=response?.result;
    const tool=run?.calls?.at(-1)?.tool;
    const receipt=tool&&cognitiveResult(run,tool);
    if(receipt&&receipt.status!=='ok'&&receipt.value?.question)return receipt;
    // A later local miss must not discard an earlier ambiguity for the same request.
    if(receipt?.status==='not-found') {
        const ambiguity=run?.facts?.findLast(fact=>fact.concept==='cognition-result'&&fact.status==='not-found'&&
            stableKey(unboxData(fact.input))===stableKey(receipt.input)&&
            unboxData(fact.value)?.reason==='ambiguous-source-identity');
        if(ambiguity)return Object.fromEntries(Object.entries(ambiguity).map(([key,value])=>[key,unboxData(value)]));
    }
    return receipt&&receipt.status!=='ok'?receipt:null;
}

// Passage-reference retention uses the verifier's original semantic effect.
export function referenceObservationForDialogue(observation) {
    return [passageAdapter.name,selectedVerifier].includes(observation?.tool) ? {...observation,tool:verifyTool} : observation;
}
