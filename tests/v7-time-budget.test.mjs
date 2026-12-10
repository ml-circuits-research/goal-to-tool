import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgent} from '../lib/engine.mjs';
import {createMemoryJournal} from '../lib/checkpoint.mjs';
import {makeNativeObservation} from '../lib/native-facts.mjs';
const catalogText=`
@ready fact.spec concept="ready" mode="state"
@rname fact.slot fact=$ready role="name" datatype="string" required=true
@rkey fact.key fact=$ready role="name" order=1
@done fact.spec concept="done" mode="receipt"
@dname fact.slot fact=$done role="name" datatype="string" required=true
@intent goal.intent concept="finish"
@want kb.pattern concept="done" name=?theme
@goal goal.want intent=$intent order=1 pattern=$want
@prepare tool.spec name="prepare" handler="prepare" kind="read" cost=1 retries=0 idempotent=true
@param1 tool.param tool=$prepare name="name" variable=?name datatype="string" required=true
@p kb.pattern concept="ready" name=?name
@provide1 tool.provide tool=$prepare pattern=$p
@ok1 tool.outcome tool=$prepare name="ok" action="continue" applied="none"
@observe1 tool.observe outcome=$ok1 pattern=$p required=true
@finish tool.spec name="finish" handler="finish" kind="pure" cost=1 retries=0 idempotent=true
@param2 tool.param tool=$finish name="name" variable=?name datatype="string" required=true
@need tool.need tool=$finish order=1 pattern=$p
@d kb.pattern concept="done" name=?name
@provide2 tool.provide tool=$finish pattern=$d
@ok2 tool.outcome tool=$finish name="ok" action="continue" applied="none"
@observe2 tool.observe outcome=$ok2 pattern=$d required=true
`;
const requestText='@t semantic-goal.task concept="finish" agent=assistant theme="case"\n';
test('a cooperative slice that expires before planning dispatches no tool',async()=>{
 let ticks=0,calls=0;const result=await runAgent({catalogText,requestText,limits:{timeBudgetMs:1},monotonicClock:()=>ticks++?10:0,invoke:()=>{calls++;}});
 assert.equal(result.status,'budget');assert.equal(result.steps,0);assert.equal(calls,0);assert.match(result.detail,/time slice/);
});
test('time exhaustion after one observation preserves evidence and journal resume does not repeat it',async()=>{
 let time=0;const seen=[],journal=createMemoryJournal();
 const invoke=async({tool,args,operation})=>{seen.push(tool.name);if(tool.name==='prepare')time=50;return makeNativeObservation({tool:tool.name,operation,outcome:'ok',facts:[{concept:tool.name==='prepare'?'ready':'done',name:args.name}]});};
 const options={catalogText,requestText,executionId:'sliced_execution',journal,limits:{timeBudgetMs:20},monotonicClock:()=>time,invoke};
 const first=await runAgent(options);assert.equal(first.status,'budget',first.detail);assert.equal(first.steps,1);assert.ok(first.facts.some(f=>f.concept==='ready'));
 time=0;const second=await runAgent({...options,resume:'require'});assert.equal(second.status,'solved',second.detail);assert.deepEqual(seen,['prepare','finish']);
});
test('semantic-goal time preferences cannot exceed the host slice cap',async()=>{
 let ticks=0;const result=await runAgent({catalogText,requestText:requestText.trimEnd()+' given=$p\n@p semantic-goal.preference concept="execution" property="time-budget" quantity=1 unit="second"\n',limits:{timeBudgetMs:1},monotonicClock:()=>ticks++?5:0,invoke:()=>{throw Error('unreachable');}});assert.equal(result.status,'budget',result.detail);assert.equal(result.steps,0);
});
