import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {runAgent} from '../../src/engine.mjs';
import {validateProgress} from '../../src/progress.mjs';
import {createDeploymentSimulation} from '../../src/deployment-simulation.mjs';
export {createDeploymentSimulation} from '../../src/deployment-simulation.mjs';
const source=new URL('./',import.meta.url);
export async function runGlobalExample({mode='global'}={}){
 const file={global:'request.sop',reactive:'request-reactive.sop',conflict:'request-conflict.sop',unreachable:'request-unreachable.sop',changed:'request.sop'}[mode];if(!file)throw Error('Unknown example mode');
 const [catalogText,contextText,requestText]=await Promise.all(['catalog.sop','context.sop',file].map(file=>readFile(new URL(file,source),'utf8'))),simulation=createDeploymentSimulation({conflictOnce:mode==='changed'});
 const run=await runAgent({catalogText,contextText,requestText,invoke:simulation.invoke,executionId:'global_'+mode});return {run,simulation};
}
if(process.argv[1]&&new URL('file://'+process.argv[1]).href===import.meta.url){
 for(const mode of ['global','reactive','conflict','unreachable','changed']){
  const {run,simulation}=await runGlobalExample({mode});console.log(mode,run.status,run.steps+' calls',simulation.effects.length+' effects',run.detail);
  if(process.argv.includes('--write')){
   const folder=new URL('results-'+mode+'/',source);await rm(folder,{recursive:true,force:true});await mkdir(folder,{recursive:true});
   for(const [name,text]of [['report.sop',run.reportText],['events.sop',run.traceText],['beliefs.sop',run.stateText],['progress.sop',run.progressText]])await writeFile(new URL(name,folder),text);
   const errors=validateProgress(run.progressText);if(errors.length)throw Error(errors.join('; '));
   for(const plan of run.plans)await writeFile(new URL(String(plan.iteration).padStart(3,'0')+'.plan.sop',folder),plan.text);
   for(const [index,observation]of run.observations.entries())await writeFile(new URL(String(index).padStart(3,'0')+'.observation.sop',folder),observation.text);
  }
 }
}
