import {createHash} from 'node:crypto';
import {holdout,protocol} from './cases.mjs';
import {install,ref,worldFor} from './world.mjs';
import {serializeCircuit} from '../../lib/sop.mjs';

export const sha256=source=>createHash('sha256').update(source).digest('hex');
export function frozenCases(){
    return holdout().map(row=>({...row,catalogSha256:sha256(install(worldFor(row.seed,row.variant)).fixed)}));
}
export function freezeText(){
    return serializeCircuit([
        {id:ref('protocol'),type:'fragment-benchmark.protocol',version:protocol.version,
            fitSeeds:protocol.fitSeeds.join(','),fitVariants:protocol.fitVariants.join(','),
            maxProgramOperations:protocol.maxProgramOperations,maxOfflineCandidates:protocol.maxOfflineCandidates,
            maxSteps:protocol.limits.maxSteps,maxCost:protocol.limits.maxCost,
            maxExpansions:protocol.limits.planner.maxExpansions,maxSolutions:protocol.limits.planner.maxSolutions,
            maxDepth:protocol.limits.planner.maxDepth},
        ...frozenCases().map(({seed,variant,original,catalogSha256},index)=>({
            id:ref('case'+index),type:'fragment-benchmark.case',seed,variant,original,catalogSha256
        }))
    ]);
}
