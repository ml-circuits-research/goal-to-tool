import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog} from '../src/contracts.mjs';
import {createBeliefState} from '../src/state.mjs';
import {saturate,invalidateInference} from '../src/inference.mjs';
import {stableKey} from '../src/terms.mjs';
import {storageCatalog,datum} from './storage-fixture.mjs';
const catalog=loadCatalog(storageCatalog),closure=state=>state.active().map(row=>stableKey(row.fact)).sort();

test('one incremental addition processes only its delta and agrees with fresh full closure',()=>{
 const initial=Array.from({length:5000},(_,i)=>datum('item-'+i,1)),state=createBeliefState(catalog,initial);assert.equal(saturate(catalog,state).status,'ok');
 state.integrate([datum('new',12)]);const incremental=saturate(catalog,state),fresh=createBeliefState(catalog,[...initial,datum('new',12)]),full=saturate(catalog,fresh,{strategy:'full'});
 assert.equal(incremental.mode,'incremental');assert.equal(incremental.status,'ok');assert.equal(incremental.added.length,2);assert.ok(incremental.matches<=4);assert.ok(full.matches>=5000);assert.deepEqual(closure(state),closure(fresh));
 assert.equal(saturate(catalog,state).matches,0);invalidateInference(state);assert.ok(saturate(catalog,state).matches>=5000);
});

test('overdeleted conclusions are rederived from an unchanged alternative support',()=>{
 const alternate=storageCatalog.replace('concept="high" theme=?id','concept="high" theme="aggregate"').replace('concept="report" theme=?id','concept="report" theme="aggregate"'),c=loadCatalog(alternate),state=createBeliefState(c,[datum('alice',12),datum('bob',14)]);
 saturate(c,state);const previousHigh=state.active().find(row=>row.fact.concept==='high');assert.ok(previousHigh.support.includes(state.active().find(row=>row.fact.theme==='alice').id));
 state.integrate([],{invalidate:[{concept:'datum',theme:'alice'}]});assert.equal(state.active().filter(row=>row.mode==='derived').length,0);
 const run=saturate(c,state);assert.equal(run.mode,'incremental');assert.equal(run.status,'ok');assert.equal(run.added.length,2);
 const nextHigh=state.active().find(row=>row.fact.concept==='high'),bob=state.active().find(row=>row.fact.theme==='bob');assert.deepEqual(nextHigh.support,[bob.id]);
 const reference=createBeliefState(c,[datum('bob',14)]);saturate(c,reference,{strategy:'full'});assert.deepEqual(closure(state),closure(reference));
});

const reachability=`
@edge fact.spec concept="edge" mode="state"
@edge_from fact.slot fact=$edge role="theme" datatype="string" required=true
@edge_to fact.slot fact=$edge role="topic" datatype="string" required=true
@edge_key1 fact.key fact=$edge role="theme" order=1
@edge_key2 fact.key fact=$edge role="topic" order=2
@path fact.spec concept="path" mode="derived"
@path_from fact.slot fact=$path role="theme" datatype="string" required=true
@path_to fact.slot fact=$path role="topic" datatype="string" required=true
@path_key1 fact.key fact=$path role="theme" order=1
@path_key2 fact.key fact=$path role="topic" order=2
@direct rule.spec name="direct"
@e sg.pattern concept="edge" theme=?a topic=?b
@p sg.pattern concept="path" theme=?a topic=?b
@direct_when rule.when rule=$direct order=1 pattern=$e
@direct_then rule.then rule=$direct pattern=$p
@transitive rule.spec name="transitive"
@p1 sg.pattern concept="path" theme=?a topic=?b
@e2 sg.pattern concept="edge" theme=?b topic=?c
@p2 sg.pattern concept="path" theme=?a topic=?c
@transitive_when1 rule.when rule=$transitive order=1 pattern=$p1
@transitive_when2 rule.when rule=$transitive order=2 pattern=$e2
@transitive_then rule.then rule=$transitive pattern=$p2
`;
const edge=(theme,topic)=>({concept:'edge',theme,topic});
test('recursive joins preserve full-closure equivalence across insertion and deletion with alternate paths',()=>{
 const c=loadCatalog(reachability),initial=[edge('a','b'),edge('b','c'),edge('a','d'),edge('d','c')],state=createBeliefState(c,initial);assert.equal(saturate(c,state).status,'ok');
 state.integrate([edge('c','e')]);assert.equal(saturate(c,state).status,'ok');const reference=createBeliefState(c,[...initial,edge('c','e')]);saturate(c,reference,{strategy:'full'});assert.deepEqual(closure(state),closure(reference));
 state.integrate([],{invalidate:[edge('b','c')]});assert.equal(saturate(c,state).status,'ok');const remaining=createBeliefState(c,[edge('a','b'),edge('a','d'),edge('d','c'),edge('c','e')]);saturate(c,remaining,{strategy:'full'});assert.deepEqual(closure(state),closure(remaining));
});

test('delta anchors respect an evidence-filtered view instead of bypassing its candidates',()=>{
 const state=createBeliefState(catalog,[],{clock:()=>1}),view={get revision(){return state.revision;},active:()=>state.active().filter(row=>row.observedAt>=10),candidates:pattern=>state.candidates(pattern).filter(row=>row.observedAt>=10),integrate:(...args)=>state.integrate(...args),changesSince:(...args)=>state.changesSince(...args),getRecord:(...args)=>state.getRecord(...args)};
 assert.equal(saturate(catalog,view).status,'ok');state.integrate([datum('old',12)],{observedAt:1});assert.equal(saturate(catalog,view).status,'ok');assert.equal(state.active().filter(row=>row.mode==='derived').length,0);
 state.integrate([datum('old',12)],{observedAt:12});assert.equal(saturate(catalog,view).status,'ok');assert.deepEqual(state.active().filter(row=>row.mode==='derived').map(row=>row.fact.theme),['old','old']);
 state.integrate([datum('new',12)],{observedAt:12});assert.equal(saturate(catalog,view).status,'ok');assert.deepEqual(state.active().filter(row=>row.mode==='derived').map(row=>row.fact.theme),['old','old','new','new']);
});

test('restoring a snapshot safely initializes incremental caches from the restored active state',()=>{
 const state=createBeliefState(catalog,[datum('a',12)]);saturate(catalog,state);const restored=createBeliefState(catalog,[],{snapshot:state.snapshot()});restored.integrate([datum('b',13)]);assert.equal(saturate(catalog,restored).status,'ok');const fresh=createBeliefState(catalog,[datum('a',12),datum('b',13)]);saturate(catalog,fresh);assert.deepEqual(closure(restored),closure(fresh));
});

test('fresh alternative proofs replace stale hidden supports without losing identity or dependent inference',async()=>{
 const {createFreshnessView}=await import('../src/freshness.mjs');
 const alternate=storageCatalog.replace('concept="high" theme=?id','concept="high" theme="aggregate"').replace('concept="report" theme=?id','concept="report" theme="aggregate"'),c=loadCatalog(alternate);
 let now=5;const state=createBeliefState(c,[datum('old',12)],{initialObservedAt:1,clock:()=>now});
 const controls={get:key=>key==='knowledge.max-age'?10:key==='knowledge.freshness'?'known':null},view=createFreshnessView(state,controls,{clock:()=>now});
 assert.equal(saturate(c,view).status,'ok');const originalHigh=state.active().find(row=>row.fact.concept==='high'),old=state.active().find(row=>row.fact.theme==='old');
 state.integrate([],{invalidate:[{concept:'report',theme:'aggregate'}]});now=100;
 assert.equal(view.active().length,0);state.integrate([datum('fresh',12)],{observedAt:100,source:'fresh-api'});
 const run=saturate(c,view);assert.equal(run.status,'ok',run.detail);assert.ok(run.rounds<=3);assert.equal(run.added.length,1);
 const fresh=state.active().find(row=>row.fact.theme==='fresh'),high=state.active().find(row=>row.fact.concept==='high'),report=view.active().find(row=>row.fact.concept==='report');
 assert.equal(high.id,originalHigh.id);assert.deepEqual(high.support,[fresh.id]);assert.equal(high.observedAt,100);assert.ok(report);assert.equal(report.observedAt,100);
 state.integrate([],{invalidate:[{concept:'datum',theme:'old'}]});assert.equal(state.getRecord(old.id).active,false);assert.equal(state.getRecord(high.id).active,true);
 assert.doesNotThrow(()=>createBeliefState(c,[],{snapshot:state.snapshot()}));
 state.integrate([],{invalidate:[{concept:'datum',theme:'fresh'}]});assert.equal(state.getRecord(high.id).active,false);assert.equal(state.getRecord(report.id).active,false);
});

test('same-fact inference support replacement cannot introduce a cycle and is atomic',()=>{
 const state=createBeliefState(catalog,[datum('a',12)]);saturate(catalog,state);const high=state.active().find(row=>row.fact.concept==='high'),report=state.active().find(row=>row.fact.concept==='report'),before=state.snapshot();
 assert.throws(()=>state.integrate([high.fact],{source:'inference',support:[report.id]}),/support cycle/);assert.deepEqual(state.snapshot(),before);
});
