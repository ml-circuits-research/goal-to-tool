import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runAgent} from '../../lib/engine.mjs';
import {createKnowledgeSimulation,KNOWLEDGE_TIME} from '../../knowledge/knowledge-simulation.mjs';
import {validateProgress} from '../../lib/progress.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {serializeCircuit} from '../../lib/sop.mjs';
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
export const knowledgeCases=[
 {name:'known',request:'request-known.sop',expected:'solved'},
 {name:'fresh',request:'request-fresh.sop',expected:'solved'},
 {name:'complete',request:'request-complete.sop',expected:'solved'},
 {name:'unique',request:'request-unique.sop',expected:'needs_input'},
 {name:'empty',request:'request-empty.sop',expected:'solved'},
 {name:'changed',request:'request-complete.sop',expected:'solved',events:'@event simulation.knowledge-event occurrence=2 kind="add" name="axe" category="red"\n'},
 {name:'uncertified',request:'request-complete.sop',expected:'invalid_observation',events:'@event simulation.knowledge-event occurrence=1 kind="omit-coverage"\n'},
 {name:'stuck_cursor',request:'request-complete.sop',expected:'invalid_observation',events:'@event simulation.knowledge-event occurrence=1 kind="repeat-cursor"\n'},
];
export async function runKnowledgeCase(testCase,overrides={}){
 const [catalogText,requestText,contextText,stateText]=await Promise.all([read('catalog.sop'),read(testCase.request),read('context.sop'),read('state.sop')]);
 const simulation=createKnowledgeSimulation({stateText,eventsText:testCase.events??''});
 const started=performance.now(),run=await runAgent({catalogText,requestText,contextText,invoke:simulation.invoke,executionId:'knowledge_'+testCase.name,clock:()=>KNOWLEDGE_TIME,...overrides});
 return {run,simulation,catalogText,requestText,contextText,stateText,milliseconds:Math.round((performance.now()-started)*1000)/1000};
}
export async function writeKnowledgeCases(){
 const summary=[];
 for(const testCase of knowledgeCases){
  const {run,simulation,requestText,contextText,stateText,milliseconds}=await runKnowledgeCase(testCase);
  if(run.status!==testCase.expected)throw Error(testCase.name+': '+run.status+' '+run.detail);
  const errors=validateProgress(run.progressText);if(errors.length)throw Error(errors.join('; '));
  for(const observation of run.observations)if(!checkSemanticGoal(observation.text).ok)throw Error('Invalid semantic observation');
  const folder=new URL('../../runs/knowledge/'+testCase.name+'/',import.meta.url);await rm(folder,{recursive:true,force:true});await mkdir(new URL('iterations/',folder),{recursive:true});
  for(const [name,text]of Object.entries({'request.sop':requestText,'context.sop':contextText,'state.sop':stateText,'incidents.sop':testCase.events??'','report.sop':run.reportText,'progress.sop':run.progressText,'events.sop':run.traceText,'beliefs.sop':run.stateText,'preferences.sop':run.controlsText}))await writeFile(new URL(name,folder),text);
  for(const [index,plan]of run.plans.entries())await writeFile(new URL('iterations/'+String(index+1).padStart(3,'0')+'.plan.sop',folder),plan.text);
  for(const [index,observation]of run.observations.entries())await writeFile(new URL('iterations/'+String(index+1).padStart(3,'0')+'.observation.sop',folder),observation.text);
  summary.push({id:{$ref:'knowledge_'+testCase.name},type:'simulation.result',folder:testCase.name,title:testCase.name,expected:testCase.expected,status:run.status,statusMatches:true,calls:run.steps,plans:run.plans.length,observations:run.observations.length,mutations:0,milliseconds});
  console.log(testCase.name+': '+run.status+', '+run.steps+' calls, '+simulation.snapshot().scans+' source pages');
 }
 await writeFile(new URL('../../runs/knowledge/summary.sop',import.meta.url),serializeCircuit(summary));
}
if(process.argv[1]===fileURLToPath(import.meta.url))await writeKnowledgeCases();
