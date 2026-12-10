import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runAgent} from '../lib/engine.mjs';
import {createSimulation} from '../lib/simulation.mjs';
import {createWorkspaceSimulation} from '../lib/workspace-simulation.mjs';
import {validateProgress} from '../lib/progress.mjs';
import {parseSop} from '../lib/sop.mjs';
import {emitSemantic,parseObservation} from '../lib/observations.mjs';
import {matchRecord} from '../lib/terms.mjs';

const read=path=>fs.readFile(new URL('../'+path,import.meta.url),'utf8');
async function fixture(folder,workspace=false){
 const prefix=workspace?'examples/workspace/':'examples/';
 const [catalogText,requestText,contextText,stateText,eventsText]=await Promise.all([
  read(workspace?'examples/workspace/catalog.sop':'catalog/tools.sop'),
  ...['request.sop','context.sop','state.sop','events.sop'].map(name=>read(prefix+folder+'/'+name)),
 ]);
 return {catalogText,requestText,contextText,stateText,eventsText};
}
async function runFixture(folder,workspace=false){
 const input=await fixture(folder,workspace),simulation=(workspace?createWorkspaceSimulation:createSimulation)(input);
 const result=await runAgent({...input,invoke:simulation.invoke,executionId:'progress_'+folder,limits:{maxSteps:30}});
 assert.equal(result.status,'solved',result.detail);assert.deepEqual(validateProgress(result.progressText),[]);
 return {result,simulation};
}
function graph(result){
 const wires=parseSop(result.progressText).wires,byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
 const ofType=type=>wires.filter(wire=>wire.type===type);
 const pattern=reference=>Object.fromEntries(Object.entries(byId.get(reference.$ref)).filter(([key])=>!['id','type'].includes(key)));
 const supports=node=>ofType('agent.support').filter(row=>row.node.$ref===node.id.$ref).map(row=>byId.get(row.fact.$ref));
 const facts=ofType('agent.fact'),history=new Map(result.history.map(record=>[record.id,record]));
 for(const fact of facts){assert.ok(history.has(fact.name));assert.deepEqual(pattern(fact.pattern),history.get(fact.name).fact);}
 for(const support of ofType('agent.support'))assert.equal(byId.get(support.fact.$ref)?.type,'agent.fact');
 return {wires,byId,ofType,pattern,supports,facts,history};
}
function terminalWant(result,g,root){
 const last=g.ofType('agent.assessment').at(-1);assert.equal(last.status,'solved');
 const want=g.ofType('agent.obligation').find(row=>row.assessment.$ref===last.id.$ref&&row.source===root+'.want_1');
 assert.ok(want);assert.equal(want.state,'supported');
 const support=g.supports(want);assert.ok(support.length>0);
 for(const fact of support){assert.equal(fact.active,true);assert.ok(matchRecord(g.pattern(want.pattern),g.pattern(fact.pattern),new Map()));}
 assert.equal(result.assessments.at(-1).objective.ready,true);
 return want;
}

test('workspace progress exposes the rule proof before eligibility is known and closes the root with confirmed support',async()=>{
 const {result}=await runFixture('01_normal',true),g=graph(result);
 const firstEligibility=result.history.find(record=>record.fact.concept==='eligible');assert.ok(firstEligibility);
 const earlyRule=g.ofType('agent.proof').find(row=>row.kind==='rule'&&row.provider==='pro_eligibility'&&g.byId.get(row.assessment.$ref).beliefRevision<firstEligibility.revision);
 assert.ok(earlyRule,'A rule can explain the planned route before its head is confirmed');
 assert.equal(g.pattern(earlyRule.pattern).concept,'eligible');
 const inferences=g.ofType('agent.inference').filter(row=>row.rule==='pro_eligibility');assert.ok(inferences.length>0);
 for(const inference of inferences){
  const conclusion=g.byId.get(inference.conclusion.$ref),premises=g.supports(inference);
  assert.equal(conclusion.type,'agent.fact');assert.equal(conclusion.mode,'derived');assert.equal(g.pattern(conclusion.pattern).concept,'eligible');
  assert.deepEqual(premises.map(row=>g.pattern(row.pattern).concept).sort(),['subscription','workspace']);
  assert.ok(premises.every(row=>row.revision<conclusion.revision));
  assert.deepEqual(new Set(premises.map(row=>row.name)),new Set(g.history.get(conclusion.name).support));
 }
 terminalWant(result,g,'task');
});

test('an owner conflict invalidates the old eligibility and new proofs use the new account only after its observation',async()=>{
 const {result}=await runFixture('04_conflict',true),g=graph(result);
 const initialAccount=g.facts.find(row=>g.pattern(row.pattern).concept==='subscription'&&g.pattern(row.pattern).theme==='account-7');
 const newAccount=g.facts.find(row=>g.pattern(row.pattern).concept==='subscription'&&g.pattern(row.pattern).theme==='account-8');
 assert.ok(initialAccount&&newAccount);
 const conflictCall=result.calls.find(call=>call.handler==='workspace.activate'),accountCall=result.calls.find(call=>call.handler==='workspace.account.inspect'&&call.args.account==='account-8');
 assert.ok(accountCall.iteration>conflictCall.iteration);
 const observation=result.observations.find(row=>row.operation===accountCall.operation);
 assert.ok(parseObservation(observation.text).facts.some(fact=>fact.concept==='subscription'&&fact.theme==='account-8'));
 const oldEligibility=g.facts.filter(row=>g.pattern(row.pattern).concept==='eligible'&&g.supports(row).some(premise=>premise.id.$ref===initialAccount.id.$ref));
 assert.ok(oldEligibility.length>0);
 for(const row of oldEligibility){assert.equal(row.active,false);assert.ok(g.ofType('agent.change').some(change=>change.kind==='invalidated'&&change.fact.$ref===row.id.$ref&&change.iteration===conflictCall.iteration));}
 assert.ok(g.ofType('agent.change').some(change=>change.kind==='confirmed'&&change.fact.$ref===newAccount.id.$ref&&change.iteration===accountCall.iteration));
 const newProofs=g.ofType('agent.inference').filter(row=>g.supports(row).some(premise=>premise.id.$ref===newAccount.id.$ref));
 assert.ok(newProofs.length>0);
 for(const proof of newProofs){
  assert.ok(proof.iteration>=accountCall.iteration);
  const premises=g.supports(proof);assert.ok(!premises.some(row=>row.id.$ref===initialAccount.id.$ref));
  const resource=premises.find(row=>g.pattern(row.pattern).concept==='workspace');assert.equal(g.pattern(resource.pattern).possessor,'account-8');
 }
 terminalWant(result,g,'task');
});

test('nested query progress changes from unbound requirements to fixed values and a supported final root',async()=>{
 const {result,simulation}=await runFixture('11_csv_total_report'),g=graph(result);
 const first=g.ofType('agent.assessment')[0],last=g.ofType('agent.assessment').at(-1),obligations=g.ofType('agent.obligation');
 const initialRoot=obligations.find(row=>row.assessment.$ref===first.id.$ref&&row.source==='task.want_1');
 assert.equal(initialRoot.state,'unbound');assert.equal(initialRoot.pattern,undefined);
 const initialFormatted=obligations.find(row=>row.assessment.$ref===first.id.$ref&&row.source==='formatted');assert.equal(initialFormatted.state,'unbound');
 const finalTotal=obligations.find(row=>row.assessment.$ref===last.id.$ref&&row.source==='total'),finalFormatted=obligations.find(row=>row.assessment.$ref===last.id.$ref&&row.source==='formatted');
 assert.equal(finalTotal.state,'bound');assert.equal(finalTotal.value,17);assert.ok(g.supports(finalTotal).some(row=>g.pattern(row.pattern).concept==='total'&&g.pattern(row.pattern).quantity===17));
 assert.equal(finalFormatted.state,'bound');assert.equal(finalFormatted.value,'17');assert.ok(g.supports(finalFormatted).some(row=>g.pattern(row.pattern).concept==='formatted'&&g.pattern(row.pattern).property==='17'));
 const rootWant=terminalWant(result,g,'task');assert.equal(g.pattern(rootWant.pattern).theme,'/reports/total.txt');assert.equal(g.pattern(rootWant.pattern).property,'17');
 assert.equal(simulation.snapshot().files.find(file=>file.path==='/reports/total.txt').text,'17');
});

test('a completed dependency retains historical evidence while the terminal root is supported by the current state',async()=>{
 const input=await fixture('03_write_missing_directory'),original=parseSop(input.requestText).wires,dependency=original[0],destination=dependency.destination;
 const requestText=emitSemantic([{id:'cleanup',type:'semantic-goal.task',concept:'delete',agent:'assistant',theme:destination,depends:dependency.id},...original]);
 const simulation=createSimulation(input),result=await runAgent({...input,requestText,invoke:simulation.invoke,executionId:'progress_historical_dependency'});
 assert.equal(result.status,'solved',result.detail);assert.deepEqual(validateProgress(result.progressText),[]);
 const g=graph(result),last=g.ofType('agent.assessment').at(-1),obligations=g.ofType('agent.obligation');
 const finalDependency=obligations.find(row=>row.assessment.$ref===last.id.$ref&&row.source===dependency.id.$ref);
 const finalDependencyWant=obligations.find(row=>row.assessment.$ref===last.id.$ref&&row.source===dependency.id.$ref+'.want_1');
 assert.equal(finalDependency.state,'completed');assert.equal(finalDependencyWant.state,'completed');
 const historical=obligations.find(row=>row.source===dependency.id.$ref+'.want_1'&&row.state==='supported');assert.ok(historical);
 const historicalSupport=g.supports(historical);assert.ok(historicalSupport.length>0);assert.ok(historicalSupport.every(row=>!row.active));
 assert.ok(historicalSupport.some(row=>g.pattern(row.pattern).concept==='content'&&g.pattern(row.pattern).theme===destination));
 assert.equal(result.facts.some(fact=>fact.concept==='content'&&fact.theme===destination),false);
 terminalWant(result,g,'cleanup');assert.equal(simulation.snapshot().files.some(file=>file.path===destination),false);
 assert.equal(simulation.effects.filter(effect=>effect.handler==='fs.write').length,1);assert.equal(simulation.effects.filter(effect=>effect.handler==='fs.delete').length,1);
});
