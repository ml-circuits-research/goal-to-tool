import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog} from '../lib/contracts.mjs';
import {compileRequest,nextObjective} from '../lib/goals.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {emitSemantic,makeObservation,parseContext} from '../lib/observations.mjs';
import {runAgent} from '../lib/engine.mjs';
import {validateProgress} from '../lib/progress.mjs';
import {createMemoryJournal,decodeCheckpoint} from '../lib/checkpoint.mjs';

const catalogText=`
@current fact.spec concept="current" mode="state"
@current_topic fact.slot fact=$current role="topic" datatype="string" required=true
@current_value fact.slot fact=$current role="theme" datatype="string" required=true
@current_key fact.key fact=$current role="topic" order=1
@swapped fact.spec concept="swapped" mode="receipt"
@swapped_value fact.slot fact=$swapped role="theme" datatype="string" required=true
@done fact.spec concept="done" mode="derived"
@done_value fact.slot fact=$done role="theme" datatype="string" required=true
@done_key fact.key fact=$done role="theme" order=1
@swap_intent goal.intent concept="swap"
@swap_goal sg.pattern concept="swapped" theme=?theme
@swap_want goal.want intent=$swap_intent order=1 pattern=$swap_goal
@finish_intent goal.intent concept="finish"
@finish_goal sg.pattern concept="done" theme=?theme
@finish_want goal.want intent=$finish_intent order=1 pattern=$finish_goal
@swap tool.spec name="slot.swap" handler="slot.swap" kind="write" cost=1 retries=0 idempotent=false
@swap_before tool.param tool=$swap name="before" variable=?before datatype="string" required=true
@swap_after tool.output tool=$swap name="after" variable=?after datatype="string"
@before sg.pattern concept="current" theme=?before topic="slot"
@after sg.pattern concept="current" theme=?after topic="slot"
@selector sg.pattern concept="current" topic="slot"
@swapped_before sg.pattern concept="swapped" theme=?before
@swap_need tool.need tool=$swap order=1 pattern=$before
@swap_provide tool.provide tool=$swap pattern=$swapped_before
@swap_ok tool.outcome tool=$swap name="ok" action="continue" applied="yes"
@swap_seen_before tool.observe outcome=$swap_ok pattern=$swapped_before required=true
@swap_seen_after tool.observe outcome=$swap_ok pattern=$after required=true
@swap_invalidates tool.invalidate outcome=$swap_ok pattern=$selector
@finish tool.spec name="workflow.finish" handler="workflow.finish" kind="pure" cost=1 retries=0 idempotent=true
@finish_label tool.param tool=$finish name="label" variable=?label datatype="string" required=true
@finished sg.pattern concept="done" theme=?label
@finish_provide tool.provide tool=$finish pattern=$finished
@finish_ok tool.outcome tool=$finish name="ok" action="continue" applied="none"
@finish_seen tool.observe outcome=$finish_ok pattern=$finished required=true
`;
const request=(mode='stable',{rootQuery=false,secondQuery=false}={})=>emitSemantic([
 {id:'root',type:'semantic-goal.task',concept:'finish',agent:'assistant',theme:rootQuery?{$ref:'before'}:'workflow',given:{$ref:'binding'},depends:[{$ref:'child'},...(secondQuery?[{$ref:'later'}]:[])]},
 {id:'child',type:'semantic-goal.task',concept:'swap',agent:'assistant',theme:{$ref:'before'}},
 {id:'before',type:'semantic-goal.query',concept:'current',theme:'asked',topic:'slot'},
 ...(secondQuery?[{id:'later',type:'semantic-goal.query',concept:'current',theme:'asked',topic:'later'}]:[]),
 {id:'binding',type:'semantic-goal.preference',concept:'execution',property:'task-binding',theme:mode},
]);
const contextText=emitSemantic([{id:'initial',type:'semantic-goal.info',concept:'current',theme:'alpha',topic:'slot'}]);
const catalog=loadCatalog(catalogText);
function fixture(){
 const state=createBeliefState(catalog,parseContext(contextText)),taskBindings=new Map(),completed=new Set(),compiled=compileRequest(request(),catalog);
 return {state,taskBindings,completed,compiled,next:()=>nextObjective(compiled,catalog,state,completed,{taskBindings})};
}
function adapter(){
 let value='alpha',counter=0;const seen=[];
 return {seen,invoke:({tool,args,operation})=>{
  seen.push({tool:tool.name,args});let facts;
  if(tool.name==='slot.swap'){
   assert.equal(args.before,value,'The write must use the current, precondition-checked value');value=++counter===1?'beta':'value-'+counter;
   facts=[{concept:'swapped',theme:args.before},{concept:'current',theme:value,topic:'slot'}];
  }else{assert.equal(tool.name,'workflow.finish');facts=[{concept:'done',theme:args.label}];}
  return makeObservation({operation,tool:tool.name,outcome:'ok',facts});
 }};
}

test('a task keeps its bound input after its own effect replaces the query evidence',()=>{
 const {state,taskBindings,completed,next}=fixture(),old=state.active()[0].id;
 const first=next();assert.equal(first.task,'child');assert.equal(first.goal.theme,'alpha');assert.deepEqual(first.bindingSupport,[old]);assert.deepEqual(first.support,[]);
 assert.ok(taskBindings.has('child'));assert.equal(taskBindings.has('root'),false,'The parent is not bound while its child is pending');
 state.integrate([{concept:'swapped',theme:'alpha'},{concept:'current',theme:'beta',topic:'slot'}]);
 const second=next();assert.equal(second.task,'root');assert.equal(second.goal.theme,'workflow');assert.ok(completed.has('child'));
 const query=second.trace.find(row=>row.source==='before');assert.equal(query.state,'bound');assert.equal(query.value,'alpha');assert.deepEqual(query.support,[old]);assert.equal(state.getRecord(old).active,false);
 assert.ok(!second.support.includes(old),'Historical input evidence must not invalidate later derived output');
 state.integrate([{concept:'done',theme:'workflow'}]);assert.equal(next().ready,true);
});

test('query identity survives a completed dependency and a serializable binding checkpoint',()=>{
 const {state,taskBindings,completed}=fixture(),compiled=compileRequest(request('stable',{rootQuery:true,secondQuery:true}),catalog);
 nextObjective(compiled,catalog,state,completed,{taskBindings});
 state.integrate([{concept:'swapped',theme:'alpha'},{concept:'current',theme:'beta',topic:'slot'}]);
 const waiting=nextObjective(compiled,catalog,state,completed,{taskBindings});assert.equal(waiting.reason,'resolve_query');assert.equal(waiting.query,'later');assert.ok(completed.has('child'));assert.equal(taskBindings.has('root'),false);
 const restoredBindings=new Map(structuredClone([...taskBindings])),restoredCompleted=new Set(completed);
 state.integrate([{concept:'current',theme:'ready',topic:'later'}]);
 const result=nextObjective(compiled,catalog,state,restoredCompleted,{taskBindings:restoredBindings});
 assert.equal(result.task,'root');assert.equal(result.goal.theme,'alpha','Reusing the same query wire refers to its established value');
 assert.equal(result.trace.find(row=>row.source==='before').state,'bound');
});

test('a task with unresolved input has no partial binding snapshot',()=>{
 const {state,taskBindings,completed,compiled}=fixture();state.integrate([],{invalidate:[{concept:'current',topic:'slot'}]});
 const result=nextObjective(compiled,catalog,state,completed,{taskBindings});assert.equal(result.reason,'resolve_query');assert.equal(taskBindings.size,0);
});

test('a later query uses a fixed argument without inheriting its invalidated evidence as a live premise',()=>{
 const {state,taskBindings,completed}=fixture(),old=state.active()[0].id;
 const compiled=compileRequest(emitSemantic([
  {id:'root',type:'semantic-goal.task',concept:'finish',agent:'assistant',theme:{$ref:'lookup'},depends:{$ref:'child'}},
  {id:'child',type:'semantic-goal.task',concept:'swap',agent:'assistant',theme:{$ref:'before'}},
  {id:'before',type:'semantic-goal.query',concept:'current',theme:'asked',topic:'slot'},
  {id:'lookup',type:'semantic-goal.query',concept:'current',theme:'asked',topic:{$ref:'before'}},
 ]),catalog);
 nextObjective(compiled,catalog,state,completed,{taskBindings});
 state.integrate([{concept:'swapped',theme:'alpha'},{concept:'current',theme:'beta',topic:'slot'}]);
 const waiting=nextObjective(compiled,catalog,state,completed,{taskBindings});
 assert.equal(waiting.query,'lookup');assert.equal(waiting.goal.topic,'alpha');assert.deepEqual(waiting.support,[]);assert.deepEqual(waiting.bindingSupport,[old]);
 state.integrate([{concept:'current',theme:'payload',topic:'alpha'}]);
 const ready=nextObjective(compiled,catalog,state,completed,{taskBindings});assert.equal(ready.goal.theme,'payload');assert.deepEqual(ready.support,[]);assert.ok(ready.bindingSupport.includes(old));
});

test('stable execution performs one swap and then completes its parent',async()=>{
 const simulation=adapter(),run=await runAgent({catalogText,contextText,requestText:request(),invoke:simulation.invoke,executionId:'stable_binding',limits:{maxSteps:3}});
 assert.equal(run.status,'solved',run.detail);assert.equal(run.steps,2);assert.deepEqual(simulation.seen.map(call=>call.tool),['slot.swap','workflow.finish']);
 assert.ok(run.facts.some(fact=>fact.concept==='done'&&fact.theme==='workflow'));assert.deepEqual(validateProgress(run.progressText),[]);
});

test('explicit live binding follows a moving query and terminates at the operation budget',async()=>{
 const simulation=adapter(),run=await runAgent({catalogText,contextText,requestText:request('live'),invoke:simulation.invoke,executionId:'live_binding',limits:{maxSteps:3}});
 assert.equal(run.status,'budget',run.detail);assert.equal(run.steps,3);assert.deepEqual(simulation.seen.map(call=>call.args.before),['alpha','beta','value-2']);
 assert.ok(!run.facts.some(fact=>fact.concept==='done'));assert.deepEqual(validateProgress(run.progressText),[]);
});

test('a restart between an input-changing effect and completion restores the original task binding',async()=>{
 const requestText=request().replace('given=$binding','given=$binding given=$slice')+'@slice semantic-goal.preference concept="execution" property="yield-after" quantity=1\n';
 const simulation=adapter(),journal=createMemoryJournal(),options={catalogText,contextText,requestText,invoke:simulation.invoke,journal,executionId:'paused_binding',limits:{maxSteps:3}};
 const first=await runAgent(options);assert.equal(first.status,'paused',first.detail);assert.equal(first.steps,1);
 const checkpoint=(await decodeCheckpoint((await journal.load('paused_binding')).text)).snapshot;
 assert.equal(new Map(checkpoint.taskBindings).get('child').values[0][1],'alpha');
 const second=await runAgent(options);assert.equal(second.status,'paused',second.detail);assert.equal(second.steps,2);
 const third=await runAgent(options);assert.equal(third.status,'solved',third.detail);assert.equal(third.steps,2);
 assert.deepEqual(simulation.seen.map(call=>call.tool),['slot.swap','workflow.finish']);assert.deepEqual(validateProgress(third.progressText),[]);
});
