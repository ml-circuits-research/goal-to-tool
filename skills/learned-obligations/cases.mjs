import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {ref,worldFor} from './world.mjs';

export const protocol=Object.freeze({version:3,
    fitSeeds:[11,12,13,14,15,16,17,18],fitVariants:[0,1,2,3,4],
    heldoutSeeds:Array.from({length:40},(_,i)=>101+i),heldoutVariants:[0,1,2,3,4],
    maxProgramOperations:5,maxOfflineCandidates:256,
    limits:{maxSteps:20,maxCost:20,planner:{maxExpansions:2048,maxSolutions:64,maxDepth:32}}
});
export function lesson(world,kind){
    const rows=[];
    function push(id,type,fields){
        rows.push({id:ref(id),type:'semantic-goal.'+type,...fields});
        return ref(id);
    }
    function group(id,index,constrained){
        const {anchors,relations,classes,metrics,seed}=world;
        return push(id,'query',{concept:'members',agent:anchors[index],topic:relations[index],
            ...(constrained&&{theme:classes[(seed+index)%2],instrument:metrics[index],
                minimum:4+(seed+3*index)%8})});
    }
    const count=(id,theme)=>push(id,'query',{concept:'count',theme,quantity:'asked'});
    if(kind==='set') group('first',0,true);
    else if(kind==='count'){
        count('root',ref('first'));
        group('first',0,false);
    }else{
        push('root','query',{concept:'compare',theme:ref('lhs'),standard:ref('rhs'),identity:'asked'});
        count('lhs',ref('first'));
        count('rhs',ref('second'));
        group('first',0,true);
        group('second',1,true);
    }
    // quantity and identity are enum atoms, not quoted selectors.
    const sop=emitSemantic(rows).replaceAll('quantity="asked"','quantity=asked').replaceAll('identity="asked"','identity=asked');
    const checked=checkSemanticGoal(sop);
    if(!checked.ok)throw Error(JSON.stringify(checked.findings));
    return sop;
}

// Independent row loop, with no use of toolkit operators or selected proofs.
export function expected(world,kind){
    const selections=[[],[]];
    for(let i=0;i<2;i++){
        for(const row of world.rows){
            let linked=false;
            for(const pair of row.links)if(pair[0]===world.anchors[i]&&pair[1]===world.relations[i])linked=true;
            if(!linked)continue;
            if(kind!=='count'&&(row.classKey!==world.classes[(world.seed+i)%2]||
                row.metrics[world.metrics[i]]<4+(world.seed+3*i)%8))continue;
            selections[i].push(row.id);
        }
    }
    if(kind==='set')return selections[0].sort();
    if(kind==='count')return selections[0].length;
    const delta=selections[0].length-selections[1].length;
    return delta===0?'equal':delta<0?'right':'left';
}
export function holdout(){
    return protocol.heldoutSeeds.flatMap(seed=>protocol.heldoutVariants.map(variant=>
        ({seed,variant,original:lesson(worldFor(seed,variant),'compare')})));
}
