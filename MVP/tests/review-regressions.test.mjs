import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runAgent} from '../src/engine.mjs';
import {createSimulation} from '../src/simulation.mjs';
import {createBeliefState} from '../src/state.mjs';
import {loadCatalog} from '../src/contracts.mjs';
import {emitSemantic,makeObservation} from '../src/observations.mjs';
import {parseSop} from '../src/sop.mjs';

const catalogText=await fs.readFile(new URL('../catalog/tools.sop',import.meta.url),'utf8');
const catalog=loadCatalog(catalogText);
const emptyWork='@root simulation.directory path="/"\n@work simulation.directory path="/work"\n';
const inputWork=emptyWork+'@file simulation.file path="/work/a.txt" text="a" version=1\n';
const readRequest='@task semantic-goal.task concept="read" agent=assistant theme="/work/a.txt"\n';
const content=(theme,property,quantity=1)=>({concept:'content',theme,property,quantity});

test('a completed write dependency is not repeated after the root task deletes its temporary file',async()=>{
 const sim=createSimulation({stateText:emptyWork});
 const requestText=emitSemantic([
  {id:'cleanup',type:'semantic-goal.task',concept:'delete',agent:'assistant',theme:'/work/temp.txt',depends:{$ref:'create'}},
  {id:'create',type:'semantic-goal.task',concept:'write',agent:'assistant',theme:'temporary',destination:'/work/temp.txt'},
 ]);
 const contextText=emitSemantic([{id:'known',type:'semantic-goal.info',concept:'directory',location:'/work'}]);
 const run=await runAgent({catalogText,requestText,contextText,invoke:sim.invoke,executionId:'dependency_cleanup',limits:{maxSteps:8}});
 assert.equal(run.status,'solved',run.detail);
 assert.deepEqual(sim.effects.map(effect=>effect.handler),['fs.write','fs.delete']);
 assert.equal(sim.snapshot().files.length,0);
 assert.ok(run.facts.some(fact=>fact.concept==='exists'&&fact.theme==='/work/temp.txt'&&fact.polarity==='negative'));
});

test('per-action retries have a hard limit even when every failure adds a different receipt',async()=>{
 const sim=createSimulation({stateText:inputWork});
 const run=await runAgent({catalogText,requestText:readRequest,executionId:'bounded_receipts',limits:{maxSteps:12},invoke:call=>call.tool.handler==='fs.read'
  ?makeObservation({operation:call.operation,tool:call.tool.name,outcome:'busy',facts:[{concept:'problem',theme:call.operation,property:'busy'}]})
  :sim.invoke(call)});
 assert.equal(run.status,'blocked',run.detail);
 assert.equal(run.calls.filter(call=>call.handler==='fs.read').length,3);
 assert.equal(run.facts.filter(fact=>fact.concept==='problem'&&fact.property==='busy').length,3);
 assert.equal(sim.effects.length,0);
});

test('an omitted optional invalidation input is rejected when the catalog is loaded',()=>{
 const extra=`
@marker fact.spec concept="marker" mode="receipt"
@marker_theme fact.slot fact=$marker role="theme" datatype="text" required=true
@intent_marker goal.intent concept="mark"
@want_marker goal.want intent=$intent_marker order=1 pattern=$p_want_marker
@p_want_marker sg.pattern concept="marker" theme=?theme
@mark tool.spec name="mark" handler="test.mark" kind="write" cost=1 retries=0 idempotent=true
@scope tool.param tool=$mark name="scope" variable=?scope datatype="path" required=false
@mark_provide tool.provide tool=$mark pattern=$p_marker
@p_marker sg.pattern concept="marker" theme="done"
@mark_ok tool.outcome tool=$mark name="ok" action="continue" applied="yes"
@mark_observe tool.observe outcome=$mark_ok pattern=$p_marker required=true
@mark_invalidate tool.invalidate outcome=$mark_ok pattern=$p_invalidate
@p_invalidate sg.pattern concept="content" theme=?scope
`;
 assert.throws(()=>loadCatalog(catalogText+extra),/Optional semantic input.*default.*scope/);
});

test('conflicting keyed facts reject the whole batch and public candidate snapshots cannot alter memory',()=>{
 const state=createBeliefState(catalog,[content('/a','original'),content('/b','stable')]);
 const original=state.history(),revision=state.revision;
 assert.throws(()=>state.integrate([content('/a','first',2),content('/a','second',2)],{invalidate:[{concept:'content',theme:'/b'}]}),/Conflicting facts/);
 assert.equal(state.revision,revision);assert.deepEqual(state.history(),original);
 state.integrate([content('/a','next',2),content('/a','next',2)]);
 const indexed=state.candidates({concept:'content'});assert.equal(indexed.length,2);assert.throws(()=>{indexed[0].fact.theme='/changed';},TypeError);assert.throws(()=>{indexed[0].active=false;},TypeError);
 const snapshot=state.active();assert.throws(()=>{snapshot[0].fact.property='changed';},TypeError);snapshot.push({id:'injected'});
 assert.equal(state.candidates({concept:'content'}).length,2);assert.equal(state.candidates({concept:'unknown'}).length,0);
 assert.deepEqual(state.active().map(record=>record.fact.theme).sort(),['/a','/b']);
 assert.equal(state.active().find(record=>record.fact.theme==='/a').fact.property,'next');
});

test('a contradictory tool observation is rejected before replacing previously confirmed content',async()=>{
 const initial=content('/a','original');
 const contextText=emitSemantic([{id:'existing',type:'semantic-goal.info',...initial}]);
 const sim=createSimulation({stateText:inputWork});
 const run=await runAgent({catalogText,requestText:readRequest,contextText,executionId:'atomic_observation',invoke:call=>call.tool.handler==='fs.read'
  ?makeObservation({operation:call.operation,tool:call.tool.name,outcome:'ok',facts:[content('/work/a.txt','first'),content('/work/a.txt','second')]})
  :sim.invoke(call)});
 assert.equal(run.status,'invalid_observation');
 assert.ok(run.facts.some(fact=>fact.concept==='content'&&fact.theme==='/a'&&fact.property==='original'));
 assert.equal(run.facts.filter(fact=>fact.concept==='content'&&fact.theme==='/work/a.txt').length,0);
});

test('a future output argument creates a producer dependency and keeps its consumer unready',async()=>{
 const definitions=`
@a fact.spec concept="a" mode="state"
@at fact.slot fact=$a role="theme" datatype="text" required=true
@ap fact.slot fact=$a role="property" datatype="text" required=true
@ak fact.key fact=$a role="theme" order=1
@b fact.spec concept="b" mode="state"
@bt fact.slot fact=$b role="theme" datatype="text" required=true
@bk fact.key fact=$b role="theme" order=1
@c fact.spec concept="c" mode="state"
@ct fact.slot fact=$c role="theme" datatype="text" required=true
@ck fact.key fact=$c role="theme" order=1
@pa sg.pattern concept="a" theme=?value property=?looked
@pb sg.pattern concept="b" theme=?looked
@pc sg.pattern concept="c" theme=?value
@wanted sg.pattern concept="c" theme=?theme
@intent goal.intent concept="complete"
@want goal.want intent=$intent order=1 pattern=$wanted
@first tool.spec name="lookup" handler="lookup" kind="read" cost=1 retries=0 idempotent=true
@fv tool.param tool=$first name="value" variable=?value datatype="text" required=true
@fo tool.output tool=$first name="looked" variable=?looked datatype="text"
@fp tool.provide tool=$first pattern=$pa
@fok tool.outcome tool=$first name="ok" action="continue" applied="none"
@fobs tool.observe outcome=$fok pattern=$pa required=true
@second tool.spec name="consume" handler="consume" kind="pure" cost=1 retries=0 idempotent=true
@sv tool.param tool=$second name="value" variable=?looked datatype="text" required=true
@sp tool.provide tool=$second pattern=$pb
@sok tool.outcome tool=$second name="ok" action="continue" applied="none"
@sobs tool.observe outcome=$sok pattern=$pb required=true
@third tool.spec name="finish" handler="finish" kind="pure" cost=1 retries=0 idempotent=true
@tv tool.param tool=$third name="value" variable=?value datatype="text" required=true
@tl tool.local tool=$third variable=?looked datatype="text"
@tn1 tool.need tool=$third order=1 pattern=$pa
@tn2 tool.need tool=$third order=2 pattern=$pb
@tp tool.provide tool=$third pattern=$pc
@tok tool.outcome tool=$third name="ok" action="continue" applied="none"
@tobs tool.observe outcome=$tok pattern=$pc required=true
`;
 const run=await runAgent({catalogText:definitions,requestText:'@task semantic-goal.task concept="complete" agent=assistant theme="x"\n',executionId:'future_topology',limits:{maxSteps:1},invoke:({tool,operation})=>makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'a',theme:'x',property:'y'}]})});
 assert.equal(run.status,'budget');assert.deepEqual(run.calls.map(call=>call.tool),['lookup']);
 const wires=parseSop(run.plans[0].text).wires,producer=wires.find(wire=>wire.type==='agent.call'&&wire.tool==='lookup'),consumer=wires.find(wire=>wire.type==='agent.call'&&wire.tool==='consume');
 const output=wires.find(wire=>wire.type==='agent.output'&&wire.call.$ref===producer.id.$ref),argument=wires.find(wire=>wire.type==='agent.argument'&&wire.call.$ref===consumer.id.$ref);
 assert.equal(argument.value.$ref,output.id.$ref);assert.equal(consumer.ready,false);assert.equal(consumer.selected,false);
 assert.ok(wires.some(wire=>wire.type==='agent.dependency'&&wire.before.$ref===producer.id.$ref&&wire.after.$ref===consumer.id.$ref));
});

test('call-scoped outputs agree across required facts, while declared row scope permits different records',async()=>{
 const pair=scope=>`
@left fact.spec concept="left" mode="state"
@lt fact.slot fact=$left role="theme" datatype="text" required=true
@lp fact.slot fact=$left role="property" datatype="text" required=true
@lk fact.key fact=$left role="theme" order=1
@right fact.spec concept="right" mode="state"
@rt fact.slot fact=$right role="theme" datatype="text" required=true
@rp fact.slot fact=$right role="property" datatype="text" required=true
@rk fact.key fact=$right role="theme" order=1
@intent goal.intent concept="inspect"
@want goal.want intent=$intent order=1 pattern=$wanted
@wanted sg.pattern concept="left" theme=?theme
@pair tool.spec name="pair" handler="pair" kind="read" cost=1 retries=0 idempotent=true
@input tool.param tool=$pair name="id" variable=?id datatype="text" required=true
@output tool.output tool=$pair name="answer" variable=?answer datatype="text" scope="${scope}"
@left_pattern sg.pattern concept="left" theme=?id property=?answer
@right_pattern sg.pattern concept="right" theme=?id property=?answer
@promise tool.provide tool=$pair pattern=$left_pattern
@ok tool.outcome tool=$pair name="ok" action="continue" applied="none"
@observed_left tool.observe outcome=$ok pattern=$left_pattern required=true
@observed_right tool.observe outcome=$ok pattern=$right_pattern required=true
@old_pattern sg.pattern concept="left" theme="baseline"
@invalidate_old tool.invalidate outcome=$ok pattern=$old_pattern
`;
 for(const scope of ['call','row']){
  const run=await runAgent({catalogText:pair(scope),requestText:'@task semantic-goal.task concept="inspect" agent=assistant theme="x"\n',contextText:emitSemantic([{id:'old',type:'semantic-goal.info',concept:'left',theme:'baseline',property:'old'}]),executionId:'scope_'+scope,invoke:({tool,operation})=>makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'left',theme:'x',property:'one'},{concept:'right',theme:'x',property:'two'}]})});
  assert.equal(run.status,scope==='call'?'invalid_observation':'solved',run.detail);assert.equal(run.calls.length,1);
  if(scope==='call')assert.deepEqual(run.facts,[{concept:'left',theme:'baseline',property:'old',polarity:'positive'}]);
  else{assert.equal(run.facts.some(fact=>fact.theme==='baseline'),false);assert.ok(run.facts.some(fact=>fact.concept==='left'&&fact.property==='one'));assert.ok(run.facts.some(fact=>fact.concept==='right'&&fact.property==='two'));}
 }
});

test('new diagnostic IDs do not reopen failed query providers which made no relevant progress',async()=>{
 const definitions=`
@resource fact.spec concept="resource" mode="state"
@rn fact.slot fact=$resource role="name" datatype="string" required=true
@rl fact.slot fact=$resource role="location" datatype="path" required=true
@rk fact.key fact=$resource role="location" order=1
@done fact.spec concept="done" mode="state"
@dt fact.slot fact=$done role="theme" datatype="path" required=true
@dk fact.key fact=$done role="theme" order=1
@diagnostic fact.spec concept="diagnostic" mode="receipt"
@dgt fact.slot fact=$diagnostic role="theme" datatype="string" required=true
@dgp fact.slot fact=$diagnostic role="property" datatype="string" required=true
@intent goal.intent concept="finish"
@want goal.want intent=$intent order=1 pattern=$p_want
@p_want sg.pattern concept="done" theme=?theme
@p_resource sg.pattern concept="resource" name=?name location=?path
@p_problem sg.pattern concept="diagnostic" theme=?record property="missing"
@p_done sg.pattern concept="done" theme=?path
@finish tool.spec name="finish" handler="finish" kind="pure" cost=1 retries=0 idempotent=true
@finish_path tool.param tool=$finish name="path" variable=?path datatype="path" required=true
@finish_provide tool.provide tool=$finish pattern=$p_done
@finish_ok tool.outcome tool=$finish name="ok" action="continue" applied="none"
@finish_observe tool.observe outcome=$finish_ok pattern=$p_done required=true
`;
 const lookup=(id,cost)=>`
@${id} tool.spec name="${id}" handler="${id}" kind="read" cost=${cost} retries=0 idempotent=true
@${id}_name tool.param tool=$${id} name="name" variable=?name datatype="string" required=true
@${id}_path tool.output tool=$${id} name="path" variable=?path datatype="path" scope="row"
@${id}_record tool.output tool=$${id} name="record" variable=?record datatype="string" scope="row"
@${id}_provide tool.provide tool=$${id} pattern=$p_resource
@${id}_ok tool.outcome tool=$${id} name="ok" action="continue" applied="none"
@${id}_observe tool.observe outcome=$${id}_ok pattern=$p_resource required=true
@${id}_missing tool.outcome tool=$${id} name="missing" action="continue" applied="none"
@${id}_problem tool.observe outcome=$${id}_missing pattern=$p_problem required=true
`;
 const requestText=emitSemantic([{id:'task',type:'semantic-goal.task',concept:'finish',agent:'assistant',theme:{$ref:'query'}},{id:'query',type:'semantic-goal.query',concept:'resource',name:'entry',location:'asked'}]);
 const run=await runAgent({catalogText:definitions+lookup('first',1)+lookup('second',2),requestText,executionId:'diagnostic_no_progress',limits:{maxSteps:10},invoke:({tool,operation})=>makeObservation({operation,tool:tool.name,outcome:'missing',facts:[{concept:'diagnostic',theme:operation,property:'missing'}]})});
 assert.equal(run.status,'blocked',run.detail);assert.deepEqual(run.calls.map(call=>call.tool),['first','second']);
 assert.equal(run.facts.filter(fact=>fact.concept==='diagnostic').length,2);assert.equal(run.facts.some(fact=>fact.concept==='resource'||fact.concept==='done'),false);
});
