import {parseObservation} from '../../lib/observations.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {matchRecord,stableKey,unboxData,isVar} from '../../lib/terms.mjs';
import {groundRelationalSemantic} from '../relational-proof/index.mjs';
import {graphRelationalRequest,graphRelationalTools} from './relational.mjs';

const intent='answer.observed-property';
const terminal='observed-property-result';
const supportKinds=new Set(['public-source-entity','observed-property-target']);
const token=value=>typeof value==='string'&&value.length>0;
const distinct=rows=>[...new Map(rows.map(row=>[stableKey(row),row])).values()];
const plain=fact=>Object.fromEntries(Object.entries(fact).map(([key,value])=>[key,unboxData(value)]));

function acceptedReads(run,catalog){
    const accepted=new Set(parseSop(run.traceText??'').wires.filter(row=>row.type==='agent.event'&&row.kind==='observed')
        .map(row=>row.operation));
    return run.observations.flatMap(row=>{
        if(!accepted.has(row.operation))return [];
        const call=run.calls.find(call=>call.operation===row.operation&&call.tool===row.tool);
        if(!call||catalog.tools.find(tool=>tool.name===call.tool)?.kind!=='read')return [];
        const observation=parseObservation(row.text,{operation:row.operation,tool:row.tool,catalog});
        const receipts=observation.facts.filter(fact=>fact.concept==='cognition-result'&&fact.tool===call.tool);
        if(receipts.length!==1)return [];
        const receipt=plain(receipts[0]);
        if(stableKey(receipt.input)!==stableKey(call.args))return [];
        return [{facts:observation.facts,receipt}];
    });
}

function justifiedFact(id,run,reads){
    const fact=run.history.find(row=>row.id===id&&row.active);
    if(!fact)return null;
    const key=stableKey(fact.fact);
    const matches=reads.filter(row=>row.receipt.tool===fact.source&&row.receipt.status==='ok'&&row.receipt.complete&&
        row.receipt.epistemic==='observed'&&row.facts.some(observed=>stableKey(observed)===key));
    return {fact,receipt:matches.length===1?matches[0].receipt:null};
}

function provenCitations(receipt){
    if(!receipt)return [];
    return receipt.evidence.filter(row=>token(row?.id)&&typeof row.url==='string'&&row.url.startsWith('https://'));
}

function readResult(response,{catalog}){
    const [task]=parseSop(response.effectiveRequestText??'').wires;
    if(task?.concept!==intent)return null;
    const taskId=task.id.$ref;
    const run=response.result;
    if(!run?.observations||!run?.history)return {presentation:'There is no verified source result for this request.'};
    const reads=acceptedReads(run,catalog);
    const objective=run.assessments?.at(-1)?.objective;
    const support=distinct((objective?.trace??[]).filter(row=>row.kind==='query'&&['bound','supported','missing'].includes(row.state))
        .flatMap(row=>row.support??[])).map(id=>justifiedFact(id,run,reads))
        .filter(step=>step&&supportKinds.has(step.fact.fact.concept));
    const progress=distinct(support.flatMap(step=>provenCitations(step.receipt)));
    const supplied=support.filter(step=>!step.receipt).map(step=>({concept:step.fact.fact.concept,source:step.fact.source,
        fact:plain(step.fact.fact)}));
    if(response.status==='solved'){
        const root=objective?.trace?.find(row=>row.kind==='want'&&row.parent===taskId&&row.concept===terminal&&
            row.state==='supported'&&row.support?.length===1);
        const step=root&&justifiedFact(root.support[0],run,reads);
        const receipt=step?.receipt;
        if(!root?.pattern||!receipt||!matchRecord(root.pattern,step.fact.fact,new Map())||
            stableKey(unboxData(step.fact.fact.answer))!==stableKey(receipt.value)||
            !Array.isArray(receipt.value?.citations)||!receipt.value.citations.length||
            stableKey(provenCitations(receipt))!==stableKey(receipt.value.citations))
            return {presentation:'The source proof did not establish a verified final result.',citations:progress,supplied};
        return {observation:{...receipt,value:{...receipt.value,citations:distinct([...progress,...receipt.value.citations])}},supplied};
    }
    const wanted=objective?.goal??objective?.trace?.find(row=>row.kind==='want'&&row.parent===taskId&&row.concept===terminal)?.pattern;
    const relevant=wanted&&Object.entries(wanted).filter(([role,value])=>!['concept','polarity'].includes(role)&&!isVar(value));
    const matchesDemand=({receipt})=>relevant?.length&&relevant.every(([role,value])=>
        Object.hasOwn(receipt.input,role)&&stableKey(receipt.input[role])===stableKey(unboxData(value)));
    const stop=reads.findLast(read=>read.receipt.status==='not-found'&&matchesDemand(read))?.receipt;
    const multivalued=wanted?.concept==='observed-property-target'&&reads.findLast(read=>
        read.receipt.status==='ok'&&read.receipt.complete&&read.receipt.epistemic==='observed'&&matchesDemand(read)&&
        read.receipt.value?.values?.length>1&&read.facts.some(fact=>
            fact.concept===terminal&&stableKey(unboxData(fact.answer))===stableKey(read.receipt.value)));
    const citations=distinct([...progress,...provenCitations(multivalued?.receipt)]);
    const candidates=stop?.value?.candidates;
    const labels=Array.isArray(candidates)?candidates.filter(row=>token(row?.id)).map(row=>{
        const label=row.aliases?.find(token);
        return label?'“'+label+'” ('+row.id+')':row.id;
    }):[];
    const role=stop?.value?.reason==='ambiguous-entity'?'entity name':'relation';
    const presentation=labels.length>1
        ?'The graph matched this '+role+' to '+new Intl.ListFormat('en',{type:'disjunction'}).format(labels)+
            '. Ask the full question again with the intended ID.'+
            (progress.length?' I found evidence for an earlier step, shown below.':'')
        :multivalued?'The graph verified several values for an earlier step. The remaining relation needs one subject.'
            :progress.length?'I verified an earlier step in the graph, but the remaining relation could not be established.'
                :'The graph did not establish the source identity or relation needed to answer this question.';
    return {presentation,citations,supplied,stopped:stop};
}

/** Optional source strategy consuming the exact checked original semantic goal. */
export function createGraphRelationalStrategy(catalogText){
    return {tools:graphRelationalTools,catalogText,readResult,
        project(sop){
            const projection=groundRelationalSemantic(sop,{maxDepth:Infinity});
            if(projection.status!=='grounded')return null;
            const {entity,attributes:fields}=projection.input;
            const requestText=graphRelationalRequest({entity,fields});
            return requestText?{status:'grounded',reference:true,intent,requestText,evidence:projection.evidence}:null;
        }};
}
