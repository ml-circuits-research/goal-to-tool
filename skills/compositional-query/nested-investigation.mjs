import {checkSemanticGoal,queriedTarget} from '../../lib/semantic-goal.mjs';
import {stableKey,unboxData} from '../../lib/terms.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {acceptedReads} from './receipts.mjs';

export const nestedCandidate='observed-nested-relation-candidate';
export const nestedEvidence='observed-nested-relation-property';
export const nestedKey={subject:'Record',field:'string',criteria:'Record'};
export const nestedPorts={subject:'subject',field:'field',criteria:'criteria'};
export const nestedIdentity='verified-nested-relation-identity';
const task='answer.composed-source-property';
const named='composed-query-identity';
const ref=$ref=>({$ref});
const roles=new Set(['agent','theme','recipient','beneficiary','location','source','destination','instrument']);
const only=(wire,role)=>{const slots=wire?.slots.filter(slot=>slot.key===role);return slots?.length===1?slots[0]:undefined;};
const text=slot=>slot?.kind==='string'&&slot.value.trim()&&slot.value.length<=220?slot.value:null;
const link=slot=>slot?.kind==='ref'?slot.value.$ref:null;
const captures=wire=>wire.slots.map(slot=>({node:wire.id,role:slot.key,kind:slot.kind,value:slot.value}));
const cite=row=>typeof row?.id==='string'&&row.id.length<=240&&typeof row.url==='string'&&row.url.startsWith('https://');

/** Explicit two-participant topology. No missing role is inferred from a predicate label. */
export function readNestedRelation(sop){
    if(typeof sop!=='string'||sop.length>8192)return null;
    const checked=checkSemanticGoal(sop);
    if(!checked.ok)return null;
    const graph=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const root=graph.get(checked.root);
    const field=text(only(root,'concept'));
    const owner=graph.get(link(only(root,'possessor')));
    const clause=graph.get(link(only(owner,'property')));
    const relation=text(only(clause,'concept'));
    if(root?.type!=='semantic-goal.query'||owner?.type!=='semantic-goal.query'||
        !['semantic-goal.info','semantic-goal.query'].includes(clause?.type)||!field||!relation||
        ![root,owner,clause].every(wire=>wire.slots.every(slot=>!['condition','depends','given','either','mood'].includes(slot.key)))||
        root.slots.some(slot=>['name','identity','quantity','property'].includes(slot.key))||
        owner.slots.some(slot=>['name','quantity'].includes(slot.key)))return null;
    const participants=clause.slots.filter(slot=>roles.has(slot.key));
    if(participants.length!==2||participants[0].key===participants[1].key)return null;
    const anchors=participants.flatMap(slot=>{
        const node=graph.get(link(slot));
        const names=node?.slots.filter(child=>child.key==='name');
        if(!node||!names?.length||!names.every(text)||node.slots.some(child=>!['name','inferred'].includes(child.key)))return [];
        return [{slot,node,label:names.map(child=>child.value).join(' ')}];
    });
    if(anchors.length!==1||anchors[0].label.length>220)return null;
    const [{slot:anchorSlot,node:anchor,label}]=anchors;
    const answer=participants.find(slot=>slot!==anchorSlot);
    const queried=queriedTarget(answer,graph);
    if(link(answer)!==owner.id&&!queried)return null;
    if(queried?.kind==='noun'&&link(answer)!==owner.id)return null;
    if(new Set([root.id,owner.id,clause.id,anchor.id]).size!==4)return null;
    const disposition=slot=>(
        slot.node===root.id&&['concept','possessor'].includes(slot.role)||
        slot.node===owner.id&&['property','identity'].includes(slot.role)||
        slot.node===clause.id&&['concept',anchorSlot.key,answer.key].includes(slot.role)||
        slot.node===anchor.id&&slot.role==='name'
    )?'bound':'pending';
    const witness=checked.wires.flatMap(captures).map(slot=>({...slot,state:disposition(slot)}));
    return {originalSemanticGoal:sop,node:owner.id,relation,clause:clause.id,
        anchor:{node:anchor.id,label,role:anchorSlot.key},target:{node:owner.id,role:answer.key,
            ...(text(only(owner,'concept'))&&{className:text(only(owner,'concept'))})},
        continuation:{node:root.id,field},witness,pending:witness.filter(slot=>slot.state==='pending')};
}

export function matchesNestedRelation({criteria,field}){
    const rebuilt=readNestedRelation(criteria?.originalSemanticGoal);
    return rebuilt&&field===rebuilt.relation&&stableKey(criteria)===stableKey(rebuilt)?rebuilt:null;
}

function anchorScope(criteria){
    const {originalSemanticGoal,anchor}=criteria;
    return {originalSemanticGoal,node:anchor.node,selector:anchor.label,pending:[]};
}

export function lowerNestedRelation(criteria){
    const {originalSemanticGoal,continuation}=criteria;
    const writer=createValueWriter('nested');
    const lower=(value)=>writer.lower('source',value);
    const rows=[
        {id:ref('task'),type:'semantic-goal.task',concept:task,agent:'assistant',topic:ref('owner'),
            property:writer.lower('property',continuation.field),source:lower({originalSemanticGoal,node:continuation.node,
                selector:continuation.field,pending:criteria.pending.filter(row=>row.node===continuation.node)})},
        {id:ref('owner'),type:'semantic-goal.query',concept:nestedIdentity,possessor:ref('anchor'),
            property:writer.lower('property',criteria.relation),source:lower(criteria)},
        {id:ref('anchor'),type:'semantic-goal.query',concept:named,source:lower(anchorScope(criteria))}
    ];
    const requestText=emitSemantic([...rows,...writer.wires]);
    return checkSemanticGoal(requestText).ok?requestText:null;
}

function activeEvidence(run,reads,pattern,concept,output){
    return reads.flatMap(({receipt,facts})=>{
        if(receipt.epistemic!=='observed'||receipt.status!=='ok'||!receipt.complete)return [];
        return facts.filter(fact=>fact.concept===concept&&Object.keys(nestedKey).every(role=>
            stableKey(fact[role])===stableKey(pattern[role]))&&
            run.history.some(row=>row.active&&row.source===receipt.tool&&stableKey(row.fact)===stableKey(fact)))
            .map(fact=>({value:unboxData(fact[output]),receipt}))
            .filter(row=>stableKey(row.value)===stableKey(row.receipt.value?.[output]));
    });
}
export const cited=rows=>Array.isArray(rows)&&rows.length>0&&rows.length<=16&&rows.every(cite);
export const sourceValues=values=>Array.isArray(values)&&values.length>0&&values.length<=4&&
    values.every(value=>typeof value?.label==='string'&&value.label.trim()&&value.label.length<=240&&
        value.term&&typeof value.term==='object');
export function presentNestedRelation(response,{catalog}={}){
    const run=response?.result;
    if(!catalog||run?.status!==response?.status||!['blocked','budget','tool_stopped'].includes(response?.status)||
        !Array.isArray(run.history)||!Array.isArray(run.assessments))return null;
    try{return presentCheckedRun(response,run,catalog);}
    catch{return null;}
}

function presentCheckedRun(response,run,catalog){
    const objective=run.assessments.at(-1)?.objective;
    const pattern=objective?.goal;
    if(pattern?.concept!==nestedIdentity||objective.query!=='owner'||pattern.polarity!=='positive')return null;
    const criteria=matchesNestedRelation({criteria:unboxData(pattern.criteria),field:pattern.field});
    if(!criteria||lowerNestedRelation(criteria)!==response.effectiveRequestText)return null;
    const anchor=objective.trace?.find(row=>row.source==='anchor'&&row.kind==='query'&&row.concept===named);
    if(anchor?.state!=='supported'||stableKey(unboxData(anchor.value))!==stableKey(unboxData(pattern.subject))||
        stableKey(unboxData(anchor.pattern?.criteria))!==stableKey(anchorScope(criteria)))return null;
    const reads=acceptedReads(run,catalog);
    if(!reads.some(({receipt,facts})=>receipt.status==='ok'&&receipt.epistemic==='observed'&&receipt.complete&&
        facts.some(fact=>fact.concept===named&&stableKey(unboxData(fact.identity))===stableKey(unboxData(pattern.subject))&&
            stableKey(unboxData(fact.criteria))===stableKey(anchorScope(criteria))&&
            stableKey(unboxData(fact.identity))===stableKey(receipt.value?.identity)&&
            run.history.some(row=>anchor.support?.includes(row.id)&&row.active&&row.source===receipt.tool&&
                stableKey(row.fact)===stableKey(fact)))))return null;
    const leads=activeEvidence(run,reads,pattern,nestedCandidate,'candidate');
    const studied=activeEvidence(run,reads,pattern,nestedEvidence,'answer').find(row=>{
        const {candidate,values,citations,...scope}=row.value??{};
        return typeof candidate?.label==='string'&&candidate.label.trim()&&candidate.label.length<=240&&
            sourceValues(values)&&cited(citations)&&stableKey(row.receipt.evidence)===stableKey(citations)&&
            stableKey(row.receipt.input?.candidate)===stableKey(candidate)&&
            stableKey(candidate?.anchor)===stableKey(unboxData(pattern.subject))&&
            stableKey(scope.identity)===stableKey(candidate?.identity)&&
            scope.field===criteria.continuation.field&&
            leads.some(lead=>stableKey(lead.value)===stableKey(candidate)&&cited(lead.receipt.evidence)&&
                stableKey(lead.receipt.evidence)===stableKey(candidate.citations));
    });
    if(!studied)return null;
    const {value}=studied;
    const lead=leads.find(row=>stableKey(row.value)===stableKey(value.candidate));
    const names=new Intl.ListFormat('en').format(value.values.map(row=>row.label));
    const limits=[...new Set(criteria.pending.map(row=>row.role==='concept'&&row.node===criteria.node?
        'requested class':row.role))];
    return {openGoal:true,presentation:'If '+value.candidate.label+' is the intended record, the source records '+
        '“'+value.field+'” as '+names+'. The relation “'+criteria.relation+'” and the requested result remain unverified.'+
        (limits.length?' The observations do not establish '+new Intl.ListFormat('en').format(limits)+'.':''),
        citations:[...new Map([...lead.receipt.evidence,...value.citations].map(row=>[row.id,{...row,candidateEvidence:true}])).values()]};
}
