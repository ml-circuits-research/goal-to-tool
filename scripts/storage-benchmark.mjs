import {mkdtemp,rm,mkdir,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadCatalog} from '../lib/contracts.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {saturate} from '../lib/inference.mjs';
import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';
import {storeSchemas} from '../knowledge/fact-store.mjs';
import {serializeCircuit,validateWires} from '../lib/sop.mjs';
import {storageCatalog,datum} from '../tests/storage-fixture.mjs';
const at=process.argv.indexOf('--facts'),count=at<0?50000:Number(process.argv[at+1]);
if(!Number.isSafeInteger(count)||count<100||count>1000000)throw new TypeError('--facts must be an integer from 100 to 1000000');
const catalog=loadCatalog(storageCatalog.replace('right=10','right='+(count+1))),facts=Array.from({length:count},(_,i)=>datum('item-'+i,i,'group-'+(i%100))),rows=[{id:{$ref:'environment'},type:'store.environment',node:process.version,platform:process.platform,arch:process.arch,facts:count}];
let serial=0;
const record=(name,start,values={})=>{const row={id:{$ref:'benchmark_'+(++serial)},type:'store.benchmark',name,facts:count,milliseconds:Math.round((performance.now()-start)*1000)/1000,...values};rows.push(row);console.log(name,row.milliseconds+' ms',values);};
let started=performance.now();const state=createBeliefState(catalog,facts);record('memory-import',started);
state.resetMetrics();started=performance.now();const selected=state.candidates({concept:'datum',theme:'item-'+(count-1)});record('memory-key-query',started,{returned:selected.length,examined:state.metrics().candidateScans});
state.resetMetrics();started=performance.now();const byRole=state.candidates({concept:'datum',quantity:Math.floor(count/3)});record('memory-role-query',started,{returned:byRole.length,examined:state.metrics().candidateScans});
started=performance.now();const seed=saturate(catalog,state,{maxMatches:count*4});if(seed.status!=='ok')throw Error(seed.detail);record('inference-initial',started,{matches:seed.matches});
state.integrate([datum('new',count+2)]);started=performance.now();const incremental=saturate(catalog,state,{maxMatches:count*4});if(incremental.status!=='ok')throw Error(incremental.detail);record('inference-incremental-add',started,{matches:incremental.matches,returned:incremental.added.length});
const reference=createBeliefState(catalog,[...facts,datum('new',count+2)]);started=performance.now();const full=saturate(catalog,reference,{strategy:'full',maxMatches:count*4});if(full.status!=='ok')throw Error(full.detail);const equal=state.fingerprint()===reference.fingerprint();if(!equal)throw Error('Incremental closure differs from full closure');record('inference-full-recompute',started,{matches:full.matches,returned:full.added.length,equal});
const folder=await mkdtemp(join(tmpdir(),'sop-storage-benchmark-')),path=join(folder,'knowledge.sqlite');let store;
try{
 store=await openSqliteFactStore({path,catalog,source:'benchmark-source'});started=performance.now();await store.importFacts(facts,{observedAt:Date.now()});record('sqlite-import',started);
 started=performance.now();const result=await store.query({concept:'datum',quantity:Math.floor(count/3)});record('sqlite-indexed-query',started,{returned:result.records.length,examined:result.examined});
 await store.close();store=null;const bytes=(await stat(path)).size;started=performance.now();store=await openSqliteFactStore({path,catalog,source:'benchmark-source'});const reopened=await store.query({concept:'datum',theme:'item-'+(count-1)});record('sqlite-reopen-and-query',started,{returned:reopened.records.length,examined:reopened.examined,bytes});
}finally{if(store)await store.close();await rm(folder,{recursive:true,force:true});}
const errors=validateWires(rows,storeSchemas);if(errors.length)throw Error(errors.join('; '));const output=new URL('../runs/scaling/',import.meta.url);await mkdir(output,{recursive:true});await writeFile(new URL('benchmark.sop',output),serializeCircuit(rows));
