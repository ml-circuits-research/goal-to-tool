import {serializeCircuit} from '../../../lib/sop.mjs';
import {lesson,protocol as original} from '../cases.mjs';
import {sha256} from '../freeze.mjs';
import {install,ref,worldFor} from '../world.mjs';
import {selectionRule} from './selection.mjs';

export const archiveSha256='8a472944627b260b765b293329bc1a1ed51fb9e33071db94adfb874dde8ce664';
export const frozenSha256='00217d882089b25835ab03a4768910a7356cee14797dcd221711c6b23a09da79';
export const selectedSha256='7765f17e8c7ec90e03a1c50118495cf04011aad9fba431d1d4c9f286d09b1c8b';
export const protocol=Object.freeze({...original,version:4,selectionRule,archiveSha256,
    heldoutSeeds:Array.from({length:40},(_,i)=>1001+i),
    arms:['baseline','full','selected'],target:{additionalRobustRequests:10,falseVerified:0}});
export function frozenCases(){
    return protocol.heldoutSeeds.flatMap(seed=>protocol.heldoutVariants.map(variant=>{
        const world=worldFor(seed,variant);
        return {seed,variant,original:lesson(world,'compare'),catalogSha256:sha256(install(world).fixed)};
    }));
}
export function freezeText(){
    const {limits,fitSeeds,fitVariants,maxProgramOperations,maxOfflineCandidates}=protocol;
    return serializeCircuit([
        {id:ref('protocol'),type:'fragment-benchmark.protocol',version:protocol.version,fitSeeds:fitSeeds.join(','),
            fitVariants:fitVariants.join(','),maxProgramOperations,maxOfflineCandidates,maxSteps:limits.maxSteps,
            maxCost:limits.maxCost,maxExpansions:limits.planner.maxExpansions,maxSolutions:limits.planner.maxSolutions,
            maxDepth:limits.planner.maxDepth},
        ...frozenCases().map((row,index)=>({id:ref('case'+index),type:'fragment-benchmark.case',...row}))
    ]);
}
