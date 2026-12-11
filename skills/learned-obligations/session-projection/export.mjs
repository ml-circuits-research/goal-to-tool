import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {loadCatalog} from '../../../lib/contracts.mjs';
import {serializeCircuit} from '../../../lib/sop.mjs';
import {scopedObservations,selectedProof} from '../compression/evidence.mjs';
import {sha256} from '../freeze.mjs';
import {fixtureSession,protocol} from './fixtures.mjs';
import {frozenCases,freezeText} from './freeze.mjs';

const [directory,destination]=process.argv.slice(2);
if(!directory||!destination)throw Error('Supply a completed session run and a new evidence SOP destination');
const report=JSON.parse(await readFile(join(directory,'report.json'),'utf8'));
const cases=JSON.parse(await readFile(join(directory,'cases.json'),'utf8'));
const frozen=frozenCases();
if(report.frozenSha256!==sha256(freezeText())||cases.length!==frozen.length)
    throw Error('Evidence is outside the frozen panel');
const json=value=>JSON.stringify(value??null);
const catalogs=new Map();
const rows=cases.flatMap((row,index)=>{
    const reference=frozen[index];
    if(Object.keys(reference).some(key=>reference[key]!==row[key]))throw Error('Case differs from frozen original');
    if(!catalogs.has(row.seed))catalogs.set(row.seed,loadCatalog(fixtureSession(row.seed,{arm:'baseline'}).catalogText));
    const catalog=catalogs.get(row.seed);
    return protocol.arms.map(name=>{
        const arm=row.arms[name],response=arm.response;
        const work=response?.assessments.flatMap(assessment=>assessment.search?.expansions===undefined?[]:[assessment.search.expansions])??[];
        const proof=response?.assessments.at(-1)?.objective?.trace??[];
        const want=proof.find(step=>step.kind==='want'&&step.state==='supported');
        const record=response?.history.find(item=>item.active&&want?.support?.includes(item.id));
        return {id:{$ref:'case'+index+'_'+name},type:'fragment-session.outcome',case_id:'case'+index,
            arm:name,turn:arm.turn,status:arm.status,verdict:arm.verdict,expected:row.expected,
            visible:arm.visible,effective:arm.effective,elapsed_us:Math.round(arm.elapsedMs*1000),
            calls:response?.calls.length??0,cost:response?.spentCost??0,
            expansions:work.reduce((sum,value)=>sum+value,0),max_invocation:Math.max(0,...work),
            projection:json(arm.projection),terminal:json(record?.fact),goal_proof:json(proof),
            chosen_proofs:json(response?.plans.map(selectedProof)??[]),
            observations:json(scopedObservations(response,catalog))};
    });
});
await writeFile(destination,serializeCircuit(rows),{flag:'wx'});
