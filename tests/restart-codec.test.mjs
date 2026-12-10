import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encodeCheckpoint,decodeCheckpoint,fingerprintExecution,createMemoryJournal,sha256} from '../lib/checkpoint.mjs';
import {createFileJournal} from '../lib/journal-node.mjs';
import {parseSop,serializeCircuit} from '../lib/sop.mjs';
const identity=await fingerprintExecution({catalogText:'catalog\n',requestText:'request\n',contextText:''});
const checkpoint=(snapshot,generation=1)=>encodeCheckpoint({executionId:'restart_case',generation,identity,snapshot});

test('SOP checkpoint round-trips controller state and literal term-shaped data',async()=>{
 const snapshot={step:3,iteration:4,disabled:['remote'],attempts:[['operation-key',['signature']]],completed:['dependency'],recovery:{tool:'write',operation:'stable_operation_3',bindings:[['x','payload']]},state:{revision:5,records:[{id:'fact_1',active:false,observedAt:1000,fact:{$data:{$ref:'literal',list:[null,false,1.5,'a\nb'],__proto__:'not-an-instruction'}}}]},optional:undefined};
 snapshot.literal=Object.fromEntries([['__proto__',{constructor:'value'}],['$data',{value:'native-key'}]]);
 const text=await checkpoint(snapshot);assert.match(text,/checkpoint\.snapshot/);assert.match(text,/checkpoint\.field/);
 assert.deepEqual((await decodeCheckpoint(text,{executionId:'restart_case',identity})).snapshot,snapshot);
 assert.equal(Object.getPrototypeOf((await decodeCheckpoint(text)).snapshot.literal),Object.prototype);
});

test('execution identity includes exact catalog, request and context',async()=>{
 const base={catalogText:'a',requestText:'b',contextText:'c'},hash=await fingerprintExecution(base);
 for(const key of Object.keys(base))assert.notEqual(await fingerprintExecution({...base,[key]:base[key]+' '}),hash);
 const text=await checkpoint({x:1});await assert.rejects(decodeCheckpoint(text,{identity:hash}),/differs/);
 await assert.rejects(decodeCheckpoint(text,{executionId:'another'}),/another execution/);
});

test('checkpoint checksum detects altered snapshot data and generation',async()=>{
 const text=await checkpoint({observations:['confirmed-result']});
 await assert.rejects(decodeCheckpoint(text.replace('confirmed-result','forged-result')),/checksum/);
 await assert.rejects(decodeCheckpoint(text.replace('generation=1','generation=2')),/checksum/);
});

test('checkpoint codec rejects unsupported values, cycles and unbounded nesting',async()=>{
 const circular={};circular.self=circular;
 for(const value of [circular,new Map(),new Set(),new Date(),()=>0,Infinity])await assert.rejects(checkpoint(value));
 await assert.rejects(encodeCheckpoint({executionId:'restart_case',generation:1,identity,snapshot:{a:{b:1}}},{maxDepth:1}),/nesting/);
 await assert.rejects(encodeCheckpoint({executionId:'../outside',generation:1,identity,snapshot:{}}),/identity/);
});

test('checksummed but structurally malformed aliases and unreachable records are rejected',async()=>{
 async function resign(wires){const header=wires.find(w=>w.type==='checkpoint.snapshot'),copy={...header};delete copy.checksum;header.checksum=await sha256(serializeCircuit([copy,...wires.filter(w=>w!==header)]));return serializeCircuit(wires);}
 const wires=parseSop(await checkpoint([1,2])).wires,items=wires.filter(w=>w.type==='checkpoint.item');items[1].value=items[0].value;
 await assert.rejects(decodeCheckpoint(await resign(wires)),/aliases/);
 const other=parseSop(await checkpoint(1)).wires;other.push({id:{$ref:'orphan'},type:'checkpoint.value',kind:'number',value:99});
 await assert.rejects(decodeCheckpoint(await resign(other)),/unreachable/);
});

test('memory journal compares generations and preserves the winning checkpoint',async()=>{
 const journal=createMemoryJournal(),first=await checkpoint({step:1}),second=await checkpoint({step:2},2);
 assert.equal(await journal.load('restart_case'),null);
 await journal.save('restart_case',first,{expectedGeneration:0});
 await assert.rejects(journal.save('restart_case',first,{expectedGeneration:0}),{code:'CHECKPOINT_CONFLICT'});
 await journal.save('restart_case',second,{expectedGeneration:1});assert.equal((await journal.load('restart_case')).generation,2);
 assert.equal((await decodeCheckpoint((await journal.load('restart_case')).text)).snapshot.step,2);
});

test('filesystem journal survives reopening, validates checksums and rejects stale writers',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sop-journal-'));
 try{
  const first=await checkpoint({step:1}),second=await checkpoint({step:2},2),journal=createFileJournal(directory);
  await journal.save('restart_case',first,{expectedGeneration:0});
  const reopened=createFileJournal(directory);assert.equal((await reopened.load('restart_case')).text,first);
  await reopened.save('restart_case',second,{expectedGeneration:1});
  await assert.rejects(journal.save('restart_case',second,{expectedGeneration:1}),{code:'CHECKPOINT_CONFLICT'});
  assert.equal((await readFile(join(directory,'restart_case.checkpoint.sop'),'utf8')),second);
  assert.deepEqual(await readdir(directory),['restart_case.checkpoint.sop']);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('concurrent filesystem journal writers cannot both commit the same generation',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sop-journal-race-'));
 try{
  const first=await checkpoint({writer:'a'}),second=await checkpoint({writer:'b'});
  const outcomes=await Promise.allSettled([createFileJournal(directory).save('restart_case',first,{expectedGeneration:0}),createFileJournal(directory).save('restart_case',second,{expectedGeneration:0})]);
  assert.equal(outcomes.filter(outcome=>outcome.status==='fulfilled').length,1);
  assert.equal(outcomes.find(outcome=>outcome.status==='rejected').reason.code,'CHECKPOINT_CONFLICT');
  const stored=await createFileJournal(directory).load('restart_case');assert.equal(stored.generation,1);assert.ok([first,second].includes(stored.text));
 }finally{await rm(directory,{recursive:true,force:true});}
});
