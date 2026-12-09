import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runAgent} from '../src/engine.mjs';
import {createSimulation} from '../src/simulation.mjs';
import {parseSop} from '../src/sop.mjs';

const read=path=>fs.readFile(new URL('../'+path,import.meta.url),'utf8');
const catalogText=await read('catalog/tools.sop');
const scenarios=parseSop(await read('examples/scenarios.sop')).wires;
const calls=(result,handler)=>result.calls.filter(call=>call.handler===handler);
const facts=(result,pattern)=>result.facts.filter(fact=>Object.entries(pattern).every(([key,value])=>fact[key]===value));
const has=(result,pattern)=>assert.ok(facts(result,pattern).length,'Missing confirmed fact: '+Object.entries(pattern).map(([k,v])=>k+'='+String(v)).join(', '));
const absent=(result,pattern)=>assert.equal(facts(result,pattern).length,0,'Unexpected confirmed fact: '+Object.entries(pattern).map(([k,v])=>k+'='+String(v)).join(', '));
const file=(sim,path)=>sim.snapshot().files.find(value=>value.path===path);
function unchanged(sim,initial){assert.deepEqual(sim.snapshot(),initial);assert.equal(sim.effects.length,0);}
function ordered(result,before,after){
 const left=result.calls.findIndex(call=>call.handler===before),right=result.calls.findIndex(call=>call.handler===after);
 assert.ok(left>=0&&right>left,before+' must precede '+after);
}
function bytes(sim,path,text,version=1){assert.deepEqual(file(sim,path),{path,text,version});}

const checks={
 '01_already_known':({result,sim,initial})=>{
  assert.equal(result.calls.length,0);assert.equal(result.plans.length,0);
  has(result,{concept:'content',theme:'/docs/input.txt',property:'Already known.\n',quantity:1});unchanged(sim,initial);
 },
 '02_read_file':({result,sim,initial})=>{
  ordered(result,'fs.stat','fs.read');assert.equal(calls(result,'fs.read').length,1);
  assert.equal(calls(result,'fs.read')[0].args.path,'/docs/input.txt');
  has(result,{concept:'content',theme:'/docs/input.txt',property:'Hello world.\n',quantity:1});unchanged(sim,initial);
 },
 '03_write_missing_directory':({result,sim})=>{
  ordered(result,'path.parent','fs.mkdir');ordered(result,'fs.mkdir','fs.write');
  assert.ok(sim.snapshot().directories.includes('/nested'));assert.ok(sim.snapshot().directories.includes('/nested/out'));
  bytes(sim,'/nested/out/result.txt','Salut din circuit.\n');
  assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.mkdir','fs.write']);
  has(result,{concept:'content',theme:'/nested/out/result.txt',property:'Salut din circuit.\n'});
 },
 '04_copy_file':({result,sim})=>{
  ordered(result,'fs.read','fs.copy');bytes(sim,'/docs/source.txt','source payload\n');bytes(sim,'/docs/copy.txt','source payload\n');
  assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.copy']);
  assert.equal(calls(result,'fs.copy')[0].args.version,1);has(result,{concept:'copied',theme:'/docs/source.txt',destination:'/docs/copy.txt',quantity:1});
 },
 '05_move_file':({result,sim})=>{
  ordered(result,'fs.copy','fs.delete');assert.equal(file(sim,'/docs/source.txt'),undefined);bytes(sim,'/docs/moved.txt','move me\n');
  assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.copy','fs.delete']);
  has(result,{concept:'copied',theme:'/docs/source.txt',destination:'/docs/moved.txt'});
  has(result,{concept:'exists',theme:'/docs/source.txt',polarity:'negative'});absent(result,{concept:'content',theme:'/docs/source.txt'});
 },
 '06_find_then_read':({result,sim,initial})=>{
  ordered(result,'fs.find','fs.read');assert.equal(calls(result,'fs.find')[0].args.name,'report.txt');
  assert.equal(calls(result,'fs.read')[0].args.path,'/archive/report.txt');
  has(result,{concept:'file',name:'report.txt',location:'/archive/report.txt'});has(result,{concept:'content',theme:'/archive/report.txt',property:'report bytes\n'});unchanged(sim,initial);
 },
 '07_read_upper_write':({result,sim})=>{
  ordered(result,'fs.read','text.upper');ordered(result,'text.upper','fs.write');
  bytes(sim,'/docs/input.txt','Hello symbolic agent.\n');bytes(sim,'/out/upper.txt','HELLO SYMBOLIC AGENT.\n');
  assert.equal(calls(result,'text.upper')[0].args.text,'Hello symbolic agent.\n');
  assert.equal(calls(result,'fs.write')[0].args.text,'HELLO SYMBOLIC AGENT.\n');
  has(result,{concept:'content',theme:'/out/upper.txt',property:'HELLO SYMBOLIC AGENT.\n'});assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.mkdir','fs.write']);
 },
 '08_sort_and_write':({result,sim})=>{
  ordered(result,'cmd.sort','fs.write');assert.deepEqual(calls(result,'cmd.sort')[0].argv,['--','/docs/lines.txt']);
  bytes(sim,'/docs/lines.txt','pear\napple\nbanana\n');bytes(sim,'/docs/sorted.txt','apple\nbanana\npear\n');
  has(result,{concept:'sorted',theme:'/docs/lines.txt',property:'apple\nbanana\npear\n'});assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.write']);
 },
 '09_count_lines':({result,sim,initial})=>{
  ordered(result,'fs.read','cmd.count');assert.deepEqual(calls(result,'cmd.count')[0].argv,['-l','--','/docs/lines.txt']);
  has(result,{concept:'linecount',theme:'/docs/lines.txt',quantity:3});unchanged(sim,initial);
 },
 '10_hash_fallback':({result,sim,initial})=>{
  ordered(result,'cmd.hash.remote','cmd.hash.local');assert.equal(calls(result,'cmd.hash.remote').length,1);assert.equal(calls(result,'cmd.hash.local').length,1);
  has(result,{concept:'digest',theme:'/docs/input.txt',property:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'});
  has(result,{concept:'problem',property:'unavailable'});unchanged(sim,initial);
 },
 '11_csv_total_report':({result,sim})=>{
  ordered(result,'cmd.sum','text.number');ordered(result,'text.number','fs.write');
  assert.equal(calls(result,'cmd.sum')[0].args.column,'amount');assert.equal(calls(result,'text.number')[0].args.number,17);
  has(result,{concept:'total',theme:'/docs/sales.csv',topic:'amount',quantity:17});
  has(result,{concept:'formatted',theme:17,property:'17'});bytes(sim,'/reports/total.txt','17');
  assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.mkdir','fs.write']);
 },
 '12_write_denied':({result,sim,initial})=>{
  assert.equal(calls(result,'fs.write').length,1);assert.equal(file(sim,'/docs/blocked.txt'),undefined);
  has(result,{concept:'problem',theme:'/docs/blocked.txt',property:'denied'});absent(result,{concept:'content',theme:'/docs/blocked.txt'});unchanged(sim,initial);
 },
 '13_copy_version_conflict':({result,sim})=>{
  assert.deepEqual(calls(result,'fs.copy').map(call=>call.args.version),[1,2]);
  bytes(sim,'/docs/source.txt','approved version\n',2);bytes(sim,'/docs/copy.txt','approved version\n');
  assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.copy']);
  has(result,{concept:'content',theme:'/docs/source.txt',property:'approved version\n',quantity:2});
  absent(result,{concept:'content',theme:'/docs/source.txt',quantity:1});has(result,{concept:'copied',theme:'/docs/source.txt',destination:'/docs/copy.txt',quantity:2});
 },
 '14_retry_busy_read':({result,sim,initial})=>{
  const reads=calls(result,'fs.read');assert.equal(reads.length,2);assert.notEqual(reads[0].operation,reads[1].operation);assert.deepEqual(reads[0].args,reads[1].args);
  has(result,{concept:'problem',property:'busy'});has(result,{concept:'content',theme:'/docs/input.txt',property:'eventually available\n'});unchanged(sim,initial);
 },
 '15_reconcile_committed_write':({result,sim})=>{
  const writes=calls(result,'fs.write'),status=calls(result,'operation.status');assert.equal(writes.length,1);assert.equal(status.length,1);
  assert.equal(status[0].args.operation,writes[0].operation);assert.notEqual(status[0].operation,writes[0].operation);ordered(result,'fs.write','operation.status');
  bytes(sim,'/docs/result.txt','committed exactly once\n');assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.write']);
  has(result,{concept:'content',theme:'/docs/result.txt',property:'committed exactly once\n',quantity:1});
 },
 '16_unresolved_write_outcome':({result,sim})=>{
  const writes=calls(result,'fs.write'),status=calls(result,'operation.status');assert.equal(writes.length,1);assert.equal(status.length,1);assert.equal(status[0].args.operation,writes[0].operation);
  bytes(sim,'/docs/result.txt','effect exists but receipt is lost\n');assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.write']);
  absent(result,{concept:'content',theme:'/docs/result.txt'});assert.equal(sim.ledgerSize,0);
 },
 '17_reject_task_observation':({result,sim,initial})=>{
  assert.equal(calls(result,'fs.read').length,1);assert.equal(calls(result,'fs.delete').length,0);
  absent(result,{concept:'content',theme:'/docs/input.txt'});unchanged(sim,initial);
 },
 '18_missing_file':({result,sim,initial})=>{
  assert.deepEqual(result.calls.map(call=>call.handler),['fs.stat']);has(result,{concept:'exists',theme:'/docs/absent.txt',polarity:'negative'});
  absent(result,{concept:'content',theme:'/docs/absent.txt'});unchanged(sim,initial);
 },
 '19_execution_budget':({result,sim,initial})=>{
  assert.equal(result.steps,1);assert.deepEqual(result.calls.map(call=>call.handler),['fs.stat']);
  has(result,{concept:'exists',theme:'/docs/input.txt',polarity:'positive'});absent(result,{concept:'content',theme:'/docs/input.txt'});unchanged(sim,initial);
 },
 '20_ambiguous_file_query':({result,sim,initial})=>{
  assert.deepEqual(result.calls.map(call=>call.handler),['fs.find']);
  assert.deepEqual(facts(result,{concept:'file',name:'report.txt'}).map(fact=>fact.location).sort(),['/a/report.txt','/b/report.txt']);
  absent(result,{concept:'content'});unchanged(sim,initial);
 },
};

assert.equal(scenarios.length,20);
assert.deepEqual(new Set(scenarios.map(scenario=>scenario.folder)),new Set(Object.keys(checks)));
for(const scenario of scenarios){
 test('end-to-end '+scenario.folder+': '+scenario.title,async()=>{
  const folder='examples/'+scenario.folder+'/';
  const [requestText,contextText,stateText,eventsText]=await Promise.all(['request.sop','context.sop','state.sop','events.sop'].map(name=>read(folder+name)));
  const sim=createSimulation({stateText,eventsText}),initial=sim.snapshot();
  const result=await runAgent({catalogText,requestText,contextText,invoke:sim.invoke,executionId:'case_'+scenario.folder,limits:{maxSteps:scenario.maxSteps}});
  assert.equal(result.status,scenario.expected,result.detail);assert.equal(result.steps,result.calls.length);assert.ok(result.steps<=scenario.maxSteps);
  assert.equal(new Set(result.calls.map(call=>call.operation)).size,result.calls.length);
  assert.deepEqual(result.calls.map(({handler,args,operation,argv})=>({handler,args,operation,argv})),sim.calls.map(({handler,args,operation,argv})=>({handler,args,operation,argv})));
  checks[scenario.folder]({result,sim,initial});
 });
}
