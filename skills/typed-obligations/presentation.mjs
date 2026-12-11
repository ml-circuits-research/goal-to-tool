import {calendarDay,calendarRoles,isIsoDay} from '../calendar-day/index.mjs';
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
        const value=root[role];
        if(key==='bound'&&isRef(value)&&graph.get(value.$ref)?.concept===calendarDay){
            const query=graph.get(value.$ref);
            return [key,Object.fromEntries(Object.entries(calendarRoles).map(([name,slot])=>[name,query[slot]]))];
        }
        const decoded=isRef(value)?decodeValueReference(value,graph):{handled:false};
        return [key,decoded.handled?unboxData(decoded.value):value];
    }));
    if(Object.entries(fields).some(([key,value])=>typeof value!=='string'&&(key!=='bound'||!value||typeof value!=='object'))||lowerObligation(fields)!==effectiveRequest)return null;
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
        if(!desired&&['blocked','budget','tool_stopped'].includes(response.status)){
            const binding=objective?.trace?.find(row=>row.source==='anchor'&&row.kind==='query'&&
                row.parent==='request'&&row.relation==='recipient'&&row.concept==='qo-identity');
            if(binding?.state==='missing'){
                const exact=fact=>['source','revision','label'].every(key=>fact?.[key]===request[key]);
                const ambiguity=active('qo-identity-ambiguity','candidate').find(({fact,receipt})=>
                    exact(fact)&&exact(binding.pattern)&&receipt.status==='partial'&&
                    same(fact.candidates,receipt.value?.candidates)&&fact.truncated===receipt.value?.truncated);
                if(ambiguity){
                    const {fact,receipt}=ambiguity;
                    const options=fact.candidates.slice(0,5);
                    const suffix=fact.truncated||fact.candidates.length>options.length?' The source may have additional matches.':'';
                    return {openGoal:true,presentation:'The source has competing identities for '+request.label+
                        (options.length?'. It lists '+list(options)+'.':'.')+suffix+' The requested collection remains open.',
                    citations:receipt.evidence.filter(row=>typeof row?.id==='string'&&
                        typeof row.url==='string'&&row.url.startsWith('https://')).slice(0,5)};
                }
            }
        }
        if(request.bound&&typeof request.bound==='object'){
            const binding=objective?.trace?.find(row=>row.source==='calendar'&&row.kind==='query'&&
                row.parent==='request'&&row.relation==='time'&&row.concept===calendarDay);
            const sameParts=fact=>Object.entries(request.bound).every(([key,value])=>fact[key]===value);
            const dates=new Set(active(calendarDay,'entailed').filter(({id,fact,receipt})=>binding?.support?.includes(id)&&
                receipt.status==='ok'&&receipt.complete&&isIsoDay(fact.date)&&receipt.value?.date===fact.date&&
                binding.value===fact.date&&sameParts(fact)).map(({fact})=>fact.date));
            if(dates.size!==1){
                if(['blocked','budget','tool_stopped'].includes(response.status)&&binding?.state==='missing'&&
                    sameParts(binding.pattern??{})&&active('calendar-day-obstruction','summary').some(({fact,receipt})=>
                        receipt.status==='partial'&&fact.reason==='invalid-calendar-day'&&
                        receipt.value?.reason===fact.reason&&sameParts(fact)))
                    return {openGoal:true,presentation:'The calendar components did not establish a valid day. The requested date constraint remains open.'};
                return null;
            }
            request.bound=dates.values().next().value;
        }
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
        if(candidate?.fact.winners?.length){
            const scopeChecked=run.history.some(row=>row.active&&row.fact.concept==='qo-scope'&&
                witness(row.fact)&&row.fact.scopeVerified===true);
            const description=scopeChecked?'Among the confirmed qualifying records, ':'Among the records returned with unresolved relation scope, ';
            return {openGoal:true,presentation:description+list(candidate.fact.winners)+' reached '+candidate.fact.bestDate+
                '. The full source extremum remains open.',citations:citationsFor(supportClosure(run,[candidate.id]))};
        }
        if(notes.length)return {openGoal:true,presentation:notes.at(-1).fact.detail,citations:citationsFor()};
    }catch{/* Malformed or uncoupled evidence cannot support presentation. */}
    return null;
}
