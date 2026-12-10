/** End-to-end chat regressions: the public session uses the real planner/bindings. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createThinkingSession} from '../src/thinking-session.mjs';
import {defaultTools,buildToolCatalog,cognitiveRequest} from '../src/default-tools/index.mjs';
import {createValueWriter,emitSemantic,decodeValueReference} from '../src/values.mjs';
import {parseSop} from '../src/sop.mjs';
import {createMemoryJournal} from '../src/checkpoint.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {unboxData} from '../src/terms.mjs';

const answer=value=>{const writer=createValueWriter('reply');return emitSemantic([{id:{$ref:'answer'},type:'semantic-goal.answer',concept:'answer',theme:writer.lower('theme',value)},...writer.wires]);};
const envelope=(value,summary)=>({status:'ok',complete:true,epistemic:'observed',value,evidence:[],summary});
const echo={name:'host.echo',family:'chat-review',description:'Return the given integer.',inputFields:[{name:'value',datatype:'integer'}],run:input=>envelope({value:input.value},'The value is '+input.value+'.'),sample:{input:{value:7}},semantics:'Return the exact integer.',limits:'One scalar.'};
const echoCatalog=buildToolCatalog([echo]);
const searchDefinitions=defaultTools.filter(t=>['guidance.frontier-step','answer.progress-cnl'].includes(t.name)),searchCatalog=buildToolCatalog(searchDefinitions);
const graph={nodes:['a','b','c'],edges:[{from:'a',to:'b'},{from:'b',to:'c'}],start:'a',goal:'c',expansions:1};
const searchSession=extra=>createThinkingSession({sessionId:'chat_search',definitions:searchDefinitions,compiled:searchCatalog,...extra});
const echoSession=extra=>createThinkingSession({sessionId:'chat_echo',definitions:[echo],compiled:echoCatalog,...extra});

test('a structured semantic-goal.answer resolves the pending turn instead of creating another task',async()=>{
 const session=echoSession(),initial='@task semantic-goal.task concept="host.echo" agent=assistant\n';
 const asked=await session.submitText(initial);assert.equal(asked.status,'needs_input');assert.ok(asked.question);assert.equal(session.registered.calls.length,0);
 const done=await session.submitText(answer(17));
 assert.equal(done.status,'solved',done.cnlText);assert.equal(done.observation.value.value,17);assert.equal(done.cnlText,'The value is 17.');
 assert.equal(done.originalRequestText,initial);assert.equal(session.history.length,1);assert.equal(session.registered.calls.length,1);
 assert.equal(parseSop(done.responseText).wires[0].cnl,done.cnlText);
});

test('a declared automatic equivalent renders the effective tool receipt and retains original request',async()=>{
 const compiled={...echoCatalog,interpretationText:echoCatalog.interpretationText+'@echo_alias interpretation.alias kind="task" from="repeat-value" to="host.echo" equivalent=true reason="The application declares this synonym."\n'};
 const session=echoSession({compiled}),request=cognitiveRequest('repeat-value',{value:23},{preferences:[{concept:'interpretation',property:'mode',value:'auto-equivalent'}]});
 const done=await session.submitText(request);
 assert.equal(done.status,'solved',done.cnlText);assert.equal(done.observation?.value.value,23);assert.equal(done.cnlText,'The value is 23.');
 assert.equal(done.originalRequestText,request);assert.match(done.effectiveRequestText,/concept="host.echo"/);assert.equal(session.registered.calls.length,1);
});

test('an answer without a pending question is a recoverable chat input, not a task',async()=>{
 const session=echoSession(),response=await session.submitText(answer(3));
 assert.equal(response.status,'needs_input');assert.match(response.cnlText,/no pending question/);assert.equal(session.history.length,0);assert.equal(session.registered.calls.length,0);
});

test('Continue cannot consume a pending clarification or silently resume another task',async()=>{
 const definitions=[...searchDefinitions,echo],session=createThinkingSession({sessionId:'chat_pending',definitions});
 const search=await session.submitText(cognitiveRequest('answer.progress-cnl',graph));assert.equal(search.status,'progress');
 const asked=await session.submitText('@task semantic-goal.task concept="host.echo" agent=assistant\n');
 const calls=session.registered.calls.length,before=session.jobs[0].totalExpanded;
 const response=await session.submitText('Continue.');
 assert.equal(response.status,'needs_input');assert.equal(response.question.id,asked.question.id);assert.equal(response.continuationAvailable,false);
 assert.equal(session.jobs[0].totalExpanded,before);assert.equal(session.registered.calls.length,calls);assert.equal(session.dialogue.pendingQuestion.id,asked.question.id);
});

test('Continue before any task gives a useful response without an exception',async()=>{
 const session=searchSession(),response=await session.submitText('Continue.');
 assert.equal(response.status,'needs_input');assert.equal(response.goalEstablished,false);assert.match(response.cnlText,/no retained search/);assert.equal(session.registered.calls.length,0);
});

test('missing search data reaches typed clarification and can become retained work after the answer',async()=>{
 const session=searchSession(),{nodes,...incomplete}=graph,original=cognitiveRequest('answer.progress-cnl',incomplete);
 const asked=await session.submitText(original);assert.equal(asked.status,'needs_input');assert.ok(asked.question);assert.equal(session.jobs.length,0);
 const first=await session.submitText(answer(nodes));assert.equal(first.status,'progress',first.cnlText);assert.equal(first.goalEstablished,false);assert.equal(session.jobs.length,1);
 assert.equal(session.registered.calls.length,2,'Adopting a clarified search must not repeat its first two calls');assert.equal(first.originalRequestText,original);
 const restored=searchSession({snapshotText:session.exportText()});
 let next;for(let i=0;i<4;i++){next=await restored.submitText('Continue.');if(next.goalEstablished)break;}
 assert.equal(next.status,'solved');assert.deepEqual(next.work.path,['a','b','c']);assert.equal(next.originalRequestText,original);
});

test('a spelling confirmation for the progress task adopts its actual frontier',async()=>{
 const session=searchSession(),original=cognitiveRequest('answer.progres-cnl',graph);
 const asked=await session.submitText(original);assert.equal(asked.status,'needs_input');assert.equal(session.registered.calls.length,0);
 const first=await session.submitText('Choose 1.');assert.equal(first.status,'progress',first.cnlText);assert.equal(first.originalRequestText,original);assert.equal(session.jobs.length,1);assert.equal(first.work.totalExpanded,1);
 assert.equal(session.registered.calls.length,2);
 const continued=await session.submitText('Continue.');assert.equal(continued.taskId,first.taskId);assert.equal(continued.work.totalExpanded,2);
});

test('the wrapper preserves an actual budget stop when no search observation exists',async()=>{
 let time=0;const session=searchSession({runOptions:{limits:{timeBudgetMs:1}},monotonicClock:()=>++time});
 const response=await session.submitText(cognitiveRequest('answer.progress-cnl',graph));
 assert.equal(response.status,'budget');assert.equal(response.goalEstablished,false);assert.equal(response.work,null);assert.equal(response.result.steps,0);
 assert.equal(parseSop(response.responseText).wires[0].status,'budget');
});

test('invalid graph data is diagnosed instead of thrown or reported as progress',async()=>{
 const session=searchSession(),response=await session.submitText(cognitiveRequest('answer.progress-cnl',{...graph,goal:'missing'}));
 assert.notEqual(response.status,'solved');assert.notEqual(response.status,'progress');assert.equal(session.jobs.length,0);assert.notEqual(response.goalEstablished,true);
 assert.match(response.cnlText,/goal|nodes|invalid|endpoint/i);
});

test('Resume reconciles the same uncertain operation identity instead of submitting the write again',async()=>{
 let effects=0,first=true;const doneByOperation=new Map();
 const write={...echo,name:'host.write',kind:'write',idempotent:true,run:(input,context)=>{
  if(!doneByOperation.has(context.operationId))doneByOperation.set(context.operationId,++effects);
  if(first){first=false;throw Error('The write receipt was lost.');}
  return envelope({effect:doneByOperation.get(context.operationId)},'The write is confirmed.');
 }};
 const session=createThinkingSession({sessionId:'chat_uncertain',definitions:[write],runOptions:{journal:createMemoryJournal()}});
 const uncertain=await session.submitText(cognitiveRequest(write.name,{value:7}));assert.equal(uncertain.status,'needs_observation');assert.equal(effects,1);
 const resumed=await session.submitText('Resume.');assert.equal(resumed.status,'solved',resumed.cnlText);assert.equal(effects,1);assert.equal(session.registered.calls.length,2);
 assert.equal(session.registered.calls[0].operationId,session.registered.calls[1].operationId);assert.equal(resumed.cnlText,'The write is confirmed.');
});


test('a paused retained search resumes into its own job and never hides the suspended status',async()=>{
 const journal=createMemoryJournal(),session=searchSession({runOptions:{journal}});
 const first=await session.submitText(cognitiveRequest('answer.progress-cnl',graph));assert.equal(first.status,'progress');
 session.dialogue.remember({contextText:'@slice semantic-goal.preference concept="execution" property="yield-after" quantity=1\n'});
 const paused=await session.submitText('Continue.');
 assert.equal(paused.status,'paused');assert.equal(paused.continuationAvailable,false);assert.equal(parseSop(paused.responseText).wires[0].status,'paused');assert.equal(session.jobs.length,1);
 const calls=session.registered.calls.length,blocked=await session.submitText('Continue.');assert.equal(blocked.status,'needs_reconciliation');assert.equal(session.registered.calls.length,calls);
 let resumed;for(let i=0;i<3;i++){resumed=await session.submitText('Resume.');if(resumed.status!=='paused')break;}
 assert.equal(resumed.status,'progress');assert.equal(resumed.taskId,first.taskId);assert.equal(session.jobs.length,1);assert.equal(resumed.work.totalExpanded,2);
 assert.equal(session.registered.calls.filter(call=>call.tool==='guidance.frontier-step').length,2,'Resume does not repeat an observed frontier expansion');
 assert.equal(session.jobs[0].sliceReports.reduce((sum,row)=>sum+row.calls,0),4,'Resumed cumulative journals do not double-count actual calls');
});

test('continuation preserves a literal shared by another task and avoids unrelated carrier-ID collisions',async t=>{
 for(const id of ['other_task','slice_input_existing'])await t.test(id,async()=>{
  const definitions=[...searchDefinitions,defaultTools.find(tool=>tool.name==='graph.normalize')],session=createThinkingSession({sessionId:'chat_shared_'+id,definitions});
  const sharedProblem={...graph,graph:{nodes:graph.nodes,edges:graph.edges}},wires=parseSop(cognitiveRequest('answer.progress-cnl',sharedProblem)).wires;
  wires[0].depends={$ref:id};wires.push({id:{$ref:id},type:'semantic-goal.task',concept:'graph.normalize',agent:'assistant',theme:structuredClone(wires[0].theme)});
  const original=emitSemantic(wires),first=await session.submitText(original);assert.equal(first.status,'progress',first.cnlText);
  const continued=await session.submitText('Continue.');assert.equal(continued.status,'progress',continued.cnlText);assert.equal(checkSemanticGoal(continued.effectiveRequestText).ok,true);
  const effective=parseSop(continued.effectiveRequestText).wires,other=effective.find(wire=>wire.id.$ref===id),value=unboxData(decodeValueReference(other.theme,effective).value);
  assert.deepEqual(value,sharedProblem,'The other task still sees its original problem without a new frontier');assert.equal(continued.originalRequestText,original);
 });
});


test('an acknowledgement keeps a pending question identity when the host workspace did not change',async()=>{
 const session=echoSession(),asked=await session.submit({requestText:'@task semantic-goal.task concept="host.echo" agent=assistant\n'});
 const acknowledged=await session.submitText('@thanks semantic-goal.expressive concept="thank" agent=user recipient=assistant\n');
 assert.equal(acknowledged.status,'acknowledged');assert.equal(session.dialogue.pendingQuestion.id,asked.question.id);assert.equal(session.registered.calls.length,0);
 const done=await session.submit({requestText:answer(19)});assert.equal(done.status,'solved',done.cnlText);assert.equal(done.observation.value.value,19);assert.equal(session.history.length,2);
});

test('summary reporting retains confirmed search work without turning a renderer success into goal success',async()=>{
 const session=searchSession(),request=cognitiveRequest('answer.progress-cnl',graph,{preferences:[{concept:'execution',property:'report',value:'summary'}]});
 const first=await session.submit({requestText:request});
 assert.equal(first.result.reportMode,'summary');assert.deepEqual(first.result.facts,[]);assert.equal(first.status,'progress');assert.equal(first.goalEstablished,false);assert.equal(first.work.totalExpanded,1);assert.equal(session.jobs.length,1);
 assert.equal(parseSop(first.responseText).wires[0].status,'progress');assert.ok(first.observation);
 const continued=await session.submitText('Continue.');assert.equal(continued.work.totalExpanded,2);assert.equal(session.jobs.length,1);
});

class Element{constructor(tag='div'){this.tag=tag;this.children=[];this.listeners=new Map();this.value='';this.textContent='';this.disabled=false;}append(...items){this.children.push(...items);}replaceChildren(...items){this.children=[...items];}addEventListener(name,fn){this.listeners.set(name,fn);}}
test('browser displays a clarification, accepts SOP answer in its editor and shows the confirmed value',async()=>{
 const oldDocument=globalThis.document,oldFetch=globalThis.fetch,html=await readFile(new URL('../browser/thinking.html',import.meta.url),'utf8'),elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Element()]));
 globalThis.document={getElementById:id=>elements.get(id),createElement:tag=>new Element(tag)};globalThis.fetch=async url=>({ok:true,text:()=>readFile(url,'utf8')});
 const click=id=>elements.get(id).listeners.get('click')();
 try{
  await import('../browser/thinking-app.mjs?functional-v8');
  elements.get('request').value=cognitiveRequest('math.integer.gcd',{a:54});
  const pending=await click('submit');assert.equal(pending.status,'needs_input');assert.match(elements.get('question').textContent,/Which|Provide/);assert.equal(elements.get('continue').disabled,true);assert.equal(elements.get('calls').children.length,0);
  elements.get('request').value=answer(24);
  const completed=await click('submit');assert.equal(completed.status,'solved',completed.cnlText);assert.equal(elements.get('calls').children.length,1);
  assert.match(elements.get('answer').textContent,/divisor is 6/);assert.match(elements.get('observed').textContent,/semantic-goal.answer/);assert.equal(elements.get('question').textContent,'');
 }finally{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;globalThis.fetch=oldFetch;}
});
