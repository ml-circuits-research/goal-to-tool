import {serializeCircuit} from '../../../lib/sop.mjs';
import {sha256} from '../freeze.mjs';
import {fixture,oracle} from '../root-projection/cases.mjs';
import {ref} from '../world.mjs';
import {atomicText,fixtureSession,learnedText,protocol} from './fixtures.mjs';

export function frozenCases(){
    return protocol.seeds.flatMap(seed=>{
        const {catalogText}=fixtureSession(seed,{arm:'baseline'});
        return protocol.contrasts.map(variant=>{
            const {world,original}=fixture(seed,variant);
            return {seed,variant,original,catalog_digest:sha256(catalogText),world_digest:sha256(JSON.stringify(world))};
        });
    });
}
export function freezeText(){
    const cases=frozenCases(),groups=Object.groupBy(cases,row=>row.seed);
    if(Object.values(groups).some(rows=>new Set(rows.map(row=>oracle(row.original,fixture(row.seed,row.variant).world))).size<2))
        throw Error('Constant-answer contrast family');
    return serializeCircuit([
        {id:ref('protocol'),type:'fragment-session.freeze',version:protocol.version,
            atomic_digest:sha256(atomicText),learned_digest:sha256(learnedText)},
        ...cases.map((row,index)=>({id:ref('case'+index),type:'fragment-root.case',...row}))
    ]);
}
