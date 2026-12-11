import {checkSemanticGoal} from '../../../lib/semantic-goal.mjs';
import {serializeCircuit} from '../../../lib/sop.mjs';
import {emitSemantic} from '../../../lib/values.mjs';
import {sha256} from '../freeze.mjs';
import {protocol as prior} from '../cases.mjs';
import {install,ref,worldFor} from '../world.mjs';

export const protocol={version:5,seeds:Array.from({length:40},(_,i)=>2001+i),contrasts:[0,1,2,3,4],
    arms:['legacy','atomic','learned'],limits:prior.limits};
export function fixture(seed,variant){
    const world=worldFor(seed,variant);
    const [a,b]=world.anchors,[r,s]=world.relations,[x,y]=world.metrics;
    const category=seed%2,thresholds=[4+seed%8,3+(seed*3)%9];
    const witnesses=seed%3+1;
    const rows=world.rows.map((row,index)=>{
        const wrongClass=index===7||index===8;
        const aboveX=index<witnesses||index===5||wrongClass||index===9||variant===1&&index===6;
        const aboveY=index<witnesses||index===6||wrongClass||index===9||variant===2&&index===5;
        const removed=variant===3&&index<witnesses;
        return {...row,classKey:world.classes[wrongClass?1-category:category],
            links:removed||index===9?[[a,r]]:[[a,r],[b,s]],
            metrics:{[x]:thresholds[0]+(aboveX?0:-1),[y]:thresholds[1]+(aboveY?1:-1)}};
    });
    if(variant===4)rows[0].classKey=world.classes[1-category];
    const group=(id,index)=>({id:ref(id),type:'semantic-goal.query',concept:'members',
        minimum:thresholds[index],agent:world.anchors[index],theme:world.classes[category],
        instrument:world.metrics[index],topic:world.relations[index]});
    const original=emitSemantic([
        {id:ref('root'),type:'semantic-goal.query',concept:'count',quantity:'asked',theme:ref('join')},
        {id:ref('join'),type:'semantic-goal.query',concept:'intersection',theme:ref('group_a'),standard:ref('group_b')},
        group('group_a',0),group('group_b',1)
    ]).replace('quantity="asked"','quantity=asked');
    if(!checkSemanticGoal(original).ok)throw Error('Invalid frozen semantic goal');
    return {world:{...world,rows},original};
}

/** Independent finite-model semantics consume the actual checked selectors. */
export function oracle(original,world){
    const checked=checkSemanticGoal(original);
    if(!checked.ok)throw Error('Cannot evaluate invalid semantic goal');
    const nodes=new Map(checked.wires.map(wire=>[wire.id,wire]));
    function evaluate(id){
        const wire=nodes.get(id);
        const slots=Object.fromEntries(wire.slots.map(slot=>[slot.key,slot.value]));
        switch(slots.concept){
        case 'members':
            return world.rows.flatMap(row=>row.links.some(([anchor,relation])=>anchor===slots.agent&&relation===slots.topic)&&
                (slots.theme===undefined||row.classKey===slots.theme)&&
                (slots.minimum===undefined||row.metrics[slots.instrument]>=slots.minimum)?[row.id]:[]);
        case 'intersection': {
            const a=evaluate(slots.theme.$ref),b=evaluate(slots.standard.$ref);
            return a.filter(id=>b.indexOf(id)>=0);
        }
        case 'count': return new Set(evaluate(slots.theme.$ref)).size;
        case 'compare': {
            const left=evaluate(slots.theme.$ref),right=evaluate(slots.standard.$ref);
            return left<right?'right':left>right?'left':'equal';
        }
        default: throw Error('Outside independent fixture evaluator');
        }
    }
    return evaluate(checked.root);
}

export function frozenCases(){
    return protocol.seeds.flatMap(seed=>protocol.contrasts.map(variant=>{
        const {world,original}=fixture(seed,variant);
        return {seed,variant,original,catalog_digest:sha256(install(world).fixed),
            world_digest:sha256(JSON.stringify(world))};
    }));
}
export function freezeText(){
    return serializeCircuit(frozenCases().map((row,index)=>({id:ref('case'+index),type:'fragment-root.case',...row})));
}
