import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {compileQueryRoles,lowerCompositionalQuery,readCompositionalQuery} from '../compositional-query/index.mjs';
import {compileObligationVocabulary,projectTypedObligation} from '../typed-obligations/projection.mjs';
import {expected,protocol} from './cases.mjs';
import {freezeText,frozenCases,sha256} from './freeze.mjs';
import {expansion,grammar,readLibrary,train,writeLibrary} from './learn.mjs';
import {execute} from './native.mjs';
import {install,worldFor} from './world.mjs';

const output=process.argv[2];
if(!output)throw Error('Supply a directory for the experiment report and traces');
const frozen=await readFile(new URL('./frozen.sop',import.meta.url),'utf8');
if(frozen!==freezeText())throw Error('The active SG cases or tools differ from the frozen protocol');
await mkdir(output,{recursive:true});
const archive=process.argv[3];
const fit=archive?null:await train();
const library=archive?await readFile(archive,'utf8'):writeLibrary(fit.templates);
await writeFile(join(output,'library.sop'),library,{flag:'wx'});
const roles=compileQueryRoles(await readFile(new URL('../compositional-query/roles.sop',import.meta.url),'utf8'));
const vocabulary=compileObligationVocabulary(await readFile(new URL('../typed-obligations/vocabulary.sop',import.meta.url),'utf8'));
const counts={baseline:{},learned:{}};
const cases=[];
const nativeByOriginal=new Map();
for(const row of frozenCases()){
    const world=worldFor(row.seed,row.variant),installed=install(world);
    const correct=expected(world,'compare'),entries=grammar(installed.fixed);
    const templates=readLibrary(library,entries);
    const currentIR=readCompositionalQuery(row.original,{roles});
    const authoredProjection={
        compositionalIR:!!currentIR,
        compositional:!!currentIR&&!!lowerCompositionalQuery(currentIR),
        typedObligations:!!projectTypedObligation(row.original,{vocabulary,...world}).requestText
    };
    nativeByOriginal.set(row.original,authoredProjection);
    const arms={};
    for(const [name,fragments] of [['baseline',[]],['learned',templates]]){
        const start=performance.now();
        const projection=expansion(row.original,world,fragments,entries);
        const compileMs=performance.now()-start;
        let response,error;
        try{response=projection.root?await execute(installed,projection,protocol.limits):null;}
        catch(exception){error=String(exception);}
        const verdict=error?'exception':response?.status==='solved'?
            (projection.pending.length||response.value!==correct?'false-verified':'verified'):
            projection.pending.length?'projection-open':response?.status??'not-submitted';
        counts[name][verdict]=(counts[name][verdict]??0)+1;
        arms[name]={verdict,compileMs,projection,error,response};
    }
    cases.push({...row,expected:correct,arms});
    if(cases.length%25===0)console.log(JSON.stringify({completed:cases.length,counts}));
}
const grouped=Object.groupBy(cases,row=>row.seed);
const allContrastVerified=name=>Object.values(grouped).filter(rows=>rows.every(row=>row.arms[name].verdict==='verified')).length;
const sources={scope:cases.length,distinctOriginal:nativeByOriginal.size,
    compositionalIRs:[...nativeByOriginal.values()].filter(row=>row.compositionalIR).length,
    compositionalNativeRequests:[...nativeByOriginal.values()].filter(row=>row.compositional).length,
    typedAdmissions:[...nativeByOriginal.values()].filter(row=>row.typedObligations).length};
const metrics={};
for(const name of Object.keys(counts)){
    const rows=cases.map(row=>row.arms[name]);
    const samples=rows.map(row=>row.response?.elapsedMs??0).sort((a,b)=>a-b);
    metrics[name]={nativeMedianMs:samples[Math.floor(samples.length/2)],expansions:rows.reduce((n,row)=>n+(row.response?.expansions??0),0),
        compileTotalMs:rows.reduce((n,row)=>n+row.compileMs,0),calls:rows.reduce((n,row)=>n+(row.response?.calls.length??0),0),
        verifiedAcrossAllContrasts:allContrastVerified(name)};
}
const sourceHashes=Object.fromEntries(await Promise.all([
    'cases.mjs','freeze.mjs','learn.mjs','native.mjs','run.mjs','schema.mjs','world.mjs',
    '../../lib/engine.mjs','../../lib/planner.mjs'
].map(async name=>[name,sha256(await readFile(new URL(name,import.meta.url)))])));
const report={protocol,sourceHashes,frozenSha256:sha256(frozen),librarySha256:sha256(library),fit:fit?.statistics,
    counts,metrics,sources};
await writeFile(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
await writeFile(join(output,'cases.json'),JSON.stringify(cases)+'\n',{flag:'wx'});
console.log(JSON.stringify(report,null,2));
