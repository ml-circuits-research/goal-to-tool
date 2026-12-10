/** Independent regressions for the v7 host, guidance, persistence and slice boundary. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {frontierStep,informationGain} from '../src/default-tools/guidance.mjs';
import {createThinkingSession} from '../src/thinking-session.mjs';
import {defaultTools,buildToolCatalog,registerToolDefinitions,cognitiveRequest,cognitiveResult} from '../src/default-tools/index.mjs';
import {prepareCatalog,instantiatePreparedCatalog} from '../src/contracts.mjs';
import {runAgent} from '../src/engine.mjs';
import {createMemoryJournal} from '../src/checkpoint.mjs';
import {createVerifiedFeedbackRecorder} from '../src/intuition-feedback.mjs';
import {parseSop,serializeCircuit} from '../src/sop.mjs';
import {readFile} from 'node:fs/promises';
import {loadCatalog} from '../src/contracts.mjs';
import {createBeliefState} from '../src/state.mjs';
import {parseContext} from '../src/observations.mjs';
import {planNext} from '../src/planner.mjs';
import {planGlobal} from '../src/global-planner.mjs';

const searchDefinitions=defaultTools.filter(tool=>['guidance.frontier-step','answer.progress-cnl'].includes(tool.name));
const searchCatalog=buildToolCatalog(searchDefinitions);
const graph={nodes:['a','b','c','d','e'],edges:[{from:'a',to:'b'},{from:'b',to:'c'},{from:'c',to:'d'},{from:'d',to:'e'}],start:'a',goal:'e',expansions:1};
const createSearch=options=>createThinkingSession({definitions:searchDefinitions,compiled:searchCatalog,...options});
function changeHeader(text,change){const wires=parseSop(text).wires;change(wires.find(wire=>wire.type==='thinking.session'));return serializeCircuit(wires);}
const result=(value,summary='The declared computation is complete.')=>({status:'ok',complete:true,epistemic:'observed',value,evidence:[],summary});
const definition=(name,run,kind='pure')=>({name,family:'review-extension',description:'A deterministic test extension.',inputFields:[],kind,idempotent:true,run,sample:{input:{}},semantics:'Return the actual observed host result.',limits:'One bounded operation.'});

test('information gain rejects duplicate membership within one answer partition',()=>{
 const hypotheses=[{id:'a',weight:1},{id:'b',weight:1}];
 for(const answers of [[{ids:['a','a','b']}],[{ids:['a']},{ids:['a','b']}],[{ids:['a']}]]){
  const output=informationGain({hypotheses,questions:[{id:'q',answers}]});assert.equal(output.status,'invalid');assert.equal(output.complete,false);
 }
 const checked=informationGain({hypotheses,questions:[{id:'q',answers:[{ids:['a']},{ids:['b']}]}]});
 assert.equal(checked.status,'ok');assert.equal(checked.value.ranked[0].gainBits,1);
 const overflow=informationGain({hypotheses:[{id:'a',weight:1e308},{id:'b',weight:1e308}],questions:[]});assert.equal(overflow.status,'invalid');
});

test('a bounded frontier containing parallel edges can replay its own path certificate',()=>{
 const input={nodes:['a','b'],edges:[{from:'a',to:'b',cost:2},{from:'a',to:'b',cost:1}],start:'a',goal:'b',expansions:1,maxFrontier:1};
 const first=frontierStep(input,{monotonicClock:()=>0});assert.equal(first.status,'partial');assert.equal(first.value.frontier.open.length,1);
 const resumed=frontierStep({...input,frontier:first.value.frontier},{monotonicClock:()=>0});
 assert.equal(resumed.status,'ok',resumed.summary);assert.equal(resumed.value.solved,true);assert.deepEqual(resumed.value.path,['a','b']);assert.equal(resumed.value.cost,1);
 assert.equal(resumed.value.optimal,false,'A checked path does not promote bounded search into an optimality proof');
});

test('SOP restart preserves the most recently selected task rather than the last created task',async()=>{
 const session=createSearch({sessionId:'review_active'});
 const first=await session.submit({requestText:cognitiveRequest('answer.progress-cnl',graph)});
 const second=await session.submit({requestText:cognitiveRequest('answer.progress-cnl',graph)});
 await session.continueSearch({taskId:first.taskId});
 const restored=createSearch({sessionId:'review_active',snapshotText:session.exportText()});
 const continued=await restored.submitText('Continue.');
 assert.equal(continued.taskId,first.taskId);assert.equal(continued.work.totalExpanded,3);
 assert.equal(restored.jobs.find(job=>job.id===second.taskId).totalExpanded,1);
});

test('inconsistent retained identities are rejected atomically before a new task can overwrite them',async()=>{
 const session=createSearch({sessionId:'review_identity'});await session.submit({requestText:cognitiveRequest('answer.progress-cnl',graph)});
 const text=session.exportText(),restored=createSearch({sessionId:'review_identity'});
 assert.throws(()=>restored.restoreText(changeHeader(text,header=>{header.sequence=0;})),/identity sequence/);
 assert.equal(restored.jobs.length,0);assert.equal(restored.history.length,0);
 assert.throws(()=>restored.restoreText(changeHeader(text,header=>{header.lastJob='work_999';})),/active retained task/);
 restored.restoreText(text);const second=await restored.submit({requestText:cognitiveRequest('answer.progress-cnl',graph)});
 assert.equal(second.taskId,'work_2');assert.deepEqual(restored.jobs.map(job=>job.id),['work_1','work_2']);
 const legacy=changeHeader(text,header=>{delete header.lastJob;});
 assert.equal(createSearch({sessionId:'review_identity',snapshotText:legacy}).jobs.length,1);
});

test('hosts can add an executable description without modifying the factory, and history excludes the running request',async()=>{
 const custom=definition('host.archived-count',(_input,context)=>result({archived:context.history().length}));
 const session=createThinkingSession({sessionId:'review_extension',definitions:[custom]});
 const first=await session.submit({requestText:cognitiveRequest(custom.name,{})});assert.equal(first.status,'solved');assert.equal(first.observation.value.archived,0);
 const second=await session.submit({requestText:cognitiveRequest(custom.name,{})});assert.equal(second.status,'solved');assert.equal(second.observation.value.archived,1);
 assert.equal(session.history.length,2);assert.equal(session.registered.inspection.ready,1);
});

test('prepared catalogs isolate mutable metadata and reject another source identity',()=>{
 const compiled=buildToolCatalog([definition('host.echo',()=>result({}))]),prepared=prepareCatalog(compiled.catalogText);
 const first=instantiatePreparedCatalog(prepared,compiled.catalogText);first.tools[0].name='tampered';first.types.clear();first.facts.clear();
 const second=instantiatePreparedCatalog(prepared,compiled.catalogText);assert.equal(second.tools[0].name,'host.echo');assert.ok(second.types.size>0);assert.ok(second.facts.size>0);
 assert.throws(()=>instantiatePreparedCatalog(prepared,compiled.catalogText+'\n'),/identity/);
});

test('cooperative stopping leaves regression and global search incomplete without changing actual beliefs',async()=>{
 const base=new URL('../examples/global/',import.meta.url),catalog=loadCatalog(await readFile(new URL('catalog.sop',base),'utf8'));
 const state=createBeliefState(catalog,parseContext(await readFile(new URL('context.sop',base),'utf8'))),before=state.exportSnapshot();
 const goals=[{concept:'service',theme:'api',property:'running'},{concept:'database',theme:'db',property:'migrated'}];
 const local=planNext({catalog,state,goal:goals[0],shouldStop:()=>true}),global=planGlobal({catalog,state,goals,shouldStop:()=>true});
 for(const output of [local,global]){assert.equal(output.status,'budget');assert.equal(output.complete,false);assert.deepEqual(output.nodes,[]);}
 assert.deepEqual(state.exportSnapshot(),before);
});

test('deadline expiry in callbacks releases an unsent operation without charging or calling it',async()=>{
 let time=0,nativeCalls=0;
 const tool=definition('host.count',()=>{nativeCalls++;return result({count:nativeCalls});}),compiled=buildToolCatalog([tool]),registered=registerToolDefinitions([tool],{compiled}),journal=createMemoryJournal();
 const options={catalogText:compiled.catalogText,requestText:cognitiveRequest(tool.name,{}),invoke:registered.invoke,journal,executionId:'review_unsent',limits:{timeBudgetMs:10},monotonicClock:()=>time};
 const first=await runAgent({...options,onEvent:event=>{if(event.kind==='invoked')time=100;}});
 assert.equal(first.status,'budget');assert.equal(nativeCalls,0);assert.equal(first.calls.length,0);assert.equal(first.steps,0);assert.equal(first.spentCost,0);assert.match(first.traceText,/invocation_deferred/);
 time=0;const resumed=await runAgent({...options,resume:'require'});
 assert.equal(resumed.status,'solved');assert.equal(nativeCalls,1);assert.equal(resumed.steps,1);assert.equal(resumed.spentCost,1);assert.equal(resumed.calls[0].operation,'review_unsent_operation_1');
});

test('deadline expiry during durable intent persistence also prevents dispatch',async()=>{
 let time=0,nativeCalls=0,expire=true;const storage=createMemoryJournal();
 const journal={...storage,async save(...args){const saved=await storage.save(...args);if(expire)time=100;return saved;}};
 const tool=definition('host.store-count',()=>{nativeCalls++;return result({count:nativeCalls});}),compiled=buildToolCatalog([tool]),registered=registerToolDefinitions([tool],{compiled});
 const options={catalogText:compiled.catalogText,requestText:cognitiveRequest(tool.name,{}),invoke:registered.invoke,journal,executionId:'review_checkpoint',limits:{timeBudgetMs:10},monotonicClock:()=>time};
 const first=await runAgent(options);assert.equal(first.status,'budget');assert.equal(nativeCalls,0);assert.equal(first.spentCost,0);
 expire=false;time=0;const resumed=await runAgent({...options,resume:'require'});assert.equal(resumed.status,'solved');assert.equal(nativeCalls,1);
});

test('an expired replay reservation preserves the identity and uncertainty of an already submitted write',async()=>{
 let time=0,effects=0,loseReceipt=true;const effectsByOperation=new Map();
 const tool=definition('host.idempotent-write',(_input,context)=>{
  if(!effectsByOperation.has(context.operationId))effectsByOperation.set(context.operationId,++effects);
  if(loseReceipt){loseReceipt=false;throw Error('The transport lost the first write receipt');}
  return result({effect:effectsByOperation.get(context.operationId)});
 },'write');
 const compiled=buildToolCatalog([tool]),registered=registerToolDefinitions([tool],{compiled}),journal=createMemoryJournal();
 const options={catalogText:compiled.catalogText,requestText:cognitiveRequest(tool.name,{}),invoke:registered.invoke,journal,executionId:'review_uncertain',limits:{timeBudgetMs:10},monotonicClock:()=>time};
 const first=await runAgent(options);assert.equal(first.status,'needs_observation');assert.equal(effects,1);assert.equal(registered.calls.length,1);
 const deferred=await runAgent({...options,resume:'require',onEvent:event=>{if(event.kind==='replayed')time=100;}});
 assert.equal(deferred.status,'budget');assert.equal(registered.calls.length,1);assert.equal(deferred.steps,1);assert.equal(deferred.spentCost,1);
 time=0;const completed=await runAgent({...options,resume:'require'});
 assert.equal(completed.status,'solved');assert.equal(effects,1);assert.equal(registered.calls.length,2);assert.equal(registered.calls[0].operationId,registered.calls[1].operationId);
 assert.equal(cognitiveResult(completed,tool.name).value.effect,1);
});

test('rejected feedback does not mutate the journal or invent labels, and replay preserves an earlier receipt',()=>{
 const recorder=createVerifiedFeedbackRecorder({sessionId:'review_feedback'}),episode={id:'e',goal:{concept:'prove',target:'b',known:[]},candidates:[{id:'f',concept:'assertion',roles:{atom:'a'}},{id:'r',concept:'rule',roles:{body:['a'],head:'b'}}]};
 recorder({event:{kind:'begin',episode}},{operationId:'begin'});const before=recorder.exportText();
 assert.throws(()=>recorder({event:{kind:'select',episodeId:'e',candidateIds:['missing'],modelId:'model'}},{operationId:'invalid'}));assert.equal(recorder.exportText(),before);assert.equal(recorder.episodes()[0].labels.length,0);
 const command={event:{kind:'resolve',episodeId:'e',supportIds:['f','r']}},receipt=recorder(command,{operationId:'resolve'});assert.equal(receipt.verified,true);
 const restored=createVerifiedFeedbackRecorder({sessionId:'review_feedback'});restored.restoreText(recorder.exportText());assert.deepEqual(restored(command,{operationId:'resolve'}),receipt);assert.deepEqual(restored.episodes(),recorder.episodes());
});
