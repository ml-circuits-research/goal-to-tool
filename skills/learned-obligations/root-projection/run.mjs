import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sha256} from '../freeze.mjs';
import {expansion,grammar,readLibrary} from '../learn.mjs';
import {install} from '../world.mjs';
import {fixture,frozenCases,freezeText,oracle,protocol} from './cases.mjs';
import {createFragmentProjector} from './projector.mjs';
import {runProjected} from './run-native.mjs';

const [directory]=process.argv.slice(2);
if(!directory)throw Error('Supply a new run directory');
const read=path=>readFile(new URL(path,import.meta.url),'utf8');
const [frozen,atomicText,learnedText]=await Promise.all([read('./frozen.sop'),read('./atomic.sop'),read('../compression/selected.sop')]);
const pins={
    frozen:'e74c8a8b98af882c1bb71c0b2747180709456a254bfe3456b243d015cecd31cb',
    atomic:'4653bfa37a985fbf7d72168a7ae48a1472d3f1473c560971218b1ac5816a72f5',
    learned:'7765f17e8c7ec90e03a1c50118495cf04011aad9fba431d1d4c9f286d09b1c8b'
};
if(frozen!==freezeText()||![[frozen,'frozen'],[atomicText,'atomic'],[learnedText,'learned']]
    .every(([bytes,name])=>sha256(bytes)===pins[name]))throw Error('Current inputs differ from the frozen panel');
const cases=frozenCases();
const bySeed=Object.groupBy(cases,row=>row.seed);
if(Object.values(bySeed).some(rows=>new Set(rows.map(row=>oracle(row.original,fixture(row.seed,row.variant).world))).size<2))
    throw Error('Ineligible constant-answer contrast family');
await mkdir(directory,{recursive:true});
const rows=[],counts=Object.fromEntries(protocol.arms.map(name=>[name,{}]));
for(const [index,row] of cases.entries()){
    const {world}=fixture(row.seed,row.variant),installed=install(world),entries=grammar(installed.fixed);
    const expected=oracle(row.original,world);
    const scope={source:world.source,revision:world.revision};
    const arms={};
    const order=protocol.arms.map((_,i)=>protocol.arms[(i+index)%protocol.arms.length]);
    for(const name of order){
        const start=performance.now();
        const projection=name==='legacy'?expansion(row.original,scope,readLibrary(learnedText,entries),entries):
            createFragmentProjector({atomicText,learnedText:name==='learned'?learnedText:'',catalog:installed.fixed}).project(row.original,scope);
        const compileMs=performance.now()-start;
        let response,error;
        try{response=await runProjected(installed,projection,protocol.limits);}
        catch(exception){error=String(exception);}
        const verdict=error?'exception':response?.status==='solved'?
            (projection.pending.length||response.value!==expected?'false-verified':'verified'):
            projection.pending?.length?'projection-open':response?.status??'not-submitted';
        counts[name][verdict]=(counts[name][verdict]??0)+1;
        arms[name]={projection,compileMs,response,error,verdict};
    }
    rows.push({...row,expected,order,arms});
    if(rows.length%25===0)console.log(JSON.stringify({completed:rows.length,counts}));
}
const groups=Object.groupBy(rows,row=>row.seed);
const metrics=Object.fromEntries(protocol.arms.map(name=>{
    const arms=rows.map(row=>row.arms[name]),runs=arms.flatMap(arm=>arm.response?[arm.response]:[]);
    const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]??null;
    return [name,{robust:Object.values(groups).filter(group=>group.every(row=>row.arms[name].verdict==='verified')).length,
        calls:runs.reduce((sum,run)=>sum+run.calls.length,0),expansions:runs.reduce((sum,run)=>sum+run.expansions,0),
        maxInvocation:Math.max(0,...runs.map(run=>run.maxInvocation)),
        nativeMedianMs:median(runs.map(run=>run.elapsedMs)),compileMedianMs:median(arms.map(arm=>arm.compileMs))}];
}));
const sourceHashes=Object.fromEntries(await Promise.all([
    './run.mjs','./cases.mjs','./projector.mjs','./run-native.mjs','../fragment-reader.mjs','../learn.mjs','../world.mjs','../native.mjs',
    '../../../lib/engine.mjs','../../../lib/planner.mjs'
].map(async path=>[path,sha256(await read(path))])));
const report={protocol,pins,sourceHashes,counts,metrics};
await writeFile(join(directory,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
await writeFile(join(directory,'cases.json'),JSON.stringify(rows)+'\n',{flag:'wx'});
console.log(JSON.stringify(report,null,2));
