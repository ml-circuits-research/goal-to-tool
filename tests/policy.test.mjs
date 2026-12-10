import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgent} from '../lib/engine.mjs';
import {emitSemantic,makeObservation} from '../lib/observations.mjs';
import {parseSop} from '../lib/sop.mjs';

const FACTS=`
@artifact fact.spec concept="artifact" mode="state"
@artifact_theme fact.slot fact=$artifact role="theme" datatype="text" required=true
@artifact_property fact.slot fact=$artifact role="property" datatype="text" required=true
@artifact_key fact.key fact=$artifact role="theme" order=1
@restricted fact.spec concept="restricted" mode="state"
@restricted_theme fact.slot fact=$restricted role="theme" datatype="text" required=true
@restricted_key fact.key fact=$restricted role="theme" order=1
@metered fact.spec concept="metered" mode="state"
@metered_theme fact.slot fact=$metered role="theme" datatype="text" required=true
@metered_key fact.key fact=$metered role="theme" order=1
@intent goal.intent concept="obtain"
@want goal.want intent=$intent order=1 pattern=$wanted
@wanted sg.pattern concept="artifact" theme=?theme
@available sg.pattern concept="artifact" theme=?value property="available"
`;
const provider=(id,cost,kind='read')=>`
@${id} tool.spec name="${id}" handler="${id}" kind="${kind}" cost=${cost} retries=0 idempotent=true
@${id}_arg tool.param tool=$${id} name="value" variable=?value datatype="text" required=true
@${id}_provide tool.provide tool=$${id} pattern=$available
@${id}_ok tool.outcome tool=$${id} name="ok" action="continue" applied="${kind==='write'?'yes':'none'}"
@${id}_observe tool.observe outcome=$${id}_ok pattern=$available required=true
`;
const request=theme=>emitSemantic([{id:'task',type:'semantic-goal.task',concept:'obtain',agent:'assistant',theme}]);
const context=facts=>emitSemantic(facts.map((fact,index)=>({id:'known_'+index,type:'semantic-goal.info',...fact})));
const invoke=({tool,args,operation})=>makeObservation({operation,tool:tool.name,outcome:'ok',facts:[{concept:'artifact',theme:args.value,property:'available'}]});

test('a conditional prohibition excludes its provider only for the matching argument and known condition',async()=>{
 const catalogText=FACTS+provider('remote',1)+provider('local',5)+`
@restricted_input sg.pattern concept="restricted" theme=?value
@forbid_remote policy.forbid tool=$remote when=$restricted_input purpose="task"
`;
 for(const [theme,expected]of [['private','local'],['public','remote']]){
  const run=await runAgent({catalogText,requestText:request(theme),contextText:context([{concept:'restricted',theme:'private'}]),invoke,executionId:'forbid_'+theme});
  assert.equal(run.status,'solved',run.detail);assert.deepEqual(run.calls.map(call=>call.tool),[expected]);
  assert.ok(run.facts.some(fact=>fact.concept==='artifact'&&fact.theme===theme&&fact.property==='available'));
 }
});

test('a conditional penalty changes provider ranking without forbidding a valid provider',async()=>{
 const catalogText=FACTS+provider('remote',1)+provider('local',5)+`
@metered_input sg.pattern concept="metered" theme=?value
@remote_penalty policy.penalty tool=$remote amount=8 when=$metered_input purpose="task"
`;
 for(const [theme,expected,cost]of [['metered-job','local',5],['normal-job','remote',1]]){
  const run=await runAgent({catalogText,requestText:request(theme),contextText:context([{concept:'metered',theme:'metered-job'}]),invoke,executionId:'penalty_'+theme});
  assert.equal(run.status,'solved',run.detail);assert.deepEqual(run.calls.map(call=>call.tool),[expected]);
  const plan=parseSop(run.plans[0].text).wires.find(wire=>wire.type==='agent.plan');assert.equal(plan.cost,cost);
 }
});

test('query acquisition cannot write by default, while an explicit scope policy can permit it',async()=>{
 const completion=`
@completed fact.spec concept="completed" mode="state"
@completed_theme fact.slot fact=$completed role="theme" datatype="text" required=true
@completed_key fact.key fact=$completed role="theme" order=1
@finish_intent goal.intent concept="finish"
@finish_want goal.want intent=$finish_intent order=1 pattern=$finish_wanted
@finish_wanted sg.pattern concept="completed" theme=?theme
@finish tool.spec name="finish" handler="finish" kind="pure" cost=1 retries=0 idempotent=true
@finish_arg tool.param tool=$finish name="value" variable=?value datatype="text" required=true
@finish_pattern sg.pattern concept="completed" theme=?value
@finish_provide tool.provide tool=$finish pattern=$finish_pattern
@finish_ok tool.outcome tool=$finish name="ok" action="continue" applied="none"
@finish_observe tool.observe outcome=$finish_ok pattern=$finish_pattern required=true
`;
 const catalogText=FACTS+provider('create',1,'write')+completion+'\n@artifact_value query.binding concept="artifact" role="property"\n';
 const requestText=emitSemantic([{id:'task',type:'semantic-goal.task',concept:'finish',agent:'assistant',theme:{$ref:'query'}},{id:'query',type:'semantic-goal.query',concept:'artifact',theme:'x'}]);
 const adapter=call=>call.tool.handler==='create'?invoke(call):makeObservation({operation:call.operation,tool:call.tool.name,outcome:'ok',facts:[{concept:'completed',theme:call.args.value}]});
 const blocked=await runAgent({catalogText,requestText,invoke:adapter,executionId:'query_write_default'});
 assert.equal(blocked.status,'blocked',blocked.detail);assert.equal(blocked.calls.length,0);assert.equal(blocked.facts.length,0);
 const permitted=await runAgent({catalogText:catalogText+'\n@allow_query_write policy.scope purpose="query" kind="write" allowed=true\n',requestText,invoke:adapter,executionId:'query_write_permitted'});
 assert.equal(permitted.status,'solved',permitted.detail);assert.deepEqual(permitted.calls.map(call=>call.tool),['create','finish']);
 assert.ok(permitted.facts.some(fact=>fact.concept==='completed'&&fact.theme==='available'));
 const direct=await runAgent({catalogText,requestText:request('x'),invoke:adapter,executionId:'direct_write_task'});
 assert.equal(direct.status,'solved',direct.detail);assert.deepEqual(direct.calls.map(call=>call.tool),['create']);
});
