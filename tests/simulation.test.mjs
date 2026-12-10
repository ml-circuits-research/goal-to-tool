import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createSimulation,caseSchemas} from '../lib/simulation.mjs';
import {loadCatalog,validateFact} from '../lib/contracts.mjs';
import {parseObservation} from '../lib/observations.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {parseSop,validateWires} from '../lib/sop.mjs';
const read=p=>fs.readFile(new URL('../'+p,import.meta.url),'utf8');
const catalog=loadCatalog(await read('catalog/tools.sop'));
const tool=name=>catalog.tools.find(t=>t.name===name);
const state=(text='abc')=>'@root simulation.directory path="/"\n@work simulation.directory path="/work"\n@f simulation.file path="/work/input.txt" text='+JSON.stringify(text)+' version=1\n';
async function call(sim,name,args,operation='op_'+sim.calls.length){
 const text=await sim.invoke({tool:tool(name),args,operation});
 assert.equal(checkSemanticGoal(text).ok,true);const observation=parseObservation(text,{operation,tool:name});
 observation.facts.forEach(f=>validateFact(f,catalog));return observation;
}

test('every supplied fixture has valid semantic-goal inputs and separately parsed simulation data',async()=>{
 const cases=parseSop(await read('examples/scenarios.sop')).wires;assert.equal(cases.length,20);assert.deepEqual(validateWires(cases,caseSchemas),[]);
 for(const c of cases){const base='examples/'+c.folder+'/';assert.equal(checkSemanticGoal(await read(base+'request.sop')).ok,true,c.folder);assert.equal(checkSemanticGoal(await read(base+'context.sop'),{mode:'context'}).ok,true,c.folder);createSimulation({stateText:await read(base+'state.sop'),eventsText:await read(base+'events.sop')});}
});
test('write/read returns actual Unicode bytes and repeated operation identity does not repeat effect',async()=>{
 const sim=createSimulation({stateText:state()}),args={path:'/work/result.txt',text:'Salut, lume.\nΩ\n'};
 const first=await call(sim,'fs.write',args,'stable_write'),second=await call(sim,'fs.write',args,'stable_write');
 assert.equal(first.outcome,'ok');assert.deepEqual(first.facts,second.facts);assert.equal(sim.effects.length,1);
 const value=(await call(sim,'fs.read',{path:args.path})).facts.find(f=>f.concept==='content');assert.equal(value.property,args.text);assert.equal(value.quantity,1);
 await assert.rejects(()=>call(sim,'fs.write',{...args,text:'different'},'stable_write'),/identity reused/);
});
test('recursive directory creation changes the state required for subsequent writes',async()=>{
 const sim=createSimulation({stateText:state()});
 assert.equal((await call(sim,'fs.write',{path:'/new/deep/result.txt',text:'x'})).outcome,'denied');
 await call(sim,'fs.mkdir',{path:'/new/deep'});await call(sim,'fs.write',{path:'/new/deep/result.txt',text:'x'});
 assert.ok(sim.snapshot().directories.includes('/new'));assert.equal(sim.snapshot().files.find(f=>f.path==='/new/deep/result.txt').text,'x');
});
test('a source-version conflict provides the changed content and prevents stale copying',async()=>{
 const sim=createSimulation({stateText:state('old'),eventsText:'@change simulation.event handler="fs.copy" occurrence=1 kind="change" path="/work/input.txt" text="new"\n'});
 const stale=await call(sim,'fs.copy',{source:'/work/input.txt',destination:'/work/copy.txt',version:1});
 assert.equal(stale.outcome,'conflict');assert.equal(sim.effects.length,0);assert.ok(stale.facts.some(f=>f.concept==='content'&&f.quantity===2&&f.property==='new'));
 assert.equal((await call(sim,'fs.copy',{source:'/work/input.txt',destination:'/work/copy.txt',version:2})).outcome,'ok');
 assert.equal(sim.snapshot().files.find(f=>f.path==='/work/copy.txt').text,'new');
 assert.equal((await call(sim,'fs.delete',{path:'/work/input.txt',version:1})).outcome,'conflict');assert.ok(sim.snapshot().files.some(f=>f.path==='/work/input.txt'));
});
test('file discovery retains all matches and whitespace path observations remain valid',async()=>{
 const sim=createSimulation({stateText:state()+'@a simulation.directory path="/other"\n@b simulation.file path="/other/input.txt" text="other" version=1\n'});
 const result=await call(sim,'fs.find',{name:'input.txt'});assert.deepEqual(result.facts.map(f=>f.location),['/other/input.txt','/work/input.txt']);
 await call(sim,'fs.write',{path:'/work/my file.txt',text:'spaced path'});
 const found=await call(sim,'fs.find',{name:'my%20file.txt'});assert.equal(found.facts[0].location,'/work/my file.txt');
 const readback=await call(sim,'fs.read',{path:'/work/my file.txt'});assert.equal(readback.facts[0].property,'spaced path');
});
test('command handlers compute sort, newline count and the known SHA256 of abc',async()=>{
 const sim=createSimulation({stateText:state('pear\napple\nbanana\n')});
 const sorted=await call(sim,'cmd.sort',{path:'/work/input.txt',version:1});assert.equal(sorted.facts[0].property,'apple\nbanana\npear\n');
 assert.equal((await call(sim,'cmd.count',{path:'/work/input.txt',version:1})).facts[0].quantity,3);
 const digestSim=createSimulation({stateText:state('abc')});
 const local=await call(digestSim,'cmd.hash.local',{path:'/work/input.txt',version:1});
 const remote=await call(digestSim,'cmd.hash.remote',{path:'/work/input.txt',version:1});
 assert.equal(local.facts[0].property,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');assert.deepEqual(local.facts,remote.facts);
});
test('CSV summation uses the requested column, quoted fields, integer arithmetic and explicit failure',async()=>{
 const sim=createSimulation({stateText:state('name,amount\n"red, item",12\nblue,8\ngreen,-3\n')});
 assert.equal((await call(sim,'cmd.sum',{path:'/work/input.txt',version:1,column:'amount'})).facts[0].quantity,17);
 assert.equal((await call(sim,'cmd.sum',{path:'/work/input.txt',version:1,column:'missing'})).outcome,'bad_data');
 const overflow=createSimulation({stateText:state('amount\n9007199254740991\n1\n')});assert.equal((await call(overflow,'cmd.sum',{path:'/work/input.txt',version:1,column:'amount'})).outcome,'bad_data');
});
test('uncertain committed write is reconciled by its operation identity without another effect',async()=>{
 const sim=createSimulation({stateText:state(),eventsText:'@uncertain simulation.event handler="fs.write" occurrence=1 kind="uncertain"\n'});
 assert.equal((await call(sim,'fs.write',{path:'/work/result.txt',text:'once'},'write_1')).outcome,'uncertain');
 const confirmation=await call(sim,'operation.status',{operation:'write_1'},'status_1');assert.equal(confirmation.outcome,'ok');assert.ok(confirmation.facts.some(f=>f.concept==='operation'&&f.theme==='write_1'&&f.property==='confirmed'));
 assert.ok(confirmation.facts.some(f=>f.concept==='content'&&f.property==='once'));assert.equal(sim.effects.length,1);
});
test('lost receipt leaves the real effect present but reports an unknown outcome honestly',async()=>{
 const sim=createSimulation({stateText:state(),eventsText:'@lost simulation.event handler="fs.write" occurrence=1 kind="lost"\n'});
 await call(sim,'fs.write',{path:'/work/result.txt',text:'exists'},'write_1');
 assert.equal((await call(sim,'operation.status',{operation:'write_1'})).outcome,'unknown');assert.equal(sim.effects.length,1);assert.ok(sim.snapshot().files.some(f=>f.path==='/work/result.txt'));
});
test('generic transient incidents affect only the specified occurrence',async()=>{
 const sim=createSimulation({stateText:state(),eventsText:'@busy simulation.event handler="fs.read" occurrence=1 kind="fail" outcome="busy"\n'});
 assert.equal((await call(sim,'fs.read',{path:'/work/input.txt'})).outcome,'busy');assert.equal((await call(sim,'fs.read',{path:'/work/input.txt'})).outcome,'ok');assert.equal(sim.effects.length,0);
});
test('an injected task is structurally semantic-goal but cannot be accepted as an observation',async()=>{
 const sim=createSimulation({stateText:state(),eventsText:'@bad simulation.event handler="fs.read" occurrence=1 kind="invalid"\n'});
 const text=await sim.invoke({tool:tool('fs.read'),args:{path:'/work/input.txt'},operation:'bad'});assert.equal(checkSemanticGoal(text).ok,true);assert.throws(()=>parseObservation(text),/tool-result/);assert.equal(sim.effects.length,0);
});
