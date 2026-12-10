import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runAgent} from '../lib/engine.mjs';
import {createWorkspaceSimulation} from '../lib/workspace-simulation.mjs';
import {parseObservation} from '../lib/observations.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
async function fixture(folder){
 const [catalogText,requestText,contextText,stateText,eventsText]=await Promise.all([
  read('examples/workspace/catalog.sop'),
  ...['request.sop','context.sop','state.sop','events.sop'].map(name=>read('examples/workspace/'+folder+'/'+name)),
 ]);
 assert.equal(checkSemanticGoal(requestText).ok,true);
 assert.equal(checkSemanticGoal(contextText,{mode:'context'}).ok,true);
 return {catalogText,requestText,contextText,stateText,eventsText};
}
async function scenario(folder){
 const data=await fixture(folder),simulation=createWorkspaceSimulation(data);
 const result=await runAgent({...data,invoke:simulation.invoke,executionId:'workspace_'+folder,limits:{maxSteps:20}});
 for(const observation of result.observations)assert.equal(checkSemanticGoal(observation.text).ok,true,observation.text);
 return {result,simulation};
}
const resource=simulation=>simulation.snapshot().resources.find(item=>item.name==='workspace-17');

test('workspace rule regression discovers the owner and account before performing an API effect',async()=>{
 const {result,simulation}=await scenario('01_normal');
 assert.equal(result.status,'solved',result.detail);
 assert.deepEqual(resource(simulation),{name:'workspace-17',status:'active',version:2,owner:'account-7'});
 assert.equal(simulation.effects.length,1);
 const observed=result.calls.findIndex(call=>call.handler==='workspace.inspect');
 const account=result.calls.findIndex(call=>call.handler==='workspace.account.inspect');
 const effect=result.calls.findIndex(call=>call.handler==='workspace.activate');
 assert.ok(observed>=0&&account>observed&&effect>account);
 assert.equal(result.calls[account].args.account,'account-7');
 assert.ok(result.history.some(record=>record.fact.concept==='eligible'&&record.support.length>=2),'Eligibility must have observed supports');
 assert.ok(result.calls.every(call=>call.handler.startsWith('workspace.')));
});

test('workspace already-active evidence satisfies the goal with no invocation or effect',async()=>{
 const {result,simulation}=await scenario('02_already_active');
 assert.equal(result.status,'solved',result.detail);
 assert.equal(result.calls.length,0);assert.equal(simulation.effects.length,0);
 assert.equal(resource(simulation).version,4);
});

test('workspace basic subscription cannot establish eligibility and cannot trigger activation',async()=>{
 const {result,simulation}=await scenario('03_ineligible');
 assert.equal(result.status,'blocked',result.detail);
 assert.ok(result.calls.some(call=>call.handler==='workspace.account.inspect'));
 assert.ok(!result.calls.some(call=>call.handler==='workspace.activate'));
 assert.ok(!result.facts.some(fact=>fact.concept==='eligible'));
 assert.equal(resource(simulation).status,'draft');assert.equal(simulation.effects.length,0);
});

test('workspace version and owner conflict retracts eligibility and replans using the newly discovered account',async()=>{
 const {result,simulation}=await scenario('04_conflict');
 assert.equal(result.status,'solved',result.detail);
 const activations=result.calls.filter(call=>call.handler==='workspace.activate');
 assert.deepEqual(activations.map(call=>call.args.version),[1,2]);
 const conflictIndex=result.calls.findIndex(call=>call.operation===activations[0].operation);
 assert.ok(result.calls.slice(conflictIndex+1).some(call=>call.handler==='workspace.account.inspect'&&call.args.account==='account-8'));
 const first=result.observations.find(observation=>observation.operation===activations[0].operation);
 assert.equal(parseObservation(first.text,{operation:first.operation,tool:first.tool}).outcome,'conflict');
 assert.ok(result.history.some(record=>record.fact.concept==='eligible'&&!record.active));
 assert.deepEqual(resource(simulation),{name:'workspace-17',status:'active',version:3,owner:'account-8'});
 assert.equal(simulation.effects.length,1);
});

test('workspace uncertain activation is reconciled by operation identity without repeating its effect',async()=>{
 const {result,simulation}=await scenario('05_uncertain');
 assert.equal(result.status,'solved',result.detail);
 const activations=result.calls.filter(call=>call.handler==='workspace.activate');
 const checks=result.calls.filter(call=>call.handler==='workspace.operation.status');
 assert.equal(activations.length,1);assert.equal(checks.length,1);
 assert.equal(checks[0].args.operation,activations[0].operation);
 assert.notEqual(checks[0].operation,activations[0].operation);
 assert.equal(resource(simulation).status,'active');assert.equal(resource(simulation).version,2);
 assert.equal(simulation.effects.length,1);
});

test('workspace execution policy can forbid activation independently of domain eligibility',async()=>{
 const data=await fixture('01_normal'),simulation=createWorkspaceSimulation(data);
 const catalogText=data.catalogText+'\n@forbid_activation policy.forbid tool=$activate purpose="task"\n';
 const result=await runAgent({...data,catalogText,invoke:simulation.invoke,executionId:'workspace_forbidden',limits:{maxSteps:20}});
 assert.equal(result.status,'blocked',result.detail);
 assert.ok(!result.calls.some(call=>call.handler==='workspace.activate'));
 assert.equal(resource(simulation).status,'draft');assert.equal(simulation.effects.length,0);
});

const activation={name:'workspace.activate',handler:'workspace.activate'};
test('workspace adapter independently enforces version and account state',async()=>{
 const conflict=await fixture('04_conflict'),simulation=createWorkspaceSimulation(conflict);
 const source=await simulation.invoke({tool:activation,args:{resource:'workspace-17',version:1},operation:'adapter_conflict'});
 const observation=parseObservation(source,{operation:'adapter_conflict',tool:activation.name});
 assert.equal(observation.outcome,'conflict');assert.equal(simulation.effects.length,0);
 assert.equal(resource(simulation).owner,'account-8');assert.equal(resource(simulation).status,'draft');
 const basic=createWorkspaceSimulation(await fixture('03_ineligible'));
 const denied=await basic.invoke({tool:activation,args:{resource:'workspace-17',version:1},operation:'adapter_denied'});
 assert.equal(parseObservation(denied,{operation:'adapter_denied',tool:activation.name}).outcome,'denied');
 assert.equal(basic.effects.length,0);assert.equal(resource(basic).version,1);
});

test('workspace receipt replay is stable and operation identity cannot be reused for different arguments',async()=>{
 const simulation=createWorkspaceSimulation(await fixture('05_uncertain'));
 const call={tool:activation,args:{resource:'workspace-17',version:1},operation:'adapter_commit'};
 const initial=await simulation.invoke(call);
 assert.equal(parseObservation(initial,{operation:call.operation,tool:activation.name}).outcome,'uncertain');
 const replay=await simulation.invoke(call);
 assert.equal(parseObservation(replay,{operation:call.operation,tool:activation.name}).outcome,'ok');
 assert.equal(simulation.effects.length,1);assert.equal(resource(simulation).version,2);
 await assert.rejects(simulation.invoke({...call,args:{resource:'workspace-17',version:2}}),/identity/);
 const snapshot=simulation.snapshot();assert.ok(Object.isFrozen(snapshot.resources[0]));
});
