import {checkSemanticGoal,queriedTarget} from '../../lib/semantic-goal.mjs';
import {readPropertyGoal} from '../property-goal/index.mjs';
import {normalizeKey} from '../factual/keys.mjs';
import {unresolvedLegacyTarget} from './legacy-target.mjs';

const namedRoles=['agent','theme','recipient','beneficiary','location','source','destination','instrument'];
const one=(wire,role)=>{
    const found=wire.slots.filter(slot=>slot.key===role);
    return found.length===1?found[0]:undefined;
};
const lexical=slot=>slot?.kind==='string'&&slot.value.trim()&&slot.value.length<=240?slot.value:null;
const reference=slot=>slot?.kind==='ref'?slot.value.$ref:null;
const asked=slot=>slot?.kind==='atom'&&slot.value==='asked';
const mention=wire=>{
    const names=wire?.slots.filter(slot=>slot.key==='name')??[];
    return names.length&&names.every(lexical)&&names.map(slot=>slot.value).join(' ').length<=240?
        names.map(slot=>slot.value).join(' '):null;
};

/** Keep a validated original proposition as evidence for every read hypothesis. */
export function unresolvedRelation(sop,{legacyUnresolvedTargets=true}={}){
    if(typeof sop!=='string'||!sop||sop.length>4096)return null;
    const checked=checkSemanticGoal(sop);
    if(!checked.ok)return null;
    const graph=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const root=graph.get(checked.root);
    if(root?.type!=='semantic-goal.query')return null;
    const possessor=one(root,'possessor');
    const propertyOwner=graph.get(reference(possessor));
    if(mention(propertyOwner)){
        const property=readPropertyGoal(sop);
        if(property?.operation==='property'&&property.requestedRole==='value'&&property.rawEntity===mention(propertyOwner)&&
            !property.obligations.some(row=>['polarity','condition'].includes(row.role))){
            return {originalSemanticGoal:sop,relation:property.rawField,subject:property.rawEntity,
                anchorRole:'possessor',answerRole:'value',asked:'property',
                pending:[...property.obligations,...property.evidence.modifiers.map(value=>({
                    node:root.id,role:'property modifier',kind:'string',value}))],witness:property.evidence.pattern};
        }
    }
    const relativeSlot=one(root,'property');
    const linked=graph.get(reference(relativeSlot));
    const relative=['semantic-goal.query','semantic-goal.info'].includes(linked?.type)&&lexical(one(root,'concept'))&&!mention(root);
    const event=relative?linked:root;
    const relation=lexical(one(event,'concept'));
    if(!relation||[root,event].some(wire=>wire.slots.some(slot=>['polarity','mood','condition','given','depends','either'].includes(slot.key))))return null;
    // A witnessed proper name anchors a scoped lookup. Other named participants
    // or unresolved role bindings are retained and must not become fact claims.
    const anchors=namedRoles.map(role=>{
        const slot=one(event,role);
        const wire=graph.get(reference(slot));
        const name=mention(wire);
        return name&&!queriedTarget(slot,graph)?{role,slot,wire,name}:null;
    }).filter(Boolean);
    const gaps=[...namedRoles,'time'].map(role=>{
        const slot=one(event,role);
        const wire=graph.get(reference(slot));
        const target=queriedTarget(slot,graph);
        if(target?.kind==='noun'&&!asked(one(wire,'quantity')))return {role,slot,wire,kind:'participant',head:target.noun,target};
        if(role==='time')return null;
        if(target?.kind==='bare')return {role,slot,kind:'participant'};
        if(!wire||mention(wire))return null;
        const head=lexical(one(wire,'concept'));
        const quantity=one(wire,'quantity');
        if(asked(quantity))return {role,slot,wire,kind:'count',...(head&&{head})};
        return legacyUnresolvedTargets?unresolvedLegacyTarget(wire,slot,head):null;
    }).filter(Boolean);
    if(anchors.length!==1||gaps.length!==(relative?0:1)||anchors[0].role===gaps[0]?.role)return null;
    const [owner]=anchors;
    const gap=relative?{role:'relative-gap',kind:asked(one(root,'quantity'))?'count':'participant',
        head:lexical(one(root,'concept'))}:gaps[0];
    const used=new Set([one(event,'concept'),owner.slot,gap.slot]);
    const retained=(wire,consumed)=>wire.slots.filter(slot=>!consumed.has(slot)).map(slot=>
        ({node:wire.id,role:slot.key,kind:slot.kind,value:slot.value}));
    const pending=retained(event,used);
    if(relative)pending.push(...retained(root,new Set([one(root,'concept'),relativeSlot,
        ...(gap.kind==='count'?[one(root,'quantity')]:[])])));
    for(const wire of [owner.wire,gap.wire].filter(Boolean)){
        for(const slot of wire.slots){
            if(wire===owner.wire&&slot.key==='name'||wire===gap.wire&&(slot.key==='concept'||slot.key==='quantity'&&asked(slot)||gap.target&&slot.key==='identity'))continue;
            pending.push({node:wire.id,role:slot.key,kind:slot.kind,value:slot.value});
        }
    }
    if(gap.kind==='unresolved-target')pending.push({node:gap.wire.id,role:'unresolved identity',kind:'ref',value:gap.slot.value});
    return {originalSemanticGoal:sop,relation,subject:owner.name,anchorRole:owner.role,answerRole:gap.role,
        ...(gap.kind==='unresolved-target'?{targetStatus:'unresolved'}:{asked:gap.kind}),
        ...(gap.target&&{requestedTarget:gap.target}),...(gap.head&&{answerClass:gap.head}),pending};
}

export function demandForProperty({input,entity,field}){
    const demand=unresolvedRelation(input?.sop);
    if(!demand||normalizeKey(demand.subject)!==entity||normalizeKey(demand.relation)!==field)return null;
    return demand;
}
