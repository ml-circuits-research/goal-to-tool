import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {defaultTools, defaultToolByName, buildToolCatalog, registerToolDefinitions, cognitiveRequest, cognitiveResult, defaultToolSchemas} from '../tools/default/index.mjs';
import {loadCatalog, prepareCatalog, catalogSchemas} from '../lib/contracts.mjs';
import {loadToolBindings, bindingSchemas} from '../tools/tool-bindings.mjs';
import {parseSop, validateWires} from '../lib/sop.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {parseObservation} from '../lib/observations.mjs';
import {runAgent} from '../lib/engine.mjs';
import {runDefaultToolsDemo, defaultDemoSchemas, dependencyOrder} from '../scripts/default-tools-demo.mjs';

const compiled=buildToolCatalog(defaultTools), preparedCatalog=prepareCatalog(compiled.catalogText),
 catalogForReceipts=loadCatalog(compiled.catalogText);
let demonstration;
const demo=()=>demonstration??=runDefaultToolsDemo();

test('the public catalogue contains exactly 100 unique contracts, schemas and executable bindings',async()=>{
 assert.equal(defaultTools.length,100);assert.equal(defaultToolByName.size,100);
 const manifest=parseSop(compiled.manifestText).wires;
 assert.deepEqual(validateWires(manifest,defaultToolSchemas),[]);
 assert.equal(manifest.filter(w=>w.type==='default.capability').length,100);
 assert.deepEqual(validateWires(parseSop(compiled.catalogText).wires,catalogSchemas,{allowVariables:true}),[]);
 assert.deepEqual(validateWires(parseSop(compiled.bindingText).wires,bindingSchemas),[]);
 const catalog=loadCatalog(compiled.catalogText),bindings=loadToolBindings(compiled.bindingText,{catalog});
 assert.equal(catalog.tools.length,100);assert.equal(bindings.count,100);
 assert.ok(bindings.entries.every(row=>row.result==='sop'));
 for(const def of defaultTools) {
  assert.ok(def.description&&def.semantics&&def.limits,def.name);
  assert.ok(def.sample.input&&typeof def.sample.input==='object',def.name);
  assert.equal(dependencyOrder(def.name).at(-1),def.name);
 }
 const registered=registerToolDefinitions(defaultTools,{compiled});
 assert.equal(registered.inspection.status,'ready');assert.equal(registered.inspection.ready,100);
 assert.deepEqual(registered.inspection.issues,[]);
});

test('the checked-in SOP catalogue matches the descriptions that are actually executed',async()=>{
 const expected={tools:compiled.catalogText,bindings:compiled.bindingText,interpretation:compiled.interpretationText,knowledge:compiled.knowledgeText,manifest:compiled.manifestText,schema:compiled.schemaText};
 for(const [name,text]of Object.entries(expected))assert.equal(await readFile(new URL('../catalog/default/'+name+'.sop',import.meta.url),'utf8'),text,'Regenerate catalog/default/'+name+'.sop');
});

test('all 100 fixtures execute through the same complete symbolic catalogue',async t=>{
 const result=await demo();
 assert.equal(result.cases.length,100);assert.equal(result.passed,100);assert.equal(result.failed,0);
 assert.equal(result.calls,131);assert.ok(result.invariants.every(item=>item.passed));
 for(const item of result.cases)await t.test(item.name,()=>{
  assert.deepEqual(item.issues,[]);assert.equal(item.run.status,'solved');
  assert.equal(item.result.status,'ok');assert.equal(item.result.complete,true);
  assert.deepEqual(item.run.calls.map(call=>call.tool),item.expectedCalls);
  assert.equal(item.registeredCalls.length,item.run.calls.length);
  assert.equal(checkSemanticGoal(item.requestText).ok,true);
  assert.ok(item.run.observations.length>0);
  for(const plan of item.run.plans)assert.ok(parseSop(plan.text).wires.some(w=>w.type==='agent.call'));
  for(const observation of item.run.observations){
   const checked=checkSemanticGoal(observation.text,{mode:'circuit'});
   assert.equal(checked.ok,true);
   assert.equal(checked.wires[0].attrs.concept,'tool-result');
   const decoded=parseObservation(observation.text,{catalog:catalogForReceipts,operation:observation.operation,tool:observation.tool});
   assert.ok(decoded.facts.some(fact=>fact.concept==='cognition-result'&&fact.tool===observation.tool));
  }
 });
});

test('composition passes confirmed provider values across three real execution boundaries',async()=>{
 const result=await demo(),horn=result.cases.find(item=>item.name==='logic.horn.explain'),csp=result.cases.find(item=>item.name==='csp.solve'),abduction=result.cases.find(item=>item.name==='logic.abduction.rank');
 assert.deepEqual(horn.run.calls.map(call=>call.tool),['logic.horn.normalize','logic.horn.forward','logic.horn.explain']);
 assert.deepEqual(horn.result.value.proof.map(step=>step.literal),['sensor','warm','alert']);
 assert.deepEqual(csp.run.calls.map(call=>call.tool),['csp.normalize','csp.ac3','csp.solve']);
 assert.deepEqual(csp.result.value.assignment,{a:1,b:2,c:3});
 assert.deepEqual(abduction.run.calls.map(call=>call.tool),['logic.abduction.enumerate','logic.abduction.minimal','logic.abduction.rank']);
 assert.equal(abduction.result.epistemic,'hypothesis');
 assert.deepEqual(abduction.result.value.ranked[0],{assumptions:['sprinkler'],cost:1});
});

test('an answer about partial work can complete while the underlying problem stays unsolved',async()=>{
 const result=await demo(),item=result.cases.find(row=>row.name==='answer.progress-cnl');
 const search=cognitiveResult(item.run,'guidance.frontier-step');
 assert.equal(search.status,'partial');assert.equal(search.complete,false);assert.equal(search.value.solved,false);
 assert.equal(item.run.status,'solved');assert.equal(item.result.epistemic,'summary');
 assert.equal(item.result.value.goalEstablished,false);assert.equal(item.result.value.continuationAvailable,true);
 assert.match(item.result.value.text,/goal is not established/i);
});

test('the neural ranking and feedback cases use the trained model and a real event collector',async()=>{
 const result=await demo(),ranked=result.cases.find(item=>item.name==='intuition-relevance'),feedback=result.cases.find(item=>item.name==='intuition.feedback-record');
 assert.equal(ranked.result.epistemic,'candidate');assert.equal(ranked.result.value.retrievalComplete,false);
 assert.equal(ranked.result.value.ranked.length,2);assert.equal(ranked.result.value.examined,3);
 assert.equal(typeof ranked.result.value.modelId,'string');assert.ok(ranked.result.value.modelId.length>0);
 assert.equal(feedback.result.value.recorded,true);assert.equal(feedback.result.value.episodeId,'sample_episode');
 assert.equal(feedback.result.value.labelsAdded,0,'Unresolved collection must not invent labels');
});

test('integration verification reports are ordinary schema-checked SOP data',async()=>{
 const result=await demo(),schemas={...defaultToolSchemas,...defaultDemoSchemas};
 assert.deepEqual(validateWires(parseSop(result.summaryText).wires,schemas),[]);
 assert.deepEqual(validateWires(parseSop(result.verificationText).wires,schemas),[]);
 const rows=parseSop(result.verificationText).wires.filter(w=>w.type==='default-demo.execution');
 assert.equal(rows.length,100);assert.ok(rows.every(row=>row.passed&&row.engineStatus==='solved'&&row.resultStatus==='ok'));
 assert.ok(parseSop(result.schemaText).wires.length>0);
});

test('ill-typed or missing native arguments do not reach an implementation',async()=>{
 const registered=registerToolDefinitions(defaultTools,{compiled});
 for(const input of ['not-a-record',{a:'eighty-four',b:30},{a:84},{a:84,b:0.5}]) {
  const run=await runAgent({catalogText:compiled.catalogText,preparedCatalog,requestText:cognitiveRequest('math.integer.gcd',input),invoke:registered.invoke,executionId:'malformed_'+registered.calls.length+'_'+(typeof input==='string'?'record':String(Object.keys(input).length)+'_'+String(input.b))});
  assert.notEqual(run.status,'solved');assert.equal(run.calls.length,0);assert.equal(cognitiveResult(run,'math.integer.gcd'),null);
 }
 assert.equal(registered.calls.length,0);
});

test('a structurally valid but semantically invalid expression remains an observed failure',async()=>{
 const registered=registerToolDefinitions(defaultTools,{compiled});
 const run=await runAgent({catalogText:compiled.catalogText,preparedCatalog,requestText:cognitiveRequest('math.rational.evaluate',{expression:{op:'execute-arbitrary-code',args:[1,2]}}),invoke:registered.invoke,executionId:'invalid_arithmetic'});
 const result=cognitiveResult(run,'math.rational.evaluate');
 assert.equal(run.calls.length,1);assert.notEqual(run.status,'solved');assert.equal(result.status,'invalid');assert.equal(result.complete,false);
});

test('a partial proof computation cannot establish the complete-result goal',async()=>{
 const registered=registerToolDefinitions(defaultTools,{compiled}),input={...defaultToolByName.get('logic.horn.forward').sample.input,maxWork:1};
 const run=await runAgent({catalogText:compiled.catalogText,preparedCatalog,requestText:cognitiveRequest('logic.horn.forward',input),invoke:registered.invoke,executionId:'partial_horn'});
 const result=cognitiveResult(run,'logic.horn.forward');
 assert.notEqual(run.status,'solved');assert.equal(result.status,'partial');assert.equal(result.complete,false);
 assert.deepEqual(result.value.closure,['sensor']);assert.deepEqual(run.calls.map(call=>call.tool),['logic.horn.normalize','logic.horn.forward']);
});
