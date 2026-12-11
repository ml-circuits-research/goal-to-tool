import {enumerateRetrievalFrontiers} from '../knowledge/retrieval-frontiers.mjs';
import {planNext} from './planner.mjs';
import {isGround,isVar,matchRecord,subst,variantKey,stableKey} from './terms.mjs';
import {typesCompatible} from './types.mjs';

const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields)
    .map(([name,type])=>[name,{type:type.replace(/\?$/u,''),required:!type.endsWith('?')}]))});
export const investigationSchemas={
    'investigation.spec':shape({obligation:'ref',discovery:'ref',role:'string',mode:'string?'})
};

export function compileInvestigations(wires,{catalog,pattern}){
    return wires.filter(wire=>wire.type==='investigation.spec').map(wire=>{
        const obligation=pattern(wire.obligation), discovery=pattern(wire.discovery);
        const wanted=catalog.facts.get(obligation.concept);
        const candidate=catalog.facts.get(discovery.concept);
        const anchors=Object.entries(obligation).filter(([,value])=>isVar(value));
        const shared=Object.entries(discovery).filter(([,value])=>isVar(value));
        const retained=Object.entries(obligation).filter(([role])=>!['concept','polarity'].includes(role)).every(([role,value])=>
            isVar(value)?shared.some(([,anchor])=>anchor.$var===value.$var):stableKey(value)===stableKey(discovery[role]));
        if(wire.mode!==undefined&&!['evidence-if-unimplemented','tolerant-evidence'].includes(wire.mode)||!retained||!wanted?.slots[wire.role]||Object.hasOwn(obligation,wire.role)||
            !candidate||candidate.mode==='derived'||obligation.concept===discovery.concept||
            obligation.polarity!=='positive'||discovery.polarity!=='positive'||
            !shared.length||shared.some(([role,value])=>!candidate.slots[role]||
                !anchors.some(([slot,anchor])=>anchor.$var===value.$var&&
                    wanted.slots[slot]&&typesCompatible([wanted.slots[slot].datatype,candidate.slots[role].datatype],catalog.types))))
            throw Error('Investigation requires an unresolved role and a distinct observation scoped by typed obligation fields');
        return {id:wire.id.$ref,role:wire.role,obligation,discovery,mode:wire.mode};
    });
}
const supportedRejections=new Set(['missing_premise','unbound_parameter','exhausted_action']);

export function planInvestigation({catalog,state,goal,blocked,disabled,excluded,limits,frontierLimits,
    remainingCost=Infinity,planIntuition,allowUnimplementedEvidence=false,shouldStop}){
    if(!catalog.investigations?.length||blocked?.status!=='blocked'||!blocked.complete||remainingCost<=0)return null;
    const hasProvider=catalog.tools.some(tool=>tool.provides.some(pattern=>matchRecord(goal,pattern,new Map())))||
        catalog.rules.some(rule=>matchRecord(goal,rule.head,new Map()));
    const rules=catalog.investigations.filter(rule=>rule.mode==='tolerant-evidence'?
        allowUnimplementedEvidence:hasProvider||allowUnimplementedEvidence&&rule.mode==='evidence-if-unimplemented');
    if(!rules.length)return null;
    const rejected=new Set(blocked.failure?.events.filter(row=>supportedRejections.has(row.kind)&&row.pattern)
        .map(row=>variantKey(row.pattern)));
    if(!rejected.size)return null;
    const frontier=enumerateRetrievalFrontiers({catalog,state,goal,...frontierLimits});
    const readCatalog={...catalog,tools:catalog.tools.filter(tool=>tool.kind!=='write')};
    const candidates=[];
    const seen=new Set();
    let remainingExpansions=limits.maxExpansions;
    for(const branch of frontier.patterns){
        if(shouldStop()||remainingExpansions<=0)break;
        if(!rejected.has(variantKey(branch.wanted)))continue;
        for(const rule of rules){
            if(shouldStop()||remainingExpansions<=0)break;
            const value=branch.wanted[rule.role];
            const env=new Map();
            if(value!==undefined&&isGround(value)||!matchRecord(rule.obligation,branch.wanted,env)||
                Object.entries(branch.wanted).some(([role,item])=>isGround(item)&&!Object.hasOwn(rule.obligation,role)))continue;
            const demand=subst(rule.discovery,env);
            const key=stableKey(demand);
            if(!isGround(demand)||seen.has(key))continue;
            seen.add(key);
            if(state.candidates(demand).some(record=>matchRecord(demand,record.fact,new Map())))continue;
            const plan=planNext({catalog:readCatalog,state,goal:demand,disabled,excluded,purpose:'query',
                limits:{...limits,maxExpansions:remainingExpansions},planIntuition,shouldStop});
            remainingExpansions-=plan.expansions;
            if(plan.status==='planned'&&plan.cost<=remainingCost)candidates.push({plan,discovery:{
                declaration:rule.id,role:rule.role,obligation:branch.wanted,demand,cost:plan.cost,proof:plan.proof,
                ...(rule.mode==='tolerant-evidence'?{mode:rule.mode}:!hasProvider&&{mode:'evidence-if-unimplemented'})}});
        }
    }
    candidates.sort((a,b)=>a.plan.cost-b.plan.cost||stableKey(a.discovery.demand).localeCompare(stableKey(b.discovery.demand)));
    return candidates[0]??null;
}
