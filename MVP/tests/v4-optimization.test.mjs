import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCatalog} from '../src/contracts.mjs';
import {createBeliefState} from '../src/state.mjs';
import {planNext} from '../src/planner.mjs';
import {planGlobal} from '../src/global-planner.mjs';
import {compileAuthorCatalog} from '../src/authoring.mjs';
import {runAgent} from '../src/engine.mjs';
import {validateProgress} from '../src/progress.mjs';
const globalText=await readFile(new URL('../examples/global/catalog.sop',import.meta.url),'utf8');
const globalCatalog=loadCatalog(globalText);
const service=(name,status)=>({concept:'service',theme:name,property:status});
test('persistent hypothetical siblings never mutate the common parent or each other',()=>{
 const parent=createBeliefState(globalCatalog,[service('a','stopped'),service('b','stopped')]);
 const a=parent.fork(),b=parent.fork();a.integrate([service('a','running')]);b.integrate([service('b','running')]);
 assert.equal(parent.candidates(service('a','stopped')).length,1);
 assert.equal(a.candidates(service('b','stopped')).length,1);
 assert.equal(b.candidates(service('a','stopped')).length,1);
 assert.equal(a.candidates(service('a','running')).length,1);assert.equal(b.candidates(service('b','running')).length,1);
 assert.throws(()=>parent.integrate([service('a','running')]),/forking/);
});
test('A* solves 20 independent resources without enumerating all 2^20 states',()=>{
 const facts=Array.from({length:20},(_,i)=>service('s'+i,'stopped'));
 const state=createBeliefState(globalCatalog,facts),goals=facts.map(f=>({...f,property:'running'}));
 const result=planGlobal({catalog:globalCatalog,state,goals,limits:{maxStates:100,maxDepth:25,maxGroundings:5000}});
 assert.equal(result.status,'planned',result.detail);assert.equal(result.cost,20);assert.equal(result.nodes.length,20);assert.ok(result.expansions<=25);assert.equal(state.candidates({concept:'service',property:'stopped'}).length,20);
 console.log('20-resource A*:',result.expansions,'expansions',result.groundings,'groundings');
});
const base=`@f fact.spec concept="answer" mode="state"
@field fact.slot fact=$f role="theme" datatype="string" required=true
@key fact.key fact=$f role="theme" order=1
@p sg.pattern concept="answer" theme="x"
@intent goal.intent concept="answer"
@want goal.want intent=$intent order=1 pattern=$p
`;
test('cost agenda finds a cheap provider declared after 300 expensive alternatives, with one solution allowed',()=>{
 const text=base+Array.from({length:300},(_,i)=>`@t${i} author.tool name="expensive.${i}" handler="expensive" kind="pure" cost=9 provides=$p\n`).join('')+'@cheap author.tool name="cheap" handler="cheap" kind="pure" cost=1 provides=$p\n';
 const catalog=loadCatalog(compileAuthorCatalog(text)),state=createBeliefState(catalog,[]);
 const result=planNext({catalog,state,goal:{concept:'answer',theme:'x'},limits:{maxSolutions:1}});
 assert.equal(result.status,'planned');assert.equal(result.first.tool.name,'cheap');assert.equal(result.cost,1);
});
test('authoring sugar cannot silently declare a write as successful or hide an undeclared pattern',()=>{
 assert.throws(()=>compileAuthorCatalog(base+'@bad author.tool name="bad" handler="bad" kind="write" cost=1 provides=$p\n'),/writes/);
 assert.throws(()=>compileAuthorCatalog(base+'@bad author.tool name="bad" handler="bad" kind="read" cost=1 provides=$nonexistent\n'));
});
test('summary report is explicit and avoids exporting the entire active store',async()=>{
 const catalogText=compileAuthorCatalog(base),requestText='@r semantic-goal.task concept="answer" agent=assistant given=$report\n@report semantic-goal.preference concept="execution" property="report" theme="summary"\n';
 const run=await runAgent({catalogText,requestText,contextText:'@x semantic-goal.info concept="answer" theme="x"\n',invoke:async()=>{throw Error('No call expected');}});
 assert.equal(run.status,'solved',run.detail);assert.equal(run.reportMode,'summary');assert.equal(run.stateText,'');assert.ok(run.reportOmissions.includes('history'));assert.equal(run.metrics.state.active,1);assert.deepEqual(validateProgress(run.progressText),[]);
});
