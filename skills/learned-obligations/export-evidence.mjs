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
        const {baseline,learned}=arms;
        const goal=arm=>arm.response?.proof?.find(row=>row.kind==='want')?.pattern??null;
        return {id:ref('outcome'+index),type:'fragment-benchmark.outcome',caseId:'case'+index,expected,
            baseline:baseline.verdict,learned:learned.verdict,
            baselinePending:JSON.stringify(baseline.projection.pending),learnedPending:JSON.stringify(learned.projection.pending),
            learnedExpansions:learned.response.expansions,learnedAlternatives:learned.projection.fired.length,
            learnedGoal:JSON.stringify(goal(learned)),baselineGoal:JSON.stringify(goal(baseline)),
            learnedCalls:learned.response.calls.length
        };
    })
];
const errors=validateWires(artifacts,fragmentSchemas);
if(errors.length)throw Error(errors[0]);
await writeFile(destination,serializeCircuit(artifacts));
