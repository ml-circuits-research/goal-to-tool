/** Whole-agent CPU benchmark; real SQLite import, not a lookup microbenchmark. */
import {readFile,writeFile,mkdir,mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir,cpus} from 'node:os';import {join} from 'node:path';
import {loadCatalog} from '../lib/contracts.mjs';import {runAgent} from '../lib/engine.mjs';import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';import {makeObservation} from '../lib/observations.mjs';import {serializeCircuit} from '../lib/sop.mjs';
const count=Number(process.argv[2]??1000000);if(!Number.isSafeInteger(count)||count<1)throw Error('Positive fact count required');
const folder=await mkdtemp(join(tmpdir(),'sop-review-benchmark-')),path=join(folder,'kb.sqlite'),rows=[];
const catalogText=await readFile(new URL('../examples/knowledge/catalog.sop',import.meta.url),'utf8'),catalog=loadCatalog(catalogText),requestText=`@task semantic-goal.task concept="answer" agent=assistant theme=$q given=$store\n@q semantic-goal.query concept="item" property="target" theme=asked\n@store semantic-goal.preference concept="knowledge" property="store" theme="external"\n`;
const time=()=>performance.now(),rounded=x=>Math.round(x*1000)/1000;let store;
function record(type,fields){rows.push({id:{$ref:'row_'+(rows.length+1)},type,...fields});console.log(type,fields);}
try{
 record('benchmark.environment',{node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0].model,count});
 store=await openSqliteFactStore({path,catalog,source:'benchmark'});const started=time();
 for(let at=0;at<count;at+=10000){await store.importFacts(Array.from({length:Math.min(10000,count-at)},(_,i)=>({concept:'item',theme:'item-'+(at+i),property:at+i===count-1?'target':'bulk'})),{observedAt:1});if((at+10000)%100000===0)console.log('imported',Math.min(at+10000,count));}
 const imported=rounded(time()-started);await store.close();store=null;const bytes=(await stat(path)).size;
 record('benchmark.import',{facts:count,milliseconds:imported,bytes,rss:process.memoryUsage().rss});
 store=await openSqliteFactStore({path,catalog,source:'benchmark'});
 const lookup={concept:'item',property:'target'},explain=(await store.explain(lookup)).join('; ');record('benchmark.query-plan',{text:explain});
 const latencies=[];
 for(let i=0;i<12;i++){const start=time(),run=await runAgent({catalogText,requestText,executionId:'scale_'+i,knowledgeStore:store,invoke:async({tool,args,operation})=>makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'answer',theme:args.value,property:args.value}]})});const elapsed=rounded(time()-start);if(run.status!=='solved'||run.steps!==1||run.retrievals.reduce((n,x)=>n+x.records,0)!==1||!run.facts.some(f=>f.concept==='answer'&&f.theme==='item-'+(count-1)))throw Error('Benchmark failed: '+run.status+' '+run.detail);record('benchmark.agent',{run:i,milliseconds:elapsed,steps:run.steps,retrieved:1,active:run.metrics.state.active,candidateRows:run.metrics.state.candidateScans,activeRows:run.metrics.state.activeRows});if(i>=2)latencies.push(elapsed);}
 latencies.sort((a,b)=>a-b);record('benchmark.summary',{warmup:2,samples:latencies.length,median:rounded((latencies[4]+latencies[5])/2),p95:latencies[Math.ceil(latencies.length*.95)-1],min:latencies[0],max:latencies.at(-1)});
}finally{await store?.close();await rm(folder,{recursive:true,force:true});}
await mkdir(new URL('../runs/review-v4/',import.meta.url),{recursive:true});await writeFile(new URL('../runs/review-v4/scale-'+count+'.sop',import.meta.url),serializeCircuit(rows));
