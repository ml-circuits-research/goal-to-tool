import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {restartDemonstration} from '../examples/restart/run.mjs';
import {runAgent} from '../src/engine.mjs';
import {createFileJournal} from '../src/journal-node.mjs';
import {decodeCheckpoint,createMemoryJournal} from '../src/checkpoint.mjs';
const catalogText=await readFile(new URL('../examples/restart/catalog.sop',import.meta.url),'utf8');
const requestText=await readFile(new URL('../examples/restart/request.sop',import.meta.url),'utf8');

test('real process crash after a non-idempotent effect resumes by the original operation receipt',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sop-real-restart-'));
 try{
  const result=await restartDemonstration(directory);
  assert.equal(result.report.status,'solved');assert.equal(result.report.steps,2);
  assert.equal(result.world.effects,1);assert.equal(result.world.receipts.length,1);
  assert.equal(result.world.receipts[0].operation,'durable_demo_operation_1');
  const events=await readFile(join(directory,'events.sop'),'utf8');assert.match(events,/reconciled/);assert.match(events,/durable_demo_operation_1/);
  const another=spawnSync(process.execPath,[fileURLToPath(new URL('../examples/restart/worker.mjs',import.meta.url)),'resume',directory],{encoding:'utf8'});
  assert.equal(another.status,0,another.stderr);
  const world=(await decodeCheckpoint(await readFile(join(directory,'world','world.checkpoint.sop'),'utf8'))).snapshot;
  assert.equal(world.effects,1,'Resuming an already solved execution must preserve one effect');
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('resume rejects changed request identity before any additional invocation',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sop-resume-identity-'));
 try{
  await restartDemonstration(directory);let called=0;
  const result=await runAgent({catalogText,requestText:requestText.replace('device-17','device-18'),executionId:'durable_demo',journal:createFileJournal(join(directory,'agent')),invoke:()=>{called++;throw Error('Must not invoke with a changed request');}});
  assert.equal(called,0);assert.notEqual(result.status,'solved');assert.match(result.detail,/differs|identity|fingerprint|checkpoint/i);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('a memory-only journal cannot satisfy a semantic-goal durability requirement',async()=>{
 let called=0;
 const result=await runAgent({catalogText,requestText,executionId:'requires_durable',journal:createMemoryJournal(),invoke:()=>{called++;throw Error('Must not invoke with volatile persistence');}});
 assert.equal(called,0);assert.notEqual(result.status,'solved');assert.match(result.detail,/durab|persistent/i);
});

const READ_CATALOG=`
@resource fact.spec concept="resource" mode="state"
@resource_id fact.slot fact=$resource role="theme" datatype="string" required=true
@resource_status fact.slot fact=$resource role="property" datatype="string" required=true
@resource_key fact.key fact=$resource role="theme" order=1
@check goal.intent concept="check"
@desired sg.pattern concept="resource" theme=?theme property="ready"
@want goal.want intent=$check order=1 pattern=$desired
@inspect tool.spec name="resource.inspect" handler="resource.inspect" kind="read" cost=1 retries=0 idempotent=true
@param tool.param tool=$inspect name="resource" variable=?resource datatype="string" required=true
@result sg.pattern concept="resource" theme=?resource property="ready"
@provides tool.provide tool=$inspect pattern=$result
@ok tool.outcome tool=$inspect name="ok" action="continue" applied="none"
@seen tool.observe outcome=$ok pattern=$result required=true
`;
const readRequest='@task semantic-goal.task concept="check" agent=assistant theme="resource-17"\n';

async function acknowledgementLossJournal(base){
 let lost=false;
 return {kind:'test',durable:false,load:(...args)=>base.load(...args),async save(execution,text,options){
  const result=await base.save(execution,text,options),decoded=await decodeCheckpoint(text);
  if(!lost&&decoded.snapshot.pending){lost=true;throw Error('Checkpoint acknowledgement lost after commit');}
  return result;
 }};
}

test('interrupted read replays the same saved operation identity and counts one logical call',async()=>{
 const {makeObservation}=await import('../src/observations.mjs');
 const base=createMemoryJournal();let actual=0;
 const invoke=({operation,tool,args})=>{actual++;assert.equal(operation,'pending_read_operation_1');assert.deepEqual(args,{resource:'resource-17'});return makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'resource',theme:args.resource,property:'ready'}]});};
 const first=await runAgent({catalogText:READ_CATALOG,requestText:readRequest,executionId:'pending_read',journal:await acknowledgementLossJournal(base),invoke});
 assert.equal(first.status,'persistence_error');assert.equal(actual,0,'No invocation follows an unconfirmed checkpoint save');
 const second=await runAgent({catalogText:READ_CATALOG,requestText:readRequest,executionId:'pending_read',journal:base,invoke});
 assert.equal(second.status,'solved',second.detail);assert.equal(actual,1);assert.equal(second.steps,1);assert.equal(second.calls.length,1);assert.match(second.traceText,/kind="replayed"/);
});

test('resuming a solved execution rechecks facts that expired under its semantic-goal preference',async()=>{
 const {makeObservation}=await import('../src/observations.mjs');
 const requestText='@task semantic-goal.task concept="check" agent=assistant theme="resource-17" given=$recent\n@recent semantic-goal.preference concept="knowledge" property="max-age" quantity=1 unit="second"\n';
 const journal=createMemoryJournal();let now=1000,reads=0;
 const options={catalogText:READ_CATALOG,requestText,executionId:'expiring_resume',journal,clock:()=>now,invoke:({operation,tool,args})=>{reads++;return makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'resource',theme:args.resource,property:'ready'}]});}};
 const first=await runAgent(options);assert.equal(first.status,'solved',first.detail);assert.equal(reads,1);
 now=3000;
 const second=await runAgent(options);assert.equal(second.status,'solved',second.detail);assert.equal(reads,2,'An expired historical success requires a current observation');
 assert.ok(second.facts.some(fact=>fact.concept==='resource'&&fact.property==='ready'));assert.equal(second.steps,2);
});

test('a checkpoint CAS conflict prevents the prepared external call from executing',async()=>{
 const {encodeCheckpoint}=await import('../src/checkpoint.mjs');
 const base=createMemoryJournal();let injected=false,called=0,winnerText;
 const journal={kind:'test',durable:false,load:(...args)=>base.load(...args),async save(execution,text,options){
  if(!injected){injected=true;const decoded=await decodeCheckpoint(text);winnerText=await encodeCheckpoint({...decoded,snapshot:{...decoded.snapshot,detail:'winning-writer'}});await base.save(execution,winnerText,options);}
  return base.save(execution,text,options);
 }};
 const result=await runAgent({catalogText:READ_CATALOG,requestText:readRequest,executionId:'cas_before_call',journal,invoke:()=>{called++;throw Error('CAS loser must not invoke');}});
 assert.equal(result.status,'persistence_conflict',result.detail);assert.equal(called,0);assert.equal((await base.load('cas_before_call')).text,winnerText);
});

const QUERY_CATALOG=`
@datum fact.spec concept="datum" mode="state"
@datum_name fact.slot fact=$datum role="name" datatype="string" required=true
@datum_value fact.slot fact=$datum role="property" datatype="string" required=true
@datum_key fact.key fact=$datum role="name" order=1
@binding query.binding concept="datum" role="property"
@received fact.spec concept="received" mode="receipt"
@received_value fact.slot fact=$received role="theme" datatype="string" required=true
@use goal.intent concept="use"
@use_result sg.pattern concept="received" theme=?theme
@use_want goal.want intent=$use order=1 pattern=$use_result
@lookup tool.spec name="datum.lookup" handler="datum.lookup" kind="read" cost=1 retries=0 idempotent=true
@lookup_name tool.param tool=$lookup name="name" variable=?name datatype="string" required=true
@lookup_value tool.output tool=$lookup name="value" variable=?value datatype="string"
@lookup_result sg.pattern concept="datum" name=?name property=?value
@lookup_provides tool.provide tool=$lookup pattern=$lookup_result
@lookup_ok tool.outcome tool=$lookup name="ok" action="continue" applied="none"
@lookup_seen tool.observe outcome=$lookup_ok pattern=$lookup_result required=true
@lookup_query_only policy.forbid tool=$lookup purpose="task"
@consume tool.spec name="value.consume" handler="value.consume" kind="pure" cost=1 retries=0 idempotent=true
@consume_value tool.param tool=$consume name="value" variable=?value datatype="string" required=true
@consume_result sg.pattern concept="received" theme=?value
@consume_provides tool.provide tool=$consume pattern=$consume_result
@consume_ok tool.outcome tool=$consume name="ok" action="continue" applied="none"
@consume_seen tool.observe outcome=$consume_ok pattern=$consume_result required=true
`;

test('replayed query calls retain their query policy purpose',async()=>{
 const {makeObservation}=await import('../src/observations.mjs');
 const requestText='@task semantic-goal.task concept="use" agent=assistant theme=$query\n@query semantic-goal.query concept="datum" name="entry"\n';
 const base=createMemoryJournal(),called=[];
 const invoke=({tool,operation,args})=>{called.push(tool.name);return makeObservation({operation,tool:tool.name,outcome:'ok',facts:tool.name==='datum.lookup'?[{concept:'datum',name:args.name,property:'value-17'}]:[{concept:'received',theme:args.value}]});};
 const first=await runAgent({catalogText:QUERY_CATALOG,requestText,executionId:'query_replay',journal:await acknowledgementLossJournal(base),invoke});
 assert.equal(first.status,'persistence_error',first.detail);assert.equal(called.length,0);
 const second=await runAgent({catalogText:QUERY_CATALOG,requestText,executionId:'query_replay',journal:base,invoke});
 assert.equal(second.status,'solved',second.detail);assert.deepEqual(called,['datum.lookup','value.consume']);assert.equal(second.calls[0].operation,'query_replay_operation_1');
});

test('an observer exception after an uncertain write cannot erase its recovery identity',async()=>{
 const {makeObservation}=await import('../src/observations.mjs');
 const requestText='@task semantic-goal.task concept="enable" agent=assistant theme="device-17"\n',journal=createMemoryJournal();let effects=0,original;
 const invoke=({tool,operation,args})=>{
  if(tool.handler==='durable.enable'){effects++;original=operation;return makeObservation({operation,tool:tool.name,outcome:'uncertain',facts:[]});}
  assert.equal(args.operation,original);return makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'operation',theme:original,property:'confirmed'},{concept:'enabled',theme:'device-17',quantity:effects}]});
 };
 const first=await runAgent({catalogText,requestText,executionId:'uncertain_observer',journal,invoke,onEvent:event=>{if(event.kind==='observed')throw Error('Observer interrupted after uncertain response');}});
 assert.notEqual(first.status,'solved');assert.equal(effects,1);
 const second=await runAgent({catalogText,requestText,executionId:'uncertain_observer',journal,invoke});
 assert.equal(second.status,'solved',second.detail);assert.equal(effects,1,'An uncertain write must be reconciled, not repeated');
 assert.equal(second.calls.at(-1).tool,'operation.inspect');
});

test('unknown-effect stop retains the original pending write when no reconciliation exists',async()=>{
 const {makeObservation}=await import('../src/observations.mjs');
 const unsafeCatalog=catalogText.replace('name="uncertain" action="reconcile"','name="uncertain" action="stop"').replace(/^@enable_reconcile.*\n/m,'');
 const requestText='@task semantic-goal.task concept="enable" agent=assistant theme="device-17"\n',journal=createMemoryJournal();let effects=0;
 const invoke=({tool,operation})=>{effects++;return makeObservation({operation,tool:tool.name,outcome:'uncertain',facts:[]});};
 const first=await runAgent({catalogText:unsafeCatalog,requestText,executionId:'stopped_unknown',journal,invoke});
 assert.equal(first.status,'tool_stopped');assert.equal(effects,1);
 const second=await runAgent({catalogText:unsafeCatalog,requestText,executionId:'stopped_unknown',journal,invoke});
 assert.equal(second.status,'needs_observation',second.detail);assert.equal(effects,1,'Unknown non-idempotent operation must not be resent');
});

test('explicit stop-on-uncertain preference also forbids automatic idempotent write replay',async()=>{
 const {makeObservation}=await import('../src/observations.mjs');
 const repeatableCatalog=catalogText.replace('idempotent=false','idempotent=true').replace('name="uncertain" action="reconcile"','name="uncertain" action="stop"').replace(/^@enable_reconcile.*\n/m,'');
 const requestText='@task semantic-goal.task concept="enable" agent=assistant theme="device-17" given=$stop\n@stop semantic-goal.preference concept="execution" property="on-uncertain" theme="stop"\n';
 const journal=createMemoryJournal();let sent=0;
 const invoke=({tool,operation})=>{sent++;return makeObservation({operation,tool:tool.name,outcome:'uncertain',facts:[]});};
 const first=await runAgent({catalogText:repeatableCatalog,requestText,executionId:'stop_replay',journal,invoke});assert.equal(first.status,'tool_stopped');
 const second=await runAgent({catalogText:repeatableCatalog,requestText,executionId:'stop_replay',journal,invoke});
 assert.equal(second.status,'needs_observation',second.detail);assert.equal(sent,1,'A declared safe replay is still disallowed by the explicit request preference');
});

test('the persistent replay cap stops further transmissions across repeated resumptions',async()=>{
 const {makeObservation}=await import('../src/observations.mjs');
 const repeatableCatalog=catalogText.replace('idempotent=false','idempotent=true').replace('name="uncertain" action="reconcile"','name="uncertain" action="stop"').replace(/^@enable_reconcile.*\n/m,'');
 const requestText='@task semantic-goal.task concept="enable" agent=assistant theme="device-17" given=$cap\n@cap semantic-goal.preference concept="execution" property="max-replays" quantity=1\n';
 const journal=createMemoryJournal();let transmissions=0,effects=0,enabled=false;
 const options={catalogText:repeatableCatalog,requestText,executionId:'capped_replay',journal,invoke:({tool,operation})=>{
  transmissions++;assert.equal(operation,'capped_replay_operation_1');
  if(!enabled){enabled=true;effects++;}
  return makeObservation({operation,tool:tool.name,outcome:'uncertain',facts:[]});
 }};
 assert.equal((await runAgent(options)).status,'tool_stopped');
 assert.equal((await runAgent(options)).status,'tool_stopped');
 assert.equal(transmissions,2);assert.equal(effects,1);
 for(let attempt=0;attempt<2;attempt++){
  const result=await runAgent(options);assert.equal(result.status,'budget',result.detail);assert.match(result.detail,/replay budget/i);
  assert.equal(transmissions,2,'A new run must not reset the persisted replay count');assert.equal(effects,1);
 }
 const checkpoint=(await decodeCheckpoint((await journal.load('capped_replay')).text)).snapshot;
 assert.equal(new Map(checkpoint.replayCounts).get('capped_replay_operation_1'),1);
});
