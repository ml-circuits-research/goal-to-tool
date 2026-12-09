import test from 'node:test';
import assert from 'node:assert/strict';
import {runStructuredExample} from '../examples/structured/run.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {unboxData} from '../src/terms.mjs';

test('nested typed settings compose two tools, execute native records and return valid structured evidence',async()=>{
 const {run,effects,received}=await runStructuredExample();
 assert.equal(run.status,'solved',run.detail);assert.deepEqual(run.calls.map(call=>call.handler),['settings.validate','settings.apply']);
 assert.equal(effects.length,1);assert.deepEqual(effects[0],{workspace:'/work/project',mode:'safe',modules:['audit','cache'],limits:{retries:2,timeout:1.25}});
 assert.equal(Array.isArray(received[0].args.input.modules),true);assert.deepEqual(received[1].args.settings,effects[0]);
 assert.ok(run.plans[0].text.includes('agent.dependency'));assert.ok(run.plans[0].text.includes('semantic-goal.info concept="value-record"'));
 for(const observation of run.observations)assert.equal(checkSemanticGoal(observation.text).ok,true);
 const applied=run.facts.find(fact=>fact.concept==='settings-applied');assert.deepEqual(unboxData(applied.property),effects[0]);
});

test('invalid nested settings fail before any tool invocation or application effect',async()=>{
 const {run,effects,received}=await runStructuredExample({invalid:true});
 assert.equal(run.status,'invalid_input',run.detail);assert.equal(run.calls.length,0);assert.deepEqual(effects,[]);assert.deepEqual(received,[]);
 assert.match(run.detail,/Settings/);
});
