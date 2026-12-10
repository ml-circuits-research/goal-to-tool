import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {runAgent,runtimeSchemas} from '../lib/engine.mjs';
import {createWorkspaceSimulation,workspaceFixtureSchemas,workspaceCaseSchemas,workspaceWorldCircuit} from '../lib/workspace-simulation.mjs';
import {parseSop,serializeCircuit,validateWires} from '../lib/sop.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {makeObservation} from '../lib/observations.mjs';
import {schemasText} from '../lib/contracts.mjs';
import {runSchemas} from '../lib/reporting.mjs';
import {validateProgress} from '../lib/progress.mjs';

const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
async function save(path,text){const url=new URL(path,root);await mkdir(new URL('.',url),{recursive:true});await writeFile(url,text);}
function assertSop(text,schemas){const errors=validateWires(parseSop(text).wires,schemas);if(errors.length)throw Error(errors.join('; '));}
function assertSemantic(text,mode='circuit'){const checked=checkSemanticGoal(text,{mode});if(!checked.ok)throw Error(checked.findings.map(item=>item.code).join('; '));}

const catalogText=await read('examples/workspace/catalog.sop'),manifest=await read('examples/workspace/scenarios.sop');
assertSop(manifest,workspaceCaseSchemas);
const rows=[];
for(const scenario of parseSop(manifest).wires){
 if(!/^\d{2}_[a-z_]+$/.test(scenario.folder))throw Error('Invalid workspace scenario folder');
 const source='examples/workspace/'+scenario.folder+'/',destination='runs/workspace/'+scenario.folder+'/';
 const [requestText,contextText,stateText,eventsText]=await Promise.all(['request.sop','context.sop','state.sop','events.sop'].map(name=>read(source+name)));
 assertSemantic(requestText);assertSemantic(contextText,'context');
 const simulation=createWorkspaceSimulation({stateText,eventsText}),started=performance.now();
 const result=await runAgent({catalogText,requestText,contextText,invoke:simulation.invoke,executionId:'workspace_'+scenario.folder,limits:{maxSteps:scenario.maxSteps}});
 const milliseconds=Math.round((performance.now()-started)*1000)/1000;
 await rm(new URL(destination,root),{recursive:true,force:true});
 assertSop(result.reportText,runtimeSchemas);assertSop(result.traceText,runtimeSchemas);assertSemantic(result.stateText);
 await save(destination+'report.sop',result.reportText);await save(destination+'events.sop',result.traceText);await save(destination+'beliefs.sop',result.stateText);
 const world=workspaceWorldCircuit(simulation.snapshot());assertSop(world,workspaceFixtureSchemas);await save(destination+'world.sop',world);
 for(const plan of result.plans){
  const index=String(plan.iteration+1).padStart(3,'0');assertSop(plan.text,runtimeSchemas);await save(destination+'iterations/'+index+'.plan.sop',plan.text);
  const call=result.calls.find(call=>call.iteration===plan.iteration),observation=call&&result.observations.find(observation=>observation.operation===call.operation);
  if(observation){assertSemantic(observation.text);await save(destination+'iterations/'+index+'.observation.sop',observation.text);}
 }
 for(const [index,effect]of simulation.effects.entries()){
  const call=result.calls.find(call=>call.operation===effect.operation);
  const text=makeObservation({operation:effect.operation,tool:call.tool,outcome:'ok',facts:effect.facts});assertSemantic(text);
  await save(destination+'actual-effects/'+String(index+1).padStart(3,'0')+'.sop',text);
 }
 if(result.progressText){const errors=validateProgress(result.progressText);if(errors.length)throw Error(errors.join('; '));await save(destination+'progress.sop',result.progressText);}
 const row={id:{$ref:'workspace_'+scenario.folder},type:'simulation.result',folder:scenario.folder,title:scenario.title,expected:scenario.expected,status:result.status,statusMatches:result.status===scenario.expected,calls:result.steps,plans:result.plans.length,observations:result.observations.length,mutations:simulation.effects.length,milliseconds};
 rows.push(row);
 console.log(scenario.folder.padEnd(25),result.status.padEnd(20),result.steps+' calls',row.statusMatches?'OK':'MISMATCH');
}
const summary=serializeCircuit(rows);assertSop(summary,runSchemas);await save('runs/workspace/summary.sop',summary);
await save('schemas/workspace-simulation.sop','# workspace-fixtures profile 3.0.0\n'+schemasText({...workspaceFixtureSchemas,...workspaceCaseSchemas},'workspace_simulation_schema_'));
if(rows.some(row=>!row.statusMatches))process.exitCode=1;
