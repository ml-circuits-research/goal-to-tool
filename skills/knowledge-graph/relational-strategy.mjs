import {parseObservation} from '../../lib/observations.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {matchRecord,stableKey,unboxData,isVar} from '../../lib/terms.mjs';
import {groundRelationalSemantic} from '../relational-proof/index.mjs';
import {graphAliasInspectionTool,graphRelationalRequest,graphRelationalTools} from './relational.mjs';

const intent='answer.observed-property';
const terminal='observed-property-result';
const supportKinds=new Set(['public-source-entity','observed-property-target']);
const token=value=>typeof value==='string'&&value.length>0;
const distinct=rows=>[...new Map(rows.map(row=>[stableKey(row),row])).values()];
const plain=fact=>Object.fromEntries(Object.entries(fact).map(([key,value])=>[key,unboxData(value)]));

export function acceptedReads(run,catalog){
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
    const match=matches.length===1?matches[0]:null;
    return {fact,receipt:match?.receipt??null,observed:match?.facts??[]};
}

function provenCitations(receipt){
    if(!receipt)return [];
    return receipt.evidence.filter(row=>token(row?.id)&&typeof row.url==='string'&&row.url.startsWith('https://'));
}

function witnessedSupport(step){
    const {receipt,observed}=step;
    if(!receipt)return false;
    const fact=step.fact.fact;
    if(fact.concept==='public-source-entity')return fact.name===receipt.input?.name&&
        fact.source===receipt.input?.source&&stableKey(unboxData(fact.identity))===stableKey(receipt.value?.identity);
    return fact.concept==='observed-property-target'&&fact.field===receipt.input?.field&&
        stableKey(unboxData(fact.subject))===stableKey(receipt.input?.subject)&&
        receipt.value?.values?.length===1&&
        stableKey(unboxData(fact.target))===stableKey(receipt.value.values[0].identity)&&
        observed.some(row=>row.concept===terminal&&row.field===fact.field&&
            stableKey(row.subject)===stableKey(fact.subject)&&stableKey(unboxData(row.answer))===stableKey(receipt.value));
}

function describeProgress(support,extra){
    const aliases=new Map(), relations=[];
    for(const step of support){
        if(!step.receipt)continue;
        const {input,value}=step.receipt;
        if(step.fact.fact.concept==='public-source-entity'&&token(input.name)&&token(value.identity?.id))
            aliases.set(value.identity.id,input.name);
        else relations.push(step.receipt);
    }
    if(extra)relations.push(extra);
    const label=id=>aliases.has(id)?'“'+aliases.get(id)+'” ('+id+')':id;
    const statements=[];
    for(const {input,value} of distinct(relations).slice(-3)){
        const targets=value.values.slice(0,4).map(entry=>{
            const id=entry.identity.id;
            const name=entry.labels?.find(token);
            if(name)aliases.set(id,name);
            return label(id);
        });
        const list=new Intl.ListFormat('en').format(targets);
        statements.push('The graph records “'+input.field+'” for '+label(input.subject.id)+' as '+list+
            (value.values.length>targets.length?' and '+(value.values.length-targets.length)+' more.':'.'));
    }
    if(statements.length)return statements.join(' ');
    const seed=[...aliases].at(-1);
    return seed?'The graph resolved “'+seed[1]+'” to '+seed[0]+'.':'';
}

function remainingProperty(wanted){
    const subject=unboxData(wanted?.subject)?.id;
    if(!token(wanted?.field))return '';
    return 'The graph did not establish “'+wanted.field+'”'+(token(subject)?' for '+subject:'')+'.';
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
    const witnessed=support.filter(witnessedSupport);
    const progress=distinct(witnessed.flatMap(step=>provenCitations(step.receipt)));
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
    const inspections=(run.assessments??[]).map(row=>row.investigation?.demand)
        .filter(demand=>demand?.concept==='source-entity-options');
    const inspected=stop?.value?.reason==='ambiguous-entity'&&reads.findLast(read=>
        read.receipt.status==='ok'&&read.receipt.complete&&read.receipt.epistemic==='candidate'&&matchesDemand(read)&&
        read.facts.some(fact=>fact.concept==='source-entity-options'&&
            stableKey(unboxData(fact.inspection))===stableKey(read.receipt.value)&&
            inspections.some(demand=>matchRecord(demand,fact,new Map()))));
    const descriptions=provenCitations(inspected?.receipt).map(row=>({...row,candidateEvidence:true}));
    const citations=distinct([...progress,...provenCitations(multivalued?.receipt),...descriptions]);
    const options=inspected?.receipt?.value??stop?.value;
    const candidates=options?.candidates;
    const labels=Array.isArray(candidates)?candidates.filter(row=>token(row?.id)).map(row=>{
        const label=row.aliases?.find(token);
        const classes=row.descriptions?.map(item=>item.label).filter(token).join(', ');
        return (label?'“'+label+'” ('+row.id+')':row.id)+(classes?', source record for “'+(row.descriptionLabel??options.descriptionField)+'” lists '+classes:'');
    }):[];
    const entityAmbiguity=stop?.value?.reason==='ambiguous-entity';
    const role=entityAmbiguity?'entity name':'relation';
    const selector=entityAmbiguity?wanted?.name:wanted?.field;
    const field=token(selector)?role+' “'+selector+'”':'this '+role;
    const partial=describeProgress(witnessed,multivalued?.receipt);
    const remaining=labels.length>1
        ?'The graph matched '+field+' to '+new Intl.ListFormat('en',{type:'disjunction'}).format(labels)+
            (options?.truncated?'. More matches exist beyond the inspection limit.':'.')+
            ' Ask the full question again with the intended ID.'
        :multivalued?'A single value for “'+wanted.field+'” is needed to check '+(token(task.property)?'“'+task.property+'”':'the next relation')+'.'
            :remainingProperty(wanted)||'The graph did not establish the source identity or relation needed to answer this question.';
    const presentation=[partial,remaining].filter(Boolean).join(' ');
    return {presentation,citations,supplied,stopped:stop};
}

/** Optional source strategy consuming the exact checked original semantic goal. */
export function createGraphRelationalStrategy(catalogText,{investigationText}={}){
    return {tools:investigationText?[...graphRelationalTools,graphAliasInspectionTool]:graphRelationalTools,
        catalogText:investigationText?catalogText+'\n'+investigationText:catalogText,readResult,
        project(sop){
            const projection=groundRelationalSemantic(sop,{maxDepth:Infinity});
            if(projection.status!=='grounded')return null;
            const {entity,attributes:fields}=projection.input;
            const requestText=graphRelationalRequest({entity,fields});
            return requestText?{status:'grounded',reference:true,intent,requestText,evidence:projection.evidence}:null;
        }};
}
