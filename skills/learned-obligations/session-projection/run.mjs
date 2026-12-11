import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sha256} from '../freeze.mjs';
import {oracle} from '../root-projection/cases.mjs';
import {fixtureSession,protocol} from './fixtures.mjs';
import {frozenCases,freezeText} from './freeze.mjs';

const [directory]=process.argv.slice(2);
if(!directory)throw Error('Supply a new session experiment directory');
const read=path=>readFile(new URL(path,import.meta.url),'utf8');
const frozen=await read('./frozen.sop');
const digest='44ea59f672595d75b77bb8cc40c093d7d0dcad978ee1ef9191cc2f7aa69a6554';
if(sha256(frozen)!==digest||frozen!==freezeText())throw Error('Frozen session inputs differ');
await mkdir(directory,{recursive:true});
const results=[],counts=Object.fromEntries(protocol.arms.map(name=>[name,{}]));
let sessions;
for(const [index,row] of frozenCases().entries()){
    if(row.variant===protocol.contrasts[0])
        sessions=Object.fromEntries(protocol.arms.map(arm=>[arm,
            fixtureSession(row.seed,{arm,sessionId:'fixture_'+row.seed+'_'+arm})]));
    const order=protocol.arms.map((_,offset)=>protocol.arms[(offset+index)%protocol.arms.length]);
    const arms={};
    let expected;
    for(const name of order){
        const source=sessions[name],{world}=source.select(row.variant);
        if(sha256(source.catalogText)!==row.catalog_digest||sha256(JSON.stringify(world))!==row.world_digest)
            throw Error('Source or catalogue differs from freeze');
        expected=oracle(row.original,world);
        const start=performance.now();
        const response=await source.session.submit({requestText:row.original});
        const elapsedMs=performance.now()-start;
        const run=response.result,proof=run?.assessments.at(-1)?.objective?.trace??[];
        const support=new Set(proof.filter(step=>step.kind==='want'&&step.state==='supported').flatMap(step=>step.support));
        const claim=run?.history.find(record=>record.active&&support.has(record.id));
        const verdict=response.status==='solved'?(response.originalRequestText===row.original&&
            claim?.fact.value===expected&&response.cnlText===String(expected)&&
            response.projection?.pending.length===0?'verified':'false-verified'):
            response.projection?.pending.length?'projection-open':response.status;
        counts[name][verdict]=(counts[name][verdict]??0)+1;
        arms[name]={elapsedMs,verdict,status:response.status,visible:response.cnlText,turn:response.turn,
            original:response.originalRequestText,effective:response.effectiveRequestText,
            projection:response.projection,response:run};
        if(source.session.registered.catalog.intents.has('establish-root-projection'))throw Error('Overlay escaped the turn');
    }
    results.push({...row,expected,order,arms});
    if(results.length%25===0)console.log(JSON.stringify({completed:results.length,counts}));
}
const bySeed=Object.groupBy(results,row=>row.seed),metrics={};
for(const arm of protocol.arms){
    const rows=results.map(row=>row.arms[arm]);
    const samples=rows.map(row=>row.elapsedMs).sort((a,b)=>a-b);
    metrics[arm]={robust:Object.values(bySeed).filter(group=>group.every(row=>row.arms[arm].verdict==='verified')).length,
        steps:rows.reduce((sum,row)=>sum+(row.response?.steps??0),0),medianMs:samples[Math.floor(samples.length/2)]};
}
const report={protocol,frozenSha256:digest,counts,metrics};
await writeFile(join(directory,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
await writeFile(join(directory,'cases.json'),JSON.stringify(results)+'\n',{flag:'wx'});
console.log(JSON.stringify(report,null,2));
