import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runAgent} from '../src/engine.mjs';
import {loadCatalog} from '../src/contracts.mjs';
import {parseSop} from '../src/sop.mjs';
import {emitSemantic,createValueWriter,decodeValueReference} from '../src/values.mjs';
import {makeObservation} from '../src/observations.mjs';
import {serializeNativeFacts,makeNativeObservation} from '../src/native-facts.mjs';
import {compileRequest,nextObjective} from '../src/goals.mjs';
import {createBeliefState} from '../src/state.mjs';
import {actualNeeds} from '../src/execution-protocol.mjs';
import {planGlobal} from '../src/global-planner.mjs';
import {diagnoseRequest,validateDiagnostics} from '../src/diagnostics.mjs';
import {createMemoryJournal} from '../src/checkpoint.mjs';
import {createDialogue} from '../src/dialogue.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';

const catalogText=`
@Positive type.spec name="Positive" kind="scalar" base="integer" minimum=1
@input fact.spec concept="input" mode="state"
@input_key fact.key fact=$input role="theme" order=1
@input_theme fact.slot fact=$input role="theme" datatype="string" required=true
@input_quantity fact.slot fact=$input role="quantity" datatype="integer" required=true
@done fact.spec concept="done" mode="state"
@done_key fact.key fact=$done role="theme" order=1
@done_theme fact.slot fact=$done role="theme" datatype="string" required=true
@intent goal.intent concept="process"
@want goal.want intent=$intent order=1 pattern=$pdone
@pdone sg.pattern concept="done" theme=?theme
@tool tool.spec name="process" handler="process" kind="write" cost=1 retries=0 idempotent=true
@tool_arg tool.param tool=$tool name="item" variable=?theme datatype="string" required=true
@tool_local tool.local tool=$tool variable=?positive datatype="Positive"
@pin sg.pattern concept="input" theme=?theme quantity=?positive
@need tool.need tool=$tool order=1 pattern=$pin
@provide tool.provide tool=$tool pattern=$pdone
@outcome tool.outcome tool=$tool name="ok" action="continue" applied="yes"
@seen tool.observe outcome=$outcome pattern=$pdone required=true
@transition tool.transition tool=$tool outcome="ok" complete=true
@effect tool.effect transition=$transition action="add" pattern=$pdone
`;
const requestText='@task semantic-goal.task concept="process" agent=assistant theme="x"\n';
const context=quantity=>emitSemantic([{id:'input',type:'semantic-goal.info',concept:'input',theme:'x',quantity}]);
const invoke=({tool,args,operation})=>makeObservation({tool:tool.name,operation,outcome:'ok',facts:[{concept:'done',theme:args.item}]});

test('local refinement blocks a write before invocation and explains its violated binding',async()=>{
 let calls=0;
 const run=await runAgent({catalogText,requestText,contextText:context(-1),invoke:call=>{calls++;return invoke(call);}});
 assert.equal(run.status,'blocked');assert.equal(calls,0);
 assert.ok(run.diagnosis.issues.some(i=>i.kind==='local_type'));
 assert.match(run.cnlText,/Positive/);assert.deepEqual(validateDiagnostics(run.diagnosticText),[]);
});

test('local refinement is also enforced by global planning',()=>{
 const catalog=loadCatalog(catalogText),state=createBeliefState(catalog,[{concept:'input',theme:'x',quantity:-1}]);
 const plan=planGlobal({catalog,state,goals:[{concept:'done',theme:'x'}]});
 assert.equal(plan.status,'blocked');assert.deepEqual(plan.nodes,[]);
});

test('precondition witness search continues after a local type mismatch',()=>{
 const catalog=loadCatalog(catalogText),tool=catalog.tools[0];
 const candidates=[{id:'bad',fact:{concept:'input',polarity:'positive',theme:'x',quantity:-1}},{id:'good',fact:{concept:'input',polarity:'positive',theme:'x',quantity:2}}];
 const needs=actualNeeds(tool,{item:'x'},{candidates:()=>candidates});
 assert.deepEqual(needs.support,['good']);assert.equal(needs.bindings.get('positive'),2);
});

test('a compatible local witness reaches the actual tool',async()=>{
 const run=await runAgent({catalogText,requestText,contextText:context(2),invoke});
 assert.equal(run.status,'solved',run.detail);assert.equal(run.steps,1);assert.deepEqual(validateDiagnostics(run.diagnosticText),[]);
});

test('literal asked is content while the asked atom selects a result slot',()=>{
 const text=`
@resource fact.spec concept="resource" mode="state"
@name fact.slot fact=$resource role="name" datatype="string" required=true
@location fact.slot fact=$resource role="location" datatype="string" required=true
@key fact.key fact=$resource role="name" order=1
@intent goal.intent concept="locate"
@p kb.pattern concept="resource" location=?theme
@want goal.want intent=$intent order=1 pattern=$p
`;
 const source='@task semantic-goal.task concept="locate" agent=assistant theme=$q\n@q semantic-goal.query concept="resource" name="asked" location=asked\n';
 const catalog=loadCatalog(text),state=createBeliefState(catalog,[{concept:'resource',name:'asked',location:'/correct'}]);
 assert.equal(nextObjective(compileRequest(source,catalog),catalog,state).ready,true);
 const roundtrip=emitSemantic(parseSop(source).wires,{sourceText:source});
 assert.match(roundtrip,/name="asked" location=asked/);
 assert.equal(nextObjective(compileRequest(roundtrip,catalog),catalog,state).ready,true);
});

test('literal writer preserves reserved content when later embedded in a query',()=>{
 const writer=createValueWriter('literal');
 for(const word of ['asked','user','assistant']){
  const value=writer.lower('theme',word);
  assert.equal(typeof value,'object');
  assert.equal(decodeValueReference(value,parseSop(emitSemantic(writer.wires)).wires).value,word);
 }
});

test('property="asked" stays a literal filter; a non-atom slot needs an explicit return binding',()=>{
 const catalog=loadCatalog(catalogText+'\n@inp_property fact.slot fact=$input role="property" datatype="string" required=false\n@input_binding query.binding concept="input" role="quantity"\n');
 const source='@task semantic-goal.task concept="process" agent=assistant theme=$q\n@q semantic-goal.query concept="input" property="asked" theme=asked\n';
 const objective=nextObjective(compileRequest(source,catalog),catalog,createBeliefState(catalog,[{concept:'input',theme:'asked',quantity:1,property:'asked'}]));
 assert.equal(objective.goal.theme,'asked');
});

test('independent executions generate different operation identities',async()=>{
 const first=await runAgent({catalogText,requestText,contextText:context(1),invoke});
 const second=await runAgent({catalogText,requestText,contextText:context(1),invoke});
 assert.equal(first.status,'solved');assert.equal(second.status,'solved');
 assert.notEqual(first.executionId,second.executionId);assert.notEqual(first.calls[0].operation,second.calls[0].operation);
});

test('a journal requires an explicit stable execution identity before any tool call',async()=>{
 let calls=0;
 const run=await runAgent({catalogText,requestText,contextText:context(1),journal:createMemoryJournal(),invoke:()=>{calls++;}});
 assert.equal(run.status,'invalid_input');assert.match(run.detail,/explicit stable executionId/);assert.equal(calls,0);
});

test('invalid coding-agent catalog produces a structured zero-call diagnostic',async()=>{
 const run=await runAgent({catalogText:'@bad tool.spec name="incomplete"\n',requestText,invoke:()=>{throw Error('must not call');}});
 assert.equal(run.status,'invalid_catalog');assert.equal(run.steps,0);assert.deepEqual(validateDiagnostics(run.diagnosticText),[]);
});

test('missing task argument returns a typed issue and useful CNL question target',async()=>{
 const run=await runAgent({catalogText,requestText:'@task semantic-goal.task concept="process" agent=assistant\n',invoke});
 assert.equal(run.status,'needs_input');assert.deepEqual(run.failure,{kind:'missing_role',wire:'task',concept:'process',role:'theme'});
 assert.match(run.cnlText,/Supply role theme/);
});

test('a missing procedure is a branch gap with its concrete model, not fictional success',async()=>{
 const text=await readFile(new URL('../examples/knowledge-authoring/catalog.sop',import.meta.url),'utf8');
 const catalog=loadCatalog(text),domainContextText=serializeNativeFacts([{concept:'equipment',equipmentId:'X',modelId:'UNKNOWN',condition:'service-needed'}],{catalog});
 const run=await runAgent({catalogText:text,requestText:'@task semantic-goal.task concept="quote-service" agent=assistant theme="X"\n',domainContextText,invoke:()=>{throw Error('must not call');}});
 assert.equal(run.status,'blocked');assert.equal(run.steps,0);
 assert.ok(run.diagnosis.issues.some(i=>i.kind==='missing_premise'&&i.pattern?.concept==='procedure'&&i.pattern.modelId==='UNKNOWN'));
 assert.match(run.cnlText,/attempted branch/);assert.deepEqual(validateDiagnostics(run.diagnosticText),[]);
});

test('policy rejection is reported without proposing to relax the policy',async()=>{
 const text=catalogText+'\n@deny policy.forbid tool=$tool purpose="task"\n';
 const reactive='@task semantic-goal.task concept="process" agent=assistant theme="x" given=$mode\n@mode semantic-goal.preference concept="planning" property="mode" theme="reactive"\n';
 const run=await runAgent({catalogText:text,requestText:reactive,contextText:context(1),invoke});
 assert.equal(run.status,'blocked');assert.equal(run.steps,0);
 assert.ok(run.diagnosis.issues.some(i=>i.kind==='forbidden_tool'&&i.policies.includes('deny')));
 assert.doesNotMatch(run.cnlText,/remove.*policy|ignore.*policy/i);
});

test('diagnostics distinguish a search budget from an exhausted active search',async()=>{
 const run=await runAgent({catalogText,requestText,contextText:context(1),invoke,limits:{planner:{maxExpansions:1}}});
 assert.equal(run.status,'budget');assert.equal(run.diagnosis.complete,false);assert.match(run.cnlText,/does not prove/);
});

test('standalone diagnostic probe never invokes a tool and includes an explicit scope',()=>{
 const result=diagnoseRequest({catalogText,requestText,contextText:context(1)});
 assert.equal(result.status,'planned');assert.match(result.cnlText,/No tool was called/);
 assert.deepEqual(validateDiagnostics(result.diagnosticText),[]);
});

test('reserved canonical port names fail at authoring time',()=>{
 assert.throws(()=>loadCatalog(catalogText.replace('name="item" variable=?theme','name="__proto__" variable=?theme')),/Reserved tool port name/);
});

test('an unregistered cheaper tool is excluded before planning so a registered alternative can run',async()=>{
 const text=catalogText+`
@alternate tool.spec name="alternate" handler="alternate" kind="write" cost=2 retries=0 idempotent=true
@alternate_arg tool.param tool=$alternate name="item" variable=?theme datatype="string" required=true
@alternate_local tool.local tool=$alternate variable=?positive datatype="Positive"
@alternate_need tool.need tool=$alternate order=1 pattern=$pin
@alternate_provide tool.provide tool=$alternate pattern=$pdone
@alternate_outcome tool.outcome tool=$alternate name="ok" action="continue" applied="yes"
@alternate_seen tool.observe outcome=$alternate_outcome pattern=$pdone required=true
`;
 const callback=call=>invoke(call);
 callback.availability=[{tool:'process',available:false,reason:'No function registered'},{tool:'alternate',available:true,reason:'Registered'}];
 const run=await runAgent({catalogText:text,requestText,contextText:context(1),invoke:callback});
 assert.equal(run.status,'solved',run.detail);assert.deepEqual(run.calls.map(c=>c.tool),['alternate']);
});

test('unavailable bindings produce no invocation and remain distinct from missing facts',async()=>{
 const callback=()=>{throw Error('must not call');};callback.availability=[{tool:'process',available:false,reason:'No function registered'}];
 const run=await runAgent({catalogText,requestText,contextText:context(1),invoke:callback});
 assert.equal(run.status,'blocked');assert.equal(run.steps,0);
 assert.ok(run.diagnosis.issues.some(i=>i.kind==='adapter_unavailable'));assert.match(run.cnlText,/No function registered/);
});

test('host cost cap survives the declarative preference and is checked before invocation',async()=>{
 const run=await runAgent({catalogText,requestText,contextText:context(1),invoke,limits:{maxCost:0}});
 assert.equal(run.status,'budget');assert.equal(run.steps,0);assert.equal(run.spentCost,0);
});

test('a partially completed request explains supported goals and the remaining branch gap',async()=>{
 const text=catalogText+`
@second fact.spec concept="second" mode="receipt"
@second_theme fact.slot fact=$second role="theme" datatype="string" required=true
@second_pattern kb.pattern concept="second" theme=?theme
@second_want goal.want intent=$intent order=2 pattern=$second_pattern
`;
 const reactive='@task semantic-goal.task concept="process" agent=assistant theme="x" given=$mode\n@mode semantic-goal.preference concept="planning" property="mode" theme="reactive"\n';
 const run=await runAgent({catalogText:text,requestText:reactive,contextText:context(1),invoke});
 assert.equal(run.status,'blocked');assert.equal(run.steps,1);
 assert.ok(run.diagnosis.achievements.some(a=>a.kind==='want'&&a.concept==='done'));
 assert.ok(run.diagnosis.issues.some(i=>i.kind==='missing_premise'&&i.pattern.concept==='second'));
 assert.match(run.cnlText,/Supported now: done/);assert.deepEqual(validateDiagnostics(run.diagnosticText),[]);
});

test('semantic info and queries use the same declared native role projection',async()=>{
 const text=`
@equipment fact.spec concept="equipment" mode="state"
@equipment_id fact.slot fact=$equipment role="equipmentId" datatype="string" required=true
@equipment_model fact.slot fact=$equipment role="modelId" datatype="string" required=true
@equipment_key fact.key fact=$equipment role="equipmentId" order=1
@project_id query.role concept="equipment" semantic="theme" field="equipmentId"
@project_model query.role concept="equipment" semantic="instrument" field="modelId"
@value query.binding concept="equipment" role="equipmentId"
@inspect goal.intent concept="inspect"
@present kb.pattern concept="equipment" equipmentId=?theme
@want goal.want intent=$inspect order=1 pattern=$present
`;
 const contextText='@asset semantic-goal.info concept="equipment" theme="E-1" instrument="M-1"\n';
 const request='@task semantic-goal.task concept="inspect" agent=assistant theme=$asset given=$asset\n'+contextText;
 const run=await runAgent({catalogText:text,requestText:request,invoke:()=>{throw Error('must not call');}});
 assert.equal(run.status,'solved',run.detail);assert.equal(run.steps,0);assert.equal(run.facts[0].equipmentId,'E-1');
 const queried=await runAgent({catalogText:text,requestText:'@task semantic-goal.task concept="inspect" agent=assistant theme=$q\n@q semantic-goal.query concept="equipment" theme=asked instrument="M-1"\n',contextText,invoke:()=>{throw Error('must not call');}});
 assert.equal(queried.status,'solved',queried.detail);
});

test('state export remains available for summary reports and cannot mutate executive state',async()=>{
 let captured;
 const request='@task semantic-goal.task concept="process" agent=assistant theme="x" given=$summary\n@summary semantic-goal.preference concept="execution" property="report" theme="summary"\n';
 const run=await runAgent({catalogText,requestText:request,contextText:context(1),invoke,onState:snapshot=>{captured=structuredClone(snapshot);snapshot.records.length=0;}});
 assert.equal(run.status,'solved');assert.deepEqual(run.history,[]);assert.ok(captured.records.some(r=>r.active&&r.fact.concept==='done'));
 assert.equal(run.metrics.state.active,2);
});

test('role-order repair preserves given user assertions for subsequent turns',async()=>{
 const [text,interpretationText]=await Promise.all(['catalog.sop','interpretation.sop'].map(name=>readFile(new URL('../examples/dialogue/'+name,import.meta.url),'utf8')));
 const fixture=createDialogueFixture(loadCatalog(text)),session=createDialogue({catalogText:text,interpretationText,invoke:fixture.invoke,sessionId:'order_given_memory',contextText:'@m semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n'});
 const first=await session.submit({requestText:'@g semantic-goal.task theme="target.txt" agent=assistant concept="count-words" given=$f\n@f semantic-goal.info concept="file" name="target" theme="target.txt" topic="one"\n'});
 assert.equal(first.status,'solved');assert.match(session.context.domainContextText,/path="target.txt"/);
 const second=await session.submit({requestText:'@g semantic-goal.task concept="count-words" agent=assistant theme="target.txt"\n'});
 assert.equal(second.status,'solved',second.cnlText);assert.equal(fixture.calls.length,4);
});

test('reinterpretation cannot resurrect the last premise invalidated by an observed write',async()=>{
 const [source,metadata]=await Promise.all(['catalog.sop','interpretation.sop'].map(name=>readFile(new URL('../examples/dialogue/'+name,import.meta.url),'utf8')));
 const text=source.replace('@copy_seen tool.observe outcome=$copy_ok pattern=$copy_receipt required=true','@copy_seen tool.observe outcome=$copy_ok pattern=$copy_receipt required=false').replace('@copy_file_seen tool.observe outcome=$copy_ok pattern=$copy_new_file required=true','@copy_file_seen tool.observe outcome=$copy_ok pattern=$copy_new_file required=false')+'\n@source_pattern kb.pattern concept="file" path=?path\n@invalidate tool.invalidate outcome=$copy_ok pattern=$source_pattern\n@again goal.intent concept="copy-file-again"\n@again_want goal.want intent=$again order=1 pattern=$copy_wanted\n';
 const interpretationText=metadata+'\n@reinterpret interpretation.alias kind="task" from="copy-file" to="copy-file-again" equivalent=false reason="Explicit alternate request"\n';
 const catalog=loadCatalog(text);let writes=0;
 const session=createDialogue({catalogText:text,interpretationText,sessionId:'empty_repair',domainContextText:'@s kb.fact concept="file" path="source.txt" label="source" content="one"\n',invoke:call=>{writes++;return makeNativeObservation({operation:call.operation,tool:call.tool.name,outcome:'ok',facts:[],catalog});}});
 const first=await session.submit({requestText:'@g semantic-goal.task concept="copy-file" agent=assistant theme="source.txt" destination="out.txt"\n'});
 assert.equal(writes,1);assert.equal(session.context.domainContextText,'');
 assert.notEqual(first.question?.choices[0]?.probe,'planned');
 if(first.question){const second=await session.reply({questionId:first.question.id,choice:1});assert.notEqual(second.status,'solved');}
 assert.equal(writes,1,'the invalidated source must not support a second write');
});

test('state observers distinguish initialization failure from an initialized empty state',async()=>{
 let init;
 const failed=await runAgent({catalogText,requestText:'@g semantic-goal.task concept="unknown" agent=assistant\n',invoke,onState:(_snapshot,metadata)=>{init=metadata.initialized;}});
 assert.equal(failed.status,'no_capability');assert.equal(init,false);
 const blocked=await runAgent({catalogText,requestText,invoke,onState:(snapshot,metadata)=>{init=metadata.initialized;assert.deepEqual(snapshot.records,[]);}});
 assert.equal(blocked.status,'blocked');assert.equal(init,true);
});

test('partial initialization is not persisted as an executable checkpoint',async()=>{
 const journal=createMemoryJournal(),executionId='invalid_initialization';let init;
 const run=await runAgent({catalogText,requestText,invoke,journal,executionId,domainContextText:'@bad kb.fact concept="unknown" name="x"\n',onState:(_snapshot,metadata)=>{init=metadata.initialized;}});
 assert.equal(run.status,'invalid_input');assert.equal(init,false);assert.equal(run.checkpointGeneration,0);assert.equal(await journal.load(executionId),null);
});
