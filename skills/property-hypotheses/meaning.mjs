import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {readPropertyGoal} from '../property-goal/index.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';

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
export function unresolvedRelation(sop){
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
        return name?{role,slot,wire,name}:null;
    }).filter(Boolean);
    const gaps=namedRoles.map(role=>{
        const slot=one(event,role);
        const wire=graph.get(reference(slot));
        if(asked(slot))return {role,slot,kind:'participant'};
        if(!wire||mention(wire))return null;
        const head=lexical(one(wire,'concept'));
        const quantity=one(wire,'quantity');
        if(asked(quantity))return {role,slot,wire,kind:'count',...(head&&{head})};
        // A nominal query with a content word describes an unknown participant.
        if(wire.type==='semantic-goal.query'&&head&&wire.slots.every(entry=>
            ['concept','quantity','property','animacy','gender','inferred'].includes(entry.key)))
            return {role,slot,wire,kind:'participant',head};
        return null;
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
            if(wire===owner.wire&&slot.key==='name'||wire===gap.wire&&(slot.key==='concept'||slot.key==='quantity'&&asked(slot)))continue;
            pending.push({node:wire.id,role:slot.key,kind:slot.kind,value:slot.value});
        }
    }
    return {originalSemanticGoal:sop,relation,subject:owner.name,anchorRole:owner.role,answerRole:gap.role,
        asked:gap.kind,...(gap.head&&{answerClass:gap.head}),pending};
}

export function checkedDemand(value){
    const expected=unresolvedRelation(value?.originalSemanticGoal);
    return expected&&stableKey(expected)===stableKey(value)?expected:null;
}

export function projectRelationHypothesis(sop){
    const demand=unresolvedRelation(sop);
    if(!demand)return null;
    const writer=createValueWriter('relation_hypothesis');
    const intent='investigate.scoped-relation';
    const requestText=emitSemantic([{id:{$ref:'task'},type:'semantic-goal.task',agent:'assistant',concept:intent,
        topic:writer.write(demand)},...writer.wires]);
    return checkSemanticGoal(requestText).ok?{intent,requestText,status:'grounded',reference:true,
        evidence:{originalSemanticGoal:sop,relationHypothesis:demand}}:null;
}
