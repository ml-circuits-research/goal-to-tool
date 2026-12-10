import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runAgent,runtimeSchemas} from '../lib/engine.mjs';
import {createSimulation,caseSchemas,fixtureSchemas} from '../lib/simulation.mjs';
import {parseSop,serializeCircuit,validateWires} from '../lib/sop.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {makeObservation} from '../lib/observations.mjs';
import {schemasText} from '../lib/contracts.mjs';
import {runSchemas,worldCircuit} from '../lib/reporting.mjs';
import {validateProgress} from '../lib/progress.mjs';

const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
async function save(path,text){const url=new URL(path,root);await mkdir(new URL('.',url),{recursive:true});await writeFile(url,text);}
function assertSop(text,schemas){const errors=validateWires(parseSop(text).wires,schemas);if(errors.length)throw Error(errors.join('; '));}
function assertSemantic(text,mode='circuit'){const result=checkSemanticGoal(text,{mode});if(!result.ok)throw Error(result.findings.map(f=>f.code).join('; '));}
function assertRefs(text){const wires=parseSop(text).wires,ids=new Set(wires.map(w=>w.id.$ref));for(const wire of wires)for(const [key,value]of Object.entries(wire))if(key!=='id')for(const item of Array.isArray(value)?value:[value])if(item?.$ref&&!ids.has(item.$ref))throw Error('Unresolved circuit reference '+item.$ref);}

const catalogText=await read('catalog/tools.sop'),manifest=await read('examples/scenarios.sop');
assertSop(manifest,caseSchemas);
const cases=parseSop(manifest).wires,rows=[],records=[];
for(const scenario of cases){
 if(!/^\d{2}_[a-z0-9_]+$/.test(scenario.folder))throw Error('Invalid local scenario folder');
 const source='examples/'+scenario.folder+'/',destination='runs/'+scenario.folder+'/';
 const [requestText,contextText,stateText,eventsText]=await Promise.all(['request.sop','context.sop','state.sop','events.sop'].map(name=>read(source+name)));
 assertSemantic(requestText);assertSemantic(contextText,'context');
 const simulation=createSimulation({stateText,eventsText}),started=performance.now();
 const result=await runAgent({catalogText,requestText,contextText,invoke:simulation.invoke,executionId:'demo_'+scenario.folder,limits:{maxSteps:scenario.maxSteps}});
 const milliseconds=Math.round((performance.now()-started)*1000)/1000;
 await rm(new URL(destination,root),{recursive:true,force:true});
 assertSop(result.reportText,runtimeSchemas);assertSop(result.traceText,runtimeSchemas);assertSemantic(result.stateText);
 await save(destination+'report.sop',result.reportText);
 await save(destination+'events.sop',result.traceText);
 await save(destination+'beliefs.sop',result.stateText);
 const progressErrors=validateProgress(result.progressText);if(progressErrors.length)throw Error(progressErrors.join('; '));await save(destination+'progress.sop',result.progressText);
 const world=worldCircuit(simulation.snapshot());assertSop(world,fixtureSchemas);await save(destination+'world.sop',world);
 for(const plan of result.plans){
  const name=String(plan.iteration+1).padStart(3,'0');
  assertSop(plan.text,runtimeSchemas);assertRefs(plan.text);
  await save(destination+'iterations/'+name+'.plan.sop',plan.text);
  const call=result.calls.find(c=>c.iteration===plan.iteration),observation=call&&result.observations.find(o=>o.operation===call.operation);
  if(observation){assertSemantic(observation.text);await save(destination+'iterations/'+name+'.observation.sop',observation.text);}
 }
 for(const [index,effect]of simulation.effects.entries()){
  const call=result.calls.find(c=>c.operation===effect.operation);
  const text=makeObservation({operation:effect.operation,tool:call.tool,outcome:'ok',facts:effect.facts});
  assertSemantic(text);await save(destination+'actual-effects/'+String(index+1).padStart(3,'0')+'.sop',text);
 }
 const row={id:{$ref:'result_'+scenario.folder},type:'simulation.result',folder:scenario.folder,title:scenario.title,expected:scenario.expected,status:result.status,statusMatches:result.status===scenario.expected,calls:result.steps,plans:result.plans.length,observations:result.observations.length,mutations:simulation.effects.length,milliseconds};
 rows.push(row);records.push({scenario,result,row,requestText});
 console.log(scenario.folder.padEnd(31),result.status.padEnd(20),String(result.steps).padStart(2)+' calls',row.statusMatches?'OK':'MISMATCH');
}
const summary=serializeCircuit(rows);assertSop(summary,runSchemas);await save('runs/summary.sop',summary);
await save('schemas/runs.sop','# run-report profile 3.0.0\n'+schemasText(runSchemas,'runs_schema_'));

let doc='# The 20 file scenarios\n\nThe `node scripts/demo.mjs` command generates this document by running the engine and simulator. The simulator applies file changes to its virtual filesystem in memory. The trace records the semantic-goal circuit produced by each call.\n\n';
doc+='The [scenario manifest](../../examples/scenarios.sop) declares the expected result for verification. The demo runner uses the `expected` field to check the result after execution. The simulator holds the world state and incidents. The engine receives the request, context, and call results.\n\n';
doc+='| Case | Observed status | Calls | Applied changes |\n|---|---|---:|---:|\n';
for(const {scenario,row}of records)doc+='| '+scenario.folder.slice(0,2)+' — '+scenario.title+' | `'+row.status+'` | '+row.calls+' | '+row.mutations+' |\n';
doc+='\nAll '+rows.filter(r=>r.statusMatches).length+'/'+rows.length+' observed statuses match their expected results. The [20 scenario tests](../../tests/scenarios.test.mjs) also check file contents and versions, calculation results, the order and uniqueness of changes, and the agent’s knowledge state.\n\n';
doc+='In the [SOP summary](../../runs/summary.sop), `milliseconds` measures one local engine run with in-memory adapters. The timing interval starts after fixture loading and ends before report writing.\n\n';
doc+='## Inspect a scenario\n\nThe `request.sop` file contains the semantic input, and `context.sop` contains the information initially available to the agent. The `state.sop` file defines the initial virtual world, and `events.sop` injects incidents at specific calls. In the generated results, `beliefs.sop` records what the agent could confirm, and `world.sop` records the simulator state. In case 16 the simulator applies the write and loses the receipt, leaving the agent unable to confirm it.\n\n';
doc+='Each `iterations/NNN.plan.sop` file contains the circuit compiled for that iteration. The engine executes only the call marked `selected=true`. The matching `NNN.observation.sop` file preserves the response as received. In case 17, the observation protocol rejects the response because it contains a semantic-goal task where it expects a tool result. The `actual-effects` directory contains the simulator’s verification log, which is private to the simulator.\n\n';
for(const {scenario,result,requestText}of records){
 const example='../../examples/'+scenario.folder+'/',run='../../runs/'+scenario.folder+'/';
 doc+='## '+scenario.folder.slice(0,2)+'. '+scenario.title+'\n\n';
 doc+='```sop\n'+requestText.trim()+'\n```\n\n';
 doc+='**Result** `'+result.status+'` with '+result.steps+(result.steps===1?' call.':' calls.')+(result.detail?' Reported detail — '+result.detail+'.':'')+'\n\n';
 doc+='**Calls made** '+(result.calls.length?result.calls.map(c=>'`'+c.tool+'`').join(' → '):'no calls')+'.\n\n';
 doc+='[Initial context]('+example+'context.sop) · [Initial world]('+example+'state.sop) · [Incidents]('+example+'events.sop) · [Report]('+run+'report.sop) · [Log]('+run+'events.sop) · [Obligations and evidence]('+run+'progress.sop) · [Final knowledge]('+run+'beliefs.sop) · [Final world]('+run+'world.sop)\n\n';
 if(result.plans.length){doc+='| Iteration | Selected call | Circuit | Observation |\n|---:|---|---|---|\n';for(const p of result.plans){const n=String(p.iteration+1).padStart(3,'0');doc+='| '+(p.iteration+1)+' | `'+p.selected+'` | [SOP]('+run+'iterations/'+n+'.plan.sop) | [semantic-goal]('+run+'iterations/'+n+'.observation.sop) |\n';}doc+='\n';}
}
await save('docs/examples/files.md',doc);
console.log('Artifacts: '+fileURLToPath(new URL('runs/',root)));
if(rows.some(r=>!r.statusMatches))process.exitCode=1;
