import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expected} from '../cases.mjs';
import {sha256} from '../freeze.mjs';
import {expansion,grammar,readLibrary,train,writeLibrary} from '../learn.mjs';
import {execute} from '../native.mjs';
import {install,worldFor} from '../world.mjs';
import {archiveSha256,frozenCases,frozenSha256,freezeText,protocol,selectedSha256} from './freeze.mjs';
import {selectLibrary} from './selection.mjs';

const [directory,retrain]=process.argv.slice(2);
if(!directory||retrain&&retrain!=='--retrain')throw Error('Supply a new output directory and optional --retrain');
const read=path=>readFile(new URL(path,import.meta.url),'utf8');
const archive=await read('../library.sop'),frozen=await read('./frozen.sop'),selected=await read('./selected.sop');
if(sha256(archive)!==archiveSha256||sha256(frozen)!==frozenSha256||sha256(selected)!==selectedSha256||
    frozen!==freezeText())throw Error('The archive, selected library or experimental panel differs from the freeze');
const fitEntries=grammar(install(worldFor(protocol.fitSeeds[0],protocol.fitVariants[0])).fixed);
const selection=selectLibrary(archive,fitEntries);
if(selection.library!==selected)throw Error('The selector does not reproduce the frozen active library');
if(retrain&&writeLibrary((await train()).templates)!==archive)throw Error('Fit replay differs from the verified archive');
const libraries={baseline:[],full:readLibrary(archive,fitEntries),selected:readLibrary(selected,fitEntries)};
await mkdir(directory,{recursive:true});
const write=(name,value)=>writeFile(join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const rows=[],counts=Object.fromEntries(protocol.arms.map(name=>[name,{}]));
for(const [index,row] of frozenCases().entries()){
    const world=worldFor(row.seed,row.variant),installed=install(world),entries=grammar(installed.fixed);
    const wanted=expected(world,'compare');
    const order=protocol.arms.map((_,offset)=>protocol.arms[(index+offset)%protocol.arms.length]);
    const arms={};
    for(const name of order){
        const start=performance.now();
        const projection=expansion(row.original,world,libraries[name],entries);
        const compileMs=performance.now()-start;
        let response,error;
        try{response=projection.root?await execute(installed,projection,protocol.limits):null;}
        catch(exception){error=String(exception);}
        const verdict=error?'exception':response?.status==='solved'?
            (projection.pending.length||response.value!==wanted?'false-verified':'verified'):
            projection.pending.length?'projection-open':response?.status??'not-submitted';
        counts[name][verdict]=(counts[name][verdict]??0)+1;
        arms[name]={verdict,compileMs,projection,response,error};
    }
    rows.push({...row,expected:wanted,order,arms});
    if(rows.length%25===0)console.log(JSON.stringify({completed:rows.length,counts}));
}
const bySeed=Object.groupBy(rows,row=>row.seed);
const metrics=Object.fromEntries(protocol.arms.map(name=>{
    const arms=rows.map(row=>row.arms[name]);
    const samples=arms.map(arm=>arm.response?.elapsedMs??0).sort((a,b)=>a-b);
    return [name,{
        verifiedAcrossAllContrasts:Object.values(bySeed).filter(group=>
            group.every(row=>row.arms[name].verdict==='verified')).length,
        nativeMedianMs:samples[Math.floor(samples.length/2)],
        compileTotalMs:arms.reduce((sum,arm)=>sum+arm.compileMs,0),
        expansions:arms.reduce((sum,arm)=>sum+(arm.response?.expansions??0),0),
        calls:arms.reduce((sum,arm)=>sum+(arm.response?.calls.length??0),0),
        applications:arms.reduce((sum,arm)=>sum+arm.projection.fired.length,0)
    }];
}));
const sourceHashes=Object.fromEntries(await Promise.all([
    'run.mjs','freeze.mjs','selection.mjs','../native.mjs','../learn.mjs','../world.mjs','../cases.mjs',
    '../../../lib/engine.mjs','../../../lib/planner.mjs'
].map(async name=>[name,sha256(await read(name))])));
const report={protocol,sourceHashes,frozenSha256,archiveSha256,selectedSha256,coverage:selection.coverage,
    archiveCount:selection.archiveCount,selectedCount:selection.selectedCount,counts,metrics};
await write('report.json',report);
await writeFile(join(directory,'cases.json'),JSON.stringify(rows)+'\n',{flag:'wx'});
console.log(JSON.stringify(report,null,2));
