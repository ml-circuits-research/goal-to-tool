import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {loadCatalog} from '../../../lib/contracts.mjs';
import {serializeCircuit,validateWires} from '../../../lib/sop.mjs';
import {sha256} from '../freeze.mjs';
import {scopedObservations,selectedProof} from '../compression/evidence.mjs';
import {install,ref} from '../world.mjs';
import {fixture,frozenCases,freezeText,protocol} from './cases.mjs';

import {schemas} from './schema.mjs';

export async function exportEvidence(directory,destination){
    const report=JSON.parse(await readFile(join(directory,'report.json'),'utf8'));
    const cases=JSON.parse(await readFile(join(directory,'cases.json'),'utf8'));
    const frozen=frozenCases();
    if(report.pins.frozen!==sha256(freezeText())||cases.length!==frozen.length)throw Error('Unfrozen evaluation evidence');
    const json=value=>JSON.stringify(value??null);
    const wires=cases.flatMap((row,index)=>{
        const expected=frozen[index];
        if(Object.keys(expected).some(key=>expected[key]!==row[key]))throw Error('Evidence case differs from freeze');
        const catalog=loadCatalog(install(fixture(row.seed,row.variant).world).fixed);
        return protocol.arms.map(arm=>{
            const {projection,response,compileMs,verdict,error}=row.arms[arm];
            return {id:ref('case'+index+'_'+arm),type:'fragment-root.outcome',case_id:'case'+index,arm,
                arm_position:row.order.indexOf(arm),verdict,native_status:response?.status??error??'not-submitted',
                expected:row.expected,value:json(response?.value),compile_us:Math.round(compileMs*1000),
                runtime_us:Math.round((response?.elapsedMs??0)*1000),calls:response?.calls.length??0,
                cost:response?.cost??0,expansions:response?.expansions??0,max_invocation:response?.maxInvocation??0,
                pending:json(projection.pending),applications:json(projection.applications??projection.fired??[]),
                consumed_roles:projection.consumed?.length??0,terminal:json(response?.finalFact),goal_proof:json(response?.finalProof),
                chosen_proofs:json(response?.plans.map(selectedProof)??[]),observations:json(scopedObservations(response,catalog))};
        });
    });
    const issues=validateWires(wires,schemas);
    if(issues.length)throw Error(issues[0]);
    await writeFile(destination,serializeCircuit(wires),{flag:'wx'});
}
