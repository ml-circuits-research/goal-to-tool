import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileControls,controlDefinitions} from '../lib/controls.mjs';
import {parseSop} from '../lib/sop.mjs';
import {emitSemantic} from '../lib/values.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {runAgent} from '../lib/engine.mjs';
import {loadCatalog} from '../lib/contracts.mjs';
import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';
import {createKnowledgeSimulation,KNOWLEDGE_TIME} from '../knowledge/knowledge-simulation.mjs';
import {knowledgeCases,runKnowledgeCase} from '../examples/knowledge/run.mjs';
import {validateProgress} from '../lib/progress.mjs';
import {stableKey,unboxData} from '../lib/terms.mjs';
const read=name=>readFile(new URL('../examples/knowledge/'+name,import.meta.url),'utf8');
const catalogText=await read('catalog.sop'),stateText=await read('state.sop'),contextText=await read('context.sop');
function preferences(text,extra){const wires=parseSop(text).wires,more=parseSop(extra).wires,root=wires[0];root.given=[...(root.given===undefined?[]:Array.isArray(root.given)?root.given:[root.given]),...more.filter(w=>w.type==='semantic-goal.preference').map(w=>w.id)];return emitSemantic([...wires,...more]);}
const choice=caseName=>knowledgeCases.find(row=>row.name===caseName);

test('all operational settings are declared and unknown or conflicting preferences fail visibly',async()=>{
 assert.equal(new Set(controlDefinitions.map(item=>item.concept+'.'+item.property)).size,controlDefinitions.length);
 const request=await read('request-known.sop');
 assert.throws(()=>compileControls(preferences(request,'@p semantic-goal.preference concept="execution" property="mystery" quantity=4')),/Uninterpreted/);
 assert.throws(()=>compileControls(preferences(request,'@p semantic-goal.preference concept="execution" property="max-steps" quantity=-1')),/minimum/);
 assert.throws(()=>compileControls(preferences(request,'@p semantic-goal.preference concept="execution" property="max-steps" quantity=1\n@q semantic-goal.preference concept="execution" property="max-steps" quantity=2')),/Conflicting/);
 assert.throws(()=>compileControls(request+'@p semantic-goal.preference concept="execution" property="max-steps" quantity=1\n'),/linked|loose-wire/);
});

test('request settings override contextual scopes and decimal values retain their numeric SOP type',async()=>{
 const request=preferences(await read('request-known.sop'),'@age semantic-goal.preference concept="knowledge" property="max-age" quantity=2 unit="second"\n@cost semantic-goal.preference concept="execution" property="max-cost" theme=$value\n@value semantic-goal.info concept="number" property="0.25"');
 const context='@old semantic-goal.preference concept="knowledge" property="max-age" quantity=10 unit="second" topic="item"\n';
 const controls=compileControls(request,context);assert.equal(controls.get('knowledge.max-age','item'),2000);assert.equal(controls.get('execution.max-cost'),0.25);
 assert.equal(checkSemanticGoal(controls.text,{mode:'context'}).ok,true);
 assert.equal(compileControls(await read('request-known.sop'),controls.text).get('execution.max-cost'),0.25);
});

for(const scenario of knowledgeCases)test('knowledge execution '+scenario.name+' has actual expected values and certified observations',async()=>{
 const {run,simulation}=await runKnowledgeCase(scenario);assert.equal(run.status,scenario.expected,run.detail);assert.deepEqual(validateProgress(run.progressText),[]);
 for(const observation of run.observations)assert.equal(checkSemanticGoal(observation.text).ok,true);
 const answers=run.facts.filter(fact=>fact.concept==='answer');
 if(scenario.name==='known'){assert.equal(run.steps,1);assert.equal(answers[0].theme,'old-item');assert.equal(simulation.snapshot().scans,0);}
 if(scenario.name==='fresh'){assert.equal(run.steps,2);assert.equal(answers[0].theme,'drill');assert.ok(!run.calls.some(call=>call.args.value==='old-item'));}
 if(scenario.name==='complete'){assert.equal(run.steps,3);assert.deepEqual(unboxData(answers[0].theme),['drill','hammer','saw']);assert.ok(!run.facts.some(fact=>fact.concept==='item'&&fact.theme==='old-item'));}
 if(scenario.name==='unique'){assert.equal(run.steps,2);assert.equal(answers.length,0);assert.match(run.detail,/3 different values/);}
 if(scenario.name==='empty')assert.deepEqual(unboxData(answers[0].theme),[]);
 if(scenario.name==='changed'){assert.deepEqual(unboxData(answers[0].theme),['axe','drill','hammer','saw']);assert.match(run.traceText,/coverage_restart/);}
 if(['uncertified','stuck_cursor'].includes(scenario.name)){assert.equal(run.steps,1);assert.equal(answers.length,0);}
});

test('query-specific freshness can relax a concept default and produce a newly computed answer',async()=>{
 const requestText=preferences(await read('request-known.sop'),'@default semantic-goal.preference concept="knowledge" property="max-age" quantity=1 unit="second" topic="item"\n@exception semantic-goal.preference concept="knowledge" property="max-age" quantity=2 unit="day" topic=$query');
 const simulation=createKnowledgeSimulation({stateText});
 const run=await runAgent({catalogText,requestText,contextText,invoke:simulation.invoke,clock:()=>KNOWLEDGE_TIME});
 assert.equal(run.status,'solved',run.detail);assert.equal(run.steps,1);assert.equal(run.facts.find(fact=>fact.concept==='answer').theme,'old-item');
});

test('request budgets constrain actual calls and source pages before another invocation',async()=>{
 const requestText=preferences(await read('request-complete.sop'),'@limit semantic-goal.preference concept="retrieval" property="max-facts" quantity=1');
 const {run,simulation}=await runKnowledgeCase(choice('complete'),{requestText});assert.equal(run.status,'budget');assert.equal(simulation.calls[0].args.limit,1);assert.equal(run.steps,1);
 const cost=preferences(await read('request-fresh.sop'),'@limit semantic-goal.preference concept="execution" property="max-cost" quantity=0');
 const result=await runKnowledgeCase(choice('fresh'),{requestText:cost});assert.equal(result.run.status,'budget');assert.equal(result.run.steps,0);
});

test('a request can disable a tool and a host can impose a stricter invocation ceiling',async()=>{
 const requestText=preferences(await read('request-complete.sop'),'@disabled semantic-goal.preference concept="tool" property="enabled" theme="false" topic="inventory.scan"');
 const result=await runKnowledgeCase(choice('complete'),{requestText});assert.equal(result.run.status,'needs_coverage');assert.equal(result.run.steps,0);
 const cap=preferences(await read('request-fresh.sop'),'@more semantic-goal.preference concept="execution" property="max-steps" quantity=20');
 const capped=await runKnowledgeCase(choice('fresh'),{requestText:cap,limits:{maxSteps:0}});assert.equal(capped.run.status,'budget');assert.equal(capped.run.steps,0);
});

test('complete query is acquired from a real SQLite source without calling the source tool',async()=>{
 const catalog=loadCatalog(catalogText),store=await openSqliteFactStore({path:':memory:',catalog,source:'inventory',clock:()=>KNOWLEDGE_TIME});
 try{
  await store.importSop(stateText,{observedAt:KNOWLEDGE_TIME});
  const requestText=preferences(await read('request-complete.sop'),'@external semantic-goal.preference concept="knowledge" property="store" theme="external"');
  const {run,simulation}=await runKnowledgeCase(choice('complete'),{requestText,knowledgeStore:store});
  assert.equal(run.status,'solved',run.detail);assert.equal(simulation.snapshot().scans,0);assert.equal(run.steps,1);assert.equal(run.retrievals.filter(item=>item.scope.concept==='item').length,2);
  assert.deepEqual(unboxData(run.facts.find(fact=>fact.concept==='answer').theme),['drill','hammer','saw']);
 }finally{await store.close();}
});

test('a complete store traversal with only stale matching facts cannot certify an empty fresh answer',async()=>{
 const catalog=loadCatalog(catalogText),store=await openSqliteFactStore({path:':memory:',catalog,source:'inventory',clock:()=>KNOWLEDGE_TIME});
 try{
  await store.importSop(stateText,{observedAt:KNOWLEDGE_TIME-100000});
  const requestText=preferences(await read('request-complete.sop'),'@external semantic-goal.preference concept="knowledge" property="store" theme="external"\n@age semantic-goal.preference concept="knowledge" property="max-age" quantity=5 unit="second" topic="item"');
  const {run}=await runKnowledgeCase(choice('complete'),{requestText,knowledgeStore:store});assert.equal(run.status,'needs_observation',run.detail);assert.equal(run.steps,0);assert.equal(run.facts.some(fact=>fact.concept==='answer'),false);
 }finally{await store.close();}
});

test('external provider cannot exceed the requested page size or provide future evidence',async()=>{
 const requestText=preferences(await read('request-complete.sop'),'@external semantic-goal.preference concept="knowledge" property="store" theme="external"');
 const fact={concept:'item',theme:'drill',property:'red',polarity:'positive'};
 for(const broken of ['overflow','future']){
  const store={query:async(_pattern,{limit})=>({records:Array.from({length:broken==='overflow'?limit+1:1},()=>({fact,observedAt:KNOWLEDGE_TIME,source:'inventory'})),complete:true,nextCursor:null,snapshot:'s1',source:'inventory',observedAt:KNOWLEDGE_TIME+(broken==='future'?1:0)})};
  const {run}=await runKnowledgeCase(choice('complete'),{requestText,knowledgeStore:store});assert.equal(run.status,'invalid_input');assert.equal(run.steps,0);assert.ok(!run.facts.some(item=>stableKey(item)===stableKey(fact)));
 }
});
