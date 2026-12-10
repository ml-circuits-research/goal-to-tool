import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadCatalog} from '../lib/contracts.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {saturate} from '../lib/inference.mjs';
import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';
import {createRemoteFactStore,hydrateFromStore,encodeStorePacket,decodeStorePacket} from '../knowledge/fact-store.mjs';
import {listenFactStore} from '../knowledge/fact-store-server.mjs';
import {makeObservation,parseObservation,emitSemantic} from '../lib/observations.mjs';
import {storageCatalog,datum} from './storage-fixture.mjs';
import {matchRecord} from '../lib/terms.mjs';
const catalog=loadCatalog(storageCatalog),context=facts=>{const observation=parseObservation(makeObservation({operation:'input',tool:'store.input',outcome:'ok',facts}));return emitSemantic(observation.wires.slice(1));};
async function temporary(run){const directory=await mkdtemp(join(tmpdir(),'sop-facts-'));try{return await run(join(directory,'knowledge.sqlite'));}finally{await rm(directory,{recursive:true,force:true});}}

test('role and identity indexes select a tiny candidate set from twenty thousand facts',()=>{
 const state=createBeliefState(catalog,Array.from({length:20000},(_,index)=>datum('item-'+index,index,index%2?'odd':'even')));
 state.resetMetrics();const one=state.candidates({concept:'datum',theme:'item-14279'});assert.equal(one.length,1);assert.equal(one[0].fact.quantity,14279);assert.equal(state.metrics().candidateScans,1);assert.equal(state.metrics().fullScans,0);
 state.resetMetrics();assert.equal(state.candidates({concept:'datum',quantity:731}).length,1);assert.equal(state.metrics().candidateScans,1);
 state.integrate([datum('item-14279',500,'even')],{observedAt:10,source:'api'});assert.equal(state.candidates({concept:'datum',quantity:14279}).length,0);assert.equal(state.candidates({concept:'datum',quantity:500}).length,2);
 assert.throws(()=>{one[0].fact.quantity=-1;},TypeError);assert.equal(state.candidates({concept:'datum',theme:'item-14279'})[0].fact.quantity,500);
});

test('explicit scan mode preserves query meaning while exposing the full candidate scan',()=>{
 const state=createBeliefState(catalog,[datum('alice'),datum('bob')],{indexed:false}),wanted={concept:'datum',theme:'alice'};state.resetMetrics();
 const candidates=state.candidates(wanted);assert.equal(candidates.length,2);assert.deepEqual(candidates.filter(record=>matchRecord(wanted,record.fact,new Map())).map(record=>record.fact.theme),['alice']);assert.equal(state.metrics().fullScans,1);assert.equal(state.metrics().indexLookups,0);
});

test('snapshots preserve identities, support, metadata, revisions and the next identity counter',()=>{
 const state=createBeliefState(catalog,[datum('alice',12)],{initialObservedAt:20,initialSource:'import',clock:()=>30});assert.equal(saturate(catalog,state).status,'ok');
 const snapshot=state.exportSnapshot(),restored=createBeliefState(catalog,[],{snapshot,clock:()=>40});assert.deepEqual(restored.exportSnapshot(),snapshot);
 const result=restored.integrate([datum('alice',2)],{source:'api'});assert.equal(result.removed.length,3);assert.equal(restored.active().length,1);assert.equal(restored.active()[0].observedAt,40);assert.equal(restored.active()[0].source,'api');assert.equal(restored.active()[0].id,'fact_4');
 const corrupt=structuredClone(snapshot);corrupt.records[0].active=false;assert.throws(()=>createBeliefState(catalog,[],{snapshot:corrupt}),/inactive support/);
});

test('same-value observations refresh evidence time and propagate it through derived support chains',()=>{
 const state=createBeliefState(catalog,[datum('alice',12)],{initialObservedAt:10,initialSource:'import'});saturate(catalog,state);const prior=state.revision;
 assert.deepEqual(state.active().map(row=>row.observedAt),[10,10,10]);
 const update=state.integrate([datum('alice',12)],{observedAt:90,source:'api'});assert.equal(update.added.length,0);assert.equal(update.updated.length,3);assert.deepEqual(state.active().map(row=>row.observedAt),[90,90,90]);assert.equal(state.changesSince(prior).updated.length,3);
 assert.equal(saturate(catalog,state).status,'ok');assert.equal(saturate(catalog,state).matches,0);
});

test('a derived observation cannot survive the invalidation of its own supporting fact',()=>{
 const state=createBeliefState(catalog,[datum('alice',12)]),old=state.active()[0].id;
 const update=state.integrate([{concept:'high',theme:'alice'}],{support:[old],invalidate:[{concept:'datum',theme:'alice'}]});assert.equal(state.active().length,0);assert.equal(update.removed.length,2);assert.doesNotThrow(()=>createBeliefState(catalog,[],{snapshot:state.snapshot()}));
});

test('SQLite keeps SOP facts across reopening and uses persisted role and identity indexes',async()=>temporary(async path=>{
 let store=await openSqliteFactStore({path,catalog,source:'local-archive'});await store.importFacts(Array.from({length:3000},(_,i)=>datum('item-'+i,i,i%2?'odd':'even')),{observedAt:100});
 const page=await store.query({concept:'datum',quantity:2791});assert.equal(page.records.length,1);assert.equal(page.records[0].fact.theme,'item-2791');assert.equal(page.examined,1);assert.equal(page.complete,true);
 assert.ok((await store.explain({concept:'datum',quantity:2791})).some(line=>line.includes('idx_roles_lookup')));
 const generation=page.generation;await store.close();store=await openSqliteFactStore({path,catalog,source:'local-archive'});
 try{assert.equal((await store.info()).count,3000);const found=await store.query({concept:'datum',theme:'item-2791'});assert.equal(found.generation,generation);assert.equal(found.records[0].observedAt,100);}finally{await store.close();}
}));

test('paging distinguishes a partial page from a fully traversed generation and rejects stale cursors',async()=>temporary(async path=>{
 let now=10;const store=await openSqliteFactStore({path,catalog,clock:()=>now});try{
  await store.importFacts(Array.from({length:7},(_,i)=>datum('item-'+i)));let cursor=null,count=0,pages=0,snapshot=null;
  do{now+=10;const page=await store.query({concept:'datum'},{limit:3,cursor,snapshot});count+=page.records.length;pages++;if(page.cursor)assert.equal(page.complete,false);else assert.equal(page.complete,true);assert.equal(page.observedAt,10);cursor=page.nextCursor;snapshot=page.snapshot;}while(cursor);
  assert.equal(count,7);assert.equal(pages,3);
  const page=await store.query({concept:'datum'},{limit:2});await store.importFacts([datum('new')]);await assert.rejects(store.query({concept:'datum'},{cursor:page.cursor}),error=>error.code==='stale_cursor');
  const before=await store.info();await assert.rejects(store.importFacts([datum('same',1),datum('same',2)]),/Conflicting/);assert.deepEqual(await store.info(),before);
 }finally{await store.close();}
}));

test('Node and browser-compatible HTTP client use SOP only and hydrate only the requested facts',async()=>temporary(async path=>{
 const store=await openSqliteFactStore({path,catalog,source:'remote-archive'}),server=await listenFactStore({store}),seen=[];
 const remote=createRemoteFactStore({url:server.url,fetch:async(url,options)=>{seen.push(options);return fetch(url,options);}});
 try{
  await remote.importSop(context([datum('alice',12),datum('bob',1)]),{observedAt:50,source:'source-a'});
  const state=createBeliefState(catalog),page=await hydrateFromStore(state,remote,{concept:'datum',theme:'alice'});
  assert.equal(page.records.length,1);assert.equal(state.active().length,1);assert.equal(state.active()[0].source,'source-a');assert.equal(state.active()[0].observedAt,50);assert.equal(saturate(catalog,state).status,'ok');assert.equal(state.active().length,3);
  assert.ok(seen.every(call=>call.headers['Content-Type'].startsWith('text/plain')&&call.body.startsWith('@packet store.packet')));assert.equal((await remote.info()).count,2);
  await assert.rejects(remote.query({concept:'missing'}),/Undeclared/);
 }finally{await server.close();await store.close();}
}));

test('SOP transport round-trips opaque structured values and rejects envelope or stray data',()=>{
 const payload={pattern:{concept:'datum',theme:{$var:'item'}},options:{cursor:null,limit:2},literal:{$ref:'literal',nested:[1,true,null]}};
 const text=encodeStorePacket('query',payload);assert.deepEqual(decodeStorePacket(text).payload,payload);assert.throws(()=>decodeStorePacket(text,{operation:'import'}),/mismatch/);assert.throws(()=>decodeStorePacket(text+'@stray semantic-goal.info concept="unused"\n'),/Unbound/);
});
