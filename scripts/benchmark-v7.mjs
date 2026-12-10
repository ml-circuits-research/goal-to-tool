/** Reproducible CPU path: indexed external facts -> learned ranking -> real symbolic tool calls. */
import {readFile,writeFile,mkdir,mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir,cpus} from 'node:os';import {join,resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import {loadCatalog,prepareCatalog,instantiatePreparedCatalog,schemasText} from '../lib/contracts.mjs';
import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';
import {createStoreRelevanceRetriever} from '../knowledge/relevance-store.mjs';
import {defaultTools,registerToolDefinitions,cognitiveRequest,cognitiveResult} from '../tools/default/index.mjs';
import {premiseFact,hornPremiseSchemaText,hornCandidateFromFact,hornInputFromCandidates,hornProofSupportIds} from '../knowledge/relevance-horn.mjs';
import {loadModel,datasetFromSop,verifySupport} from '../lib/intuition/index.mjs';
import {runAgent} from '../lib/engine.mjs';import {serializeCircuit,validateWires} from '../lib/sop.mjs';import {unboxData} from '../lib/terms.mjs';
const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([name,type])=>[name,{type,required:true}]))});
export const v7BenchmarkSchemas={
 'v7bench.environment':shape({node:'string',cpu:'string',platform:'string',facts:'number',catalogTools:'number',problem:'string',problemCandidates:'number',model:'string'}),
 'v7bench.import':shape({facts:'number',milliseconds:'number',databaseBytes:'number',peakRssBytes:'number',batchSize:'number'}),
 'v7bench.query-plan':shape({text:'string'}),
 'v7bench.sample':shape({order:'number',milliseconds:'number',retrievalMs:'number',agentMs:'number',pages:'number',examined:'number',retained:'number',selected:'number',calls:'number',verified:'boolean'}),
 'v7bench.latency':shape({name:'string',samples:'number',warmup:'number',medianMs:'number',p95Ms:'number',minimumMs:'number',maximumMs:'number'}),
};
const root=new URL('../',import.meta.url),round=x=>Math.round(x*1000)/1000;
const extraCatalog=`
@background fact.spec concept="background" mode="state"
@background_id fact.slot fact=$background role="identity" datatype="string" required=true
@background_bucket fact.slot fact=$background role="bucket" datatype="string" required=true
@background_key fact.key fact=$background role="identity" order=1
`;
export async function benchmarkV7({count=1000000,samples=8,warmup=2}={}){
 if(!Number.isSafeInteger(count)||count<100||count>1000000)throw Error('Count must be in 100..1000000');
 const compiled=Object.fromEntries(await Promise.all([['catalogText','tools'],['bindingText','bindings'],['interpretationText','interpretation'],['knowledgeText','knowledge']].map(async([key,file])=>[key,await readFile(new URL('catalog/default/'+file+'.sop',root),'utf8')])));
 const model=loadModel(await readFile(new URL('models/intuition-relevance/intuition-relevance-v1.sop',root),'utf8'));
 const episode=datasetFromSop(await readFile(new URL('data/intuition/problems.sop',root),'utf8')).find(e=>e.id==='test_horn_deep_fork_0');
 const catalogText=compiled.catalogText+extraCatalog+hornPremiseSchemaText,catalog=loadCatalog(catalogText),preparedCatalog=prepareCatalog(catalogText),registered=registerToolDefinitions(defaultTools,{compiled:{...compiled,catalogText},context:{intuitionModel:model}});
 const rows=[],record=(type,fields)=>{rows.push({id:{$ref:'measurement_'+(rows.length+1)},type,...fields});console.log(type,fields);};
 const latency=(name,values)=>{const sorted=[...values].sort((a,b)=>a-b);record('v7bench.latency',{name,samples:sorted.length,warmup,medianMs:round((sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2),p95Ms:round(sorted[Math.ceil(sorted.length*.95)-1]),minimumMs:round(sorted[0]),maximumMs:round(sorted.at(-1))});};
 record('v7bench.environment',{node:process.version,cpu:cpus()[0].model,platform:process.platform+' '+process.arch,facts:count,catalogTools:defaultTools.length,problem:episode.id,problemCandidates:episode.candidates.length,model:model.id});
 const loadTimes=[],cloneTimes=[];for(let i=0;i<samples;i++){let at=performance.now();loadCatalog(catalogText);if(i>=warmup)loadTimes.push(performance.now()-at);at=performance.now();instantiatePreparedCatalog(preparedCatalog,catalogText);if(i>=warmup)cloneTimes.push(performance.now()-at);}latency('catalog-parse-and-validate',loadTimes);latency('catalog-isolated-instance',cloneTimes);
 const folder=await mkdtemp(join(tmpdir(),'sop-v7-million-')),path=join(folder,'knowledge.sqlite');let store;
 try{
  store=await openSqliteFactStore({path,catalog,source:'v7-benchmark'});const started=performance.now(),batchSize=5000,bulk=count-episode.candidates.length;
  for(let offset=0;offset<bulk;offset+=batchSize){await store.importFacts(Array.from({length:Math.min(batchSize,bulk-offset)},(_,i)=>({concept:'background',identity:'bulk_'+(offset+i),bucket:'group_'+((offset+i)%1000)})),{observedAt:1});if((offset+batchSize)%100000===0)console.log('Imported',Math.min(offset+batchSize,bulk));}
  await store.importFacts(episode.candidates.map(c=>premiseFact(c,episode.id)),{observedAt:1});
  const importMs=performance.now()-started;await store.close();store=null;
  record('v7bench.import',{facts:count,milliseconds:round(importMs),databaseBytes:(await stat(path)).size,peakRssBytes:process.resourceUsage().maxRSS*1024,batchSize});
  store=await openSqliteFactStore({path,catalog,source:'v7-benchmark'});
  const selector={id:'problem-scope',pattern:{concept:'premise',problem:episode.id}};
  record('v7bench.query-plan',{text:(await store.explain(selector.pattern)).join('; ')});
  const retriever=createStoreRelevanceRetriever({store,catalog,model,mapperId:'ground-horn-premise-v1',toCandidate:hornCandidateFromFact});
  const values=[],retrievals=[],executions=[];
  for(let index=0;index<samples;index++){
   const at=performance.now(),selected=await retriever.retrieve({goal:episode.goal,selectors:[selector],rankLimit:24,budgets:{maxPages:4,maxExamined:256,maxCandidates:128,maxRecords:128,maxMillis:5000}}),retrievalMs=performance.now()-at;
   const candidates=selected.candidates.map(c=>c.candidate),input=hornInputFromCandidates(episode.goal,candidates);
   const agentStart=performance.now(),run=await runAgent({catalogText,preparedCatalog,requestText:cognitiveRequest('logic.horn.explain',input),invoke:registered.invoke,executionId:'million_proof_'+index}),agentMs=performance.now()-agentStart;
   const proof=cognitiveResult(run,'logic.horn.explain');if(run.status!=='solved'||!proof?.value.supported)throw Error('Ranked pool did not establish the demo goal: '+run.status+' '+run.detail);
   const used=hornProofSupportIds(proof.value.proof,candidates),checked=verifySupport(episode,used);if(!checked.solved)throw Error('Independent proof support check failed');
   const elapsed=performance.now()-at;record('v7bench.sample',{order:index,milliseconds:round(elapsed),retrievalMs:round(retrievalMs),agentMs:round(agentMs),pages:selected.accounting.pages,examined:selected.accounting.examined,retained:selected.coverage.retainedCandidates,selected:candidates.length,calls:run.steps,verified:true});
   if(index>=warmup){values.push(elapsed);retrievals.push(retrievalMs);executions.push(agentMs);}
  }
  latency('indexed-retrieval-ranking-and-proof',values);latency('indexed-retrieval-and-ranking',retrievals);latency('symbolic-proof-three-calls',executions);
 }finally{await store?.close();await rm(folder,{recursive:true,force:true});}
 const findings=validateWires(rows,v7BenchmarkSchemas);if(findings.length)throw Error(findings.join('; '));
 const output=new URL('runs/review-v7/',root);await mkdir(output,{recursive:true});await writeFile(new URL('scaling-'+count+'.sop',output),serializeCircuit(rows));await writeFile(new URL('benchmark-schema.sop',output),schemasText(v7BenchmarkSchemas,'v7bench_schema_'));return rows;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await benchmarkV7({count:Number(process.argv[2]??1000000)});
