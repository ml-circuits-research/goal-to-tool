import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCatalog,normalizeFact} from '../src/contracts.mjs';
import {createBeliefState} from '../src/state.mjs';
import {createCoverageLedger} from '../src/search.mjs';
import {runAgent} from '../src/engine.mjs';
import {makeObservation} from '../src/observations.mjs';
import {storageCatalog,datum} from './storage-fixture.mjs';
const catalog=loadCatalog(storageCatalog),scope=normalizeFact({concept:'datum'}),a=normalizeFact(datum('alice',1)),b=normalizeFact(datum('alice',2));
const page=(extra={})=>({scope,source:'archive',snapshot:'snapshot-1',observedAt:10,explicitTime:true,start:'start',authority:'store',cursor:'start',nextCursor:null,complete:true,...extra});

test('a fixed source snapshot cannot contradict a keyed identity across separate pages',()=>{
 const state=createBeliefState(catalog),coverage=createCoverageLedger();coverage.accept(page({nextCursor:'p2',complete:false}),[a],state);state.integrate([a],{observedAt:10,source:'archive'});
 const before=structuredClone(coverage.get('archive',scope));assert.throws(()=>coverage.accept(page({cursor:'p2'}),[b],state),/conflict|contradict|snapshot/i);assert.deepEqual(coverage.get('archive',scope),before);assert.equal(state.findExact(a)?.active,true);
});

test('identical overlapping rows across pages preserve one coherent covered fact',()=>{
 const state=createBeliefState(catalog),coverage=createCoverageLedger();coverage.accept(page({nextCursor:'p2',complete:false}),[a],state);state.integrate([a],{observedAt:10,source:'archive'});
 const accepted=coverage.accept(page({cursor:'p2'}),[a],state);assert.equal(accepted.restart,false);const entry=coverage.get('archive',scope);assert.equal(entry.complete,true);assert.equal(entry.seen.length,1);
});

test('confirmed value changes withdraw affected completeness while metadata refresh and current page exceptions preserve it',()=>{
 const state=createBeliefState(catalog),coverage=createCoverageLedger();coverage.accept(page(),[a],state);const first=state.integrate([a],{observedAt:10,source:'archive'});coverage.invalidateAffected(first,state,{except:{source:'archive',scope}});assert.equal(coverage.get('archive',scope).complete,true);
 const refreshed=state.integrate([a],{observedAt:11,source:'archive'});coverage.invalidateAffected(refreshed,state);assert.equal(coverage.get('archive',scope).complete,true);
 const changed=state.integrate([b],{observedAt:12,source:'writer'});coverage.invalidateAffected(changed,state);assert.ok(!coverage.get('archive',scope)?.complete);
 const empty=createCoverageLedger();empty.accept(page({snapshot:'empty'}),[],state);const added=state.integrate([datum('bob',2)],{observedAt:13,source:'writer'});empty.invalidateAffected(added,state);assert.ok(!empty.get('archive',scope)?.complete);
});

const base=await readFile(new URL('../examples/knowledge/catalog.sop',import.meta.url),'utf8');
const swapping=`
@changed fact.spec concept="changed" mode="receipt"
@changed_source fact.slot fact=$changed role="theme" datatype="string" required=true
@changed_target fact.slot fact=$changed role="property" datatype="string" required=true
@swap_intent goal.intent concept="swap"
@swap_wanted sg.pattern concept="changed" theme="alpha" property="beta"
@swap_want goal.want intent=$swap_intent order=1 pattern=$swap_wanted
@swap tool.spec name="item.swap" handler="item.swap" kind="write" cost=1 retries=0 idempotent=true
@swap_old tool.param tool=$swap name="old" variable=?old datatype="string" required=true
@swap_done sg.pattern concept="changed" theme=?old property="beta"
@swap_item sg.pattern concept="item" theme="beta" property="docs"
@swap_old_item sg.pattern concept="item" theme=?old
@swap_provide tool.provide tool=$swap pattern=$swap_done
@swap_ok tool.outcome tool=$swap name="ok" action="continue" applied="yes"
@swap_seen tool.observe outcome=$swap_ok pattern=$swap_done required=true
@swap_seen_item tool.observe outcome=$swap_ok pattern=$swap_item required=true
@swap_remove tool.invalidate outcome=$swap_ok pattern=$swap_old_item
`;
const request=`
@task semantic-goal.task concept="answer" agent=assistant theme=$after given=$complete given=$all_after depends=$before depends=$change
@change semantic-goal.task concept="swap" agent=assistant
@before semantic-goal.query concept="item" property="docs" theme=asked
@after semantic-goal.query concept="item" property="docs" theme=asked
@complete semantic-goal.preference concept="knowledge" property="coverage" theme="complete"
@all_after semantic-goal.preference concept="query" property="selection" theme="all" topic=$after
`;
test('an exhaustive query is repeated after a write changes its known source scope',async()=>{
 let changed=false;const seen=[];
 const result=await runAgent({catalogText:base+swapping,requestText:request,executionId:'coverage_after_write',clock:()=>100,invoke:async call=>{
  seen.push(call.tool.name);let facts,coverage;
  if(call.tool.name==='inventory.scan'){
   facts=[{concept:'item',theme:changed?'beta':'alpha',property:'docs'}];coverage={scope:{concept:'item',property:'docs'},source:'inventory',snapshot:changed?'s2':'s1',cursor:call.args.cursor,nextCursor:null,complete:true,observedAt:100};
  }else if(call.tool.name==='item.swap'){
   assert.equal(call.args.old,'alpha');changed=true;facts=[{concept:'item',theme:'beta',property:'docs'},{concept:'changed',theme:'alpha',property:'beta'}];
  }else if(call.tool.name==='answer.render'){
   assert.deepEqual(call.args.value,['beta']);facts=[{concept:'answer',theme:call.args.value,property:call.args.value.join(', ')}];
  }else throw Error('Unexpected tool '+call.tool.name);
  return makeObservation({operation:call.operation,tool:call.tool.name,outcome:'ok',facts,coverage});
 }});
 assert.equal(result.status,'solved',result.detail);assert.deepEqual(seen,['inventory.scan','item.swap','inventory.scan','answer.render']);assert.ok(result.facts.some(fact=>fact.concept==='answer'&&fact.property==='beta'));
});
