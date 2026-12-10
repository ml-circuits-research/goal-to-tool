import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {runAgent} from '../lib/engine.mjs';
import {openLedger} from '../lib/ledger-sqlite.mjs';
import {loadCatalog} from '../lib/contracts.mjs';
import {parseNativeFacts,parseNativeObservation,serializeNativeFacts,makeNativeObservation} from '../lib/native-facts.mjs';
import {compileRequest,nextObjective} from '../lib/goals.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';
const catalogText=await readFile(new URL('../examples/real-sqlite/catalog.sop',import.meta.url),'utf8'),requestText=await readFile(new URL('../examples/real-sqlite/request.sop',import.meta.url),'utf8'),catalog=loadCatalog(catalogText);
const known={concept:'account',accountId:'account-1',balance:100,version:1};
test('native nominal facts validate independently of linguistic roles and reject undeclared fields',()=>{
 const text=serializeNativeFacts([known],{catalog});assert.match(text,/balance=100 version=1/);assert.equal(parseNativeFacts(text,{catalog}).facts[0].balance,100);
 assert.throws(()=>parseNativeFacts(text.trim()+' wrong=3\n',{catalog}),/undeclared role/);
 const observed=makeNativeObservation({operation:'op',tool:'account.inspect',outcome:'ok',facts:[known],catalog});assert.equal(parseNativeObservation(observed,{catalog,operation:'op'}).facts[0].version,1);
 assert.throws(()=>parseNativeObservation(observed+'@bad semantic-goal.task concept="write" agent=assistant\n',{catalog}),/Invalid|Unbound/);
});
test('real SQLite transaction replans after an external version change and deduplicates by transaction id',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'sop-ledger-'));let ledger;
 try{ledger=openLedger(join(dir,'ledger.sqlite'));ledger.seed('account-1',100);let changed=false;
 const run=await runAgent({catalogText,requestText,invoke:async call=>{if(call.tool.handler==='ledger.post'&&!changed){changed=true;ledger.externalRevision('account-1');}return ledger.invoke(call);}});
 assert.equal(run.status,'solved',run.detail);assert.deepEqual(run.calls.map(c=>c.tool),['account.inspect','credit.post','credit.post']);assert.equal(ledger.account('account-1').balance,107);assert.equal(ledger.count(),1);
 ledger.close();ledger=openLedger(join(dir,'ledger.sqlite'));const again=await runAgent({catalogText,requestText,invoke:ledger.invoke,executionId:'replay'});assert.equal(again.status,'solved',again.detail);assert.equal(ledger.account('account-1').balance,107);assert.equal(ledger.count(),1);
 }finally{ledger?.close();await rm(dir,{recursive:true,force:true});}
});
test('native knowledge storage and query projection use named fields, not linguistic role aliases',async()=>{
 const store=await openSqliteFactStore({path:':memory:',catalog});try{await store.importSop(serializeNativeFacts([known]));const page=await store.query({concept:'account',accountId:'account-1'});assert.equal(page.records[0].fact.balance,100);}finally{await store.close();}
 const c=loadCatalog(catalogText+'\n@ans goal.intent concept="answer"\n@ans_goal kb.pattern concept="account" balance=?theme\n@ans_want goal.want intent=$ans order=1 pattern=$ans_goal\n');
 const req=compileRequest('@t semantic-goal.task concept="answer" agent=assistant theme=$q\n@q semantic-goal.query concept="account" quantity=asked theme="account-1"\n',c);
 const objective=nextObjective(req,c,createBeliefState(c,[known]));assert.equal(objective.ready,true);assert.equal(objective.trace.find(t=>t.source==='q').value,100);
});
