import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseSop,serializeCircuit,validateWires} from '../../lib/sop.mjs';
import {frozenCases,sha256} from './freeze.mjs';
import {grammar,readLibrary} from './learn.mjs';
import {fragmentSchemas} from './schema.mjs';
import {install,ref,worldFor} from './world.mjs';

const [directory,destination]=process.argv.slice(2);
if(!directory||!destination)throw Error('Supply the run directory and evidence SOP destination');
const read=name=>readFile(join(directory,name),'utf8');
const report=JSON.parse(await read('report.json'));
const rows=JSON.parse(await read('cases.json'));
const library=await read('library.sop');
if(!report.fit||report.librarySha256!==sha256(library))throw Error('Expected completed fit and held-out replay');
const frozen=frozenCases();
if(rows.length!==frozen.length)throw Error('Incomplete case evidence');
const entries=grammar(install(worldFor(11,0)).fixed);
const patterns=parseSop(library).wires.filter(row=>row.type==='fragment.pattern');
const templates=readLibrary(library,entries);
const artifacts=[
    ...report.fit.map((row,index)=>({id:ref('fit'+index),type:'fragment-benchmark.fit',...row})),
    ...templates.map((row,index)=>({id:ref('verification'+index),type:'fragment-benchmark.verification',
        patternId:patterns[index].id.$ref,fitFamily:row.output==='QOEntities'?'set':'count',
        checks:row.checks,programSha256:sha256(JSON.stringify(row.expression))
    })),
    ...rows.map(({seed,variant,original,catalogSha256,arms,expected},index)=>{
        const frozenCase=frozen[index];
        if(frozenCase.seed!==seed||frozenCase.variant!==variant||frozenCase.catalogSha256!==catalogSha256||
            frozenCase.original!==original)throw Error('Case evidence differs from freeze');
        function evidence(name){
            const {response,projection,compileMs,verdict}=arms[name];
            if(!response)throw Error('Missing native execution evidence for '+name+' case '+index);
            const goal=response.proof?.find(row=>row.kind==='want')?.pattern??null;
            const measurements={
                Pending:JSON.stringify(projection.pending),
                Status:response.status,
                Value:JSON.stringify(response.value??null),
                Goal:JSON.stringify(goal),
                RuntimeUs:Math.round(response.elapsedMs*1000),
                CompileUs:Math.round(compileMs*1000),
                Expansions:response.expansions,
                Calls:response.calls.length,
                FragmentApplications:JSON.stringify(projection.fired),
                PlanProofs:JSON.stringify(response.plans.flatMap(plan=>plan.proof?[plan.proof]:[]))
            };
            return {[name]:verdict,...Object.fromEntries(Object.entries(measurements).map(([field,value])=>[name+field,value]))};
        }
        return {id:ref('outcome'+index),type:'fragment-benchmark.outcome',caseId:'case'+index,expected,
            ...evidence('baseline'),...evidence('learned'),learnedAlternatives:arms.learned.projection.fired.length
        };
    })
];
const errors=validateWires(artifacts,fragmentSchemas);
if(errors.length)throw Error(errors[0]);
await writeFile(destination,serializeCircuit(artifacts));
