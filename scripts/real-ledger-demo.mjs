import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openLedger} from '../lib/ledger-sqlite.mjs';
import {runAgent} from '../lib/engine.mjs';
import {serializeCircuit} from '../lib/sop.mjs';
const read=name=>readFile(new URL('../examples/real-sqlite/'+name,import.meta.url),'utf8');
const catalogText=await read('catalog.sop'),requestText=await read('request.sop');
const temp=await mkdtemp(join(tmpdir(),'react-ledger-demo-')),path=join(temp,'ledger.sqlite'),out=new URL('../runs/review-v4/real-ledger/',import.meta.url);let ledger;
try{
 ledger=openLedger(path);ledger.seed('account-1',100);let changed=false;
 const run=await runAgent({catalogText,requestText,executionId:'ledger_conflict',invoke:async call=>{if(call.tool.handler==='ledger.post'&&!changed){changed=true;ledger.externalRevision('account-1');}return ledger.invoke(call);}});
 if(run.status!=='solved'||ledger.account('account-1').balance!==107||ledger.count()!==1)throw Error('Unexpected ledger result '+run.status);
 await mkdir(out,{recursive:true});
 const save=(name,text)=>writeFile(new URL(name,out),text);
 await save('request.sop',requestText);await save('report.sop',run.reportText);await save('progress.sop',run.progressText);await save('trace.sop',run.traceText);
 for(const [i,p]of run.plans.entries())await save('plan-'+(i+1)+'.sop',p.text);
 for(const [i,o]of run.observations.entries())await save('observation-'+(i+1)+'.sop',typeof o==='string'?o:o.text??o.source);
 ledger.close();ledger=openLedger(path);
 const again=await runAgent({catalogText,requestText,executionId:'ledger_replay',invoke:ledger.invoke});if(again.status!=='solved'||ledger.count()!==1||ledger.account('account-1').balance!==107)throw Error('Duplicate effect');
 const {balance,version}=ledger.account('account-1');await save('verification.sop',serializeCircuit([{id:{$ref:'result'},type:'benchmark.ledger',balance,version,transactions:ledger.count(),firstStatus:run.status,replayStatus:again.status,firstCalls:run.steps,replayCalls:again.steps}]));
 console.log('Real ledger:',balance,version,ledger.count(),run.status,again.status);
}finally{ledger?.close();await rm(temp,{recursive:true,force:true});}
