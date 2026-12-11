import {acceptedReads} from '../compositional-query/receipts.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {isRef,matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {decodeValueReference} from '../../lib/values.mjs';
import {intent,lowerObligation,requestRoles} from './projection.mjs';
import {scope,select} from './contracts.mjs';

const verified='qo-verified-extremum';
const recorded='qo-recorded-extremum';
const plain=fact=>Object.fromEntries(Object.entries(fact).map(([role,value])=>[role,unboxData(value)]));
const same=(a,b)=>stableKey(a)===stableKey(b);
const list=row=>new Intl.ListFormat('en').format(row);
function resultScope(effectiveRequest){
    if(typeof effectiveRequest!=='string')return null;
    const {wires}=parseSop(effectiveRequest);
    const [root]=wires;
    if(root?.concept!==intent)return null;
    const graph=new Map(wires.map(wire=>[wire.id.$ref,wire]));
    const fields=Object.fromEntries(Object.entries(requestRoles).map(([key,role])=>{
        const value=root[role],decoded=isRef(value)?decodeValueReference(value,graph):{handled:false};
        return [key,decoded.handled?unboxData(decoded.value):value];
    }));
    if(Object.values(fields).some(value=>typeof value!=='string')||lowerObligation(fields)!==effectiveRequest)return null;
    return fields;
}

function supportClosure(run,roots){
    const active=new Map(run.history.filter(row=>row.active).map(row=>[row.id,row]));
    const iterations=new Map(run.changes.flatMap(change=>
        (change.added??[]).map(id=>[id,change.iteration])));
    const proofByIteration=new Map(run.plans.map(plan=>[plan.iteration,plan.proof]));
    const supported=new Set();
    function collect(proof){
        if(!proof)return;
        if(proof.kind==='fact')visit(proof.fact);
        else proof.children?.forEach(collect);
    }
    function visit(id){
        if(!active.has(id)||supported.has(id))return;
        supported.add(id);
        collect(proofByIteration.get(iterations.get(id)));
    }
    roots.forEach(visit);
    return supported;
}

export function presentTypedObligation(response,{catalog}={}){
    const run=response?.result;
    if(!catalog||run?.status!==response?.status||!Array.isArray(run?.history))return null;
    try{
        const request=resultScope(response.effectiveRequestText);
        if(!request)return null;
        const objective=run.assessments.at(-1)?.objective;
        const wanted=objective?.trace?.find(row=>row.kind==='want'&&row.concept===verified);
        const desired=wanted?.pattern;
        const read=acceptedReads(run,catalog,{kinds:['read','pure']});
        const active=(concept,epistemic)=>read.flatMap(({receipt,facts})=>facts.filter(fact=>fact.concept===concept&&
            receipt.epistemic===epistemic).flatMap(fact=>run.history.filter(row=>row.active&&
                row.source===receipt.tool&&same(row.fact,fact)).map(row=>({fact:plain(fact),receipt,id:row.id}))));
        if(!desired||!Object.entries(request).every(([key,value])=>desired[key]===value))return null;
        const anchor={...request,anchor:desired.anchor};
        const witness=fact=>Object.entries(select(anchor,scope)).every(([key,value])=>fact[key]===value);
        const citationsFor=support=>[...new Map(['qo-enumerated-set','qo-class-evidence','qo-date-evidence'].flatMap(concept=>
            active(concept,'observed').filter(({fact,id})=>(!support||support.has(id))&&witness(fact)&&
                (fact.classKey===undefined||fact.classKey===request.classKey)&&
                (fact.dateField===undefined||fact.dateField===request.dateField)).flatMap(({receipt})=>receipt.evidence))
            .filter(row=>typeof row?.id==='string'&&typeof row.url==='string'&&row.url.startsWith('https://'))
            .map(row=>[row.id,row])).values()];
        if(response.status==='solved'){
            const matches=run.history.filter(row=>row.active&&row.fact.concept===verified&&matchRecord(desired,row.fact,new Map()));
            const terminal=active(verified,'entailed').filter(({fact,receipt,id})=>wanted.support?.includes(id)&&receipt.complete&&receipt.status==='ok'&&
                witness(fact)&&same(fact.winners,receipt.value?.winners)&&fact.bestDate===receipt.value?.bestDate&&
                fact.empty===receipt.value?.empty&&Object.entries(request).every(([key,value])=>fact[key]===value));
            if(matches.length!==1||terminal.length!==1)return {openGoal:true,
                presentation:'The active evidence does not establish one consistent result for the requested scope.'};
            const {fact,id}=terminal[0];
            const citations=citationsFor(supportClosure(run,[id]));
            return {presentation:fact.empty?
                'The verified source collection has no qualifying records.':
                'The source records '+list(fact.winners)+' at the requested extremum on '+fact.bestDate+'.',citations};
        }
        if(!['blocked','budget','tool_stopped'].includes(response.status))return null;
        const candidate=active(recorded,'entailed').find(({fact,receipt})=>receipt.complete&&receipt.status==='ok'&&
            witness(fact)&&['classKey','dateField','comparison','bound','order'].every(role=>fact[role]===request[role])&&
            same(fact.winners,receipt.value?.winners)&&fact.bestDate===receipt.value?.bestDate);
        const notes=active('qo-obstruction','summary').filter(({fact})=>witness(fact)&&
            ['classKey','dateField','comparison','bound','order'].every(role=>fact[role]===undefined||fact[role]===request[role]));
        if(candidate?.fact.winners?.length)return {openGoal:true,
            presentation:'Among the confirmed qualifying records, '+list(candidate.fact.winners)+' reached '+candidate.fact.bestDate+
                '. The full source extremum remains open.',citations:citationsFor(supportClosure(run,[candidate.id]))};
        if(notes.length)return {openGoal:true,presentation:notes.at(-1).fact.detail,citations:citationsFor()};
    }catch{/* Malformed or uncoupled evidence cannot support presentation. */}
    return null;
}
