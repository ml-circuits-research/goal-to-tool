import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCatalog} from '../lib/contracts.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {planNext} from '../lib/planner.mjs';
import {planGlobal} from '../lib/global-planner.mjs';
import {compileAuthorCatalog} from '../lib/authoring.mjs';
import {runAgent} from '../lib/engine.mjs';
import {validateProgress} from '../lib/progress.mjs';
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

const proofCatalog=base+`
@scope fact.spec concept="revision-stamp" mode="receipt"
@stamp_left fact.slot fact=$scope role="left" datatype="string" required=true
@stamp_right fact.slot fact=$scope role="right" datatype="string" required=true
@stamp_origin fact.slot fact=$scope role="origin" datatype="string" required=true
@matching kb.pattern concept="revision-stamp" left=?revision right=?revision
@result kb.pattern concept="answer" theme=?revision
@r tool.spec name="assessment.finish" handler="finish" kind="pure" cost=1 retries=0 idempotent=true
@revision tool.param tool=$r name="revision" datatype="string" variable=?revision required=true
@n1 tool.need tool=$r order=1 pattern=$matching
@n2 tool.need tool=$r order=2 pattern=$matching
@done tool.provide tool=$r pattern=$result
@ok tool.outcome tool=$r name="ok" action="continue" applied="none"
@observation tool.observe outcome=$ok pattern=$result required=true
`;
const stamp=(left,right=left,origin='registry')=>({concept:'revision-stamp',left,right,origin});
function compareProofs(catalog,state,revision,options={}){
 const settings={catalog,state,goal:{concept:'answer',theme:revision,polarity:'positive'},...options};
 const off=planNext(settings),on=planNext({...settings,shareGroundedFacts:true});
 assert.equal(on.status,off.status);
 assert.deepEqual(on.nodes,off.nodes);
 assert.deepEqual(on.proof,off.proof);
 assert.deepEqual(on.first,off.first);
 assert.deepEqual(on.failure,off.failure);
 return {off,on};
}
test('grounded match reuse preserves proof identities and observes retraction, aliasing and revision changes',()=>{
 const catalog=loadCatalog(compileAuthorCatalog(proofCatalog)),state=createBeliefState(catalog,[stamp('r1')]);
 const {off,on}=compareProofs(catalog,state,'r1');
 assert.equal(on.status,'planned');
 assert.equal(on.sharedGroundedFacts,1);
 assert.equal(on.expansions,off.expansions-1);
 state.integrate([stamp('r2','r3')],{invalidate:[stamp('r1')]});
 for(const revision of ['r1','r2']){
  const {on}=compareProofs(catalog,state,revision);
  assert.equal(on.status,'blocked');
  assert.equal(on.sharedGroundedFacts,0);
 }
 state.integrate([stamp('r2')]);
 assert.equal(compareProofs(catalog,state,'r2').on.status,'planned');
 assert.equal(compareProofs(catalog,state,'r2',{shouldStop:()=>true}).on.status,'budget');
});
test('grounded sharing leaves multiple supports and declared producer alternatives untouched',()=>{
 const catalog=loadCatalog(compileAuthorCatalog(proofCatalog));
 const multiple=createBeliefState(catalog,[stamp('r1'),stamp('r1','r1','secondary')]);
 const {on,off}=compareProofs(catalog,multiple,'r1');
 assert.equal(on.status,'planned');
 assert.equal(on.sharedGroundedFacts,0);
 assert.equal(on.expansions,off.expansions);

 const catalogWithProducer=loadCatalog(compileAuthorCatalog(proofCatalog+`
@fixed kb.pattern concept="revision-stamp" left="r1" right="r1" origin="alternative"
@producer author.tool name="revision.producer" handler="producer" kind="pure" cost=0 provides=$fixed
`));
 const state=createBeliefState(catalogWithProducer,[stamp('r1')]);
 for(const disabled of [new Set(),new Set([[...catalogWithProducer.tools.values()].find(tool=>tool.name==='revision.producer').id])]){
  const {on,off}=compareProofs(catalogWithProducer,state,'r1',{disabled});
  assert.equal(on.status,'planned');
  assert.equal(on.sharedGroundedFacts,0);
  assert.equal(on.expansions,off.expansions);
 }
 assert.equal(compareProofs(catalogWithProducer,createBeliefState(catalogWithProducer),'r1').on.first.tool.name,'revision.producer');
});
