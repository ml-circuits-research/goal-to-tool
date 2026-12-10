import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createThinkingSession,thinkingSessionSchemas} from '../src/thinking-session.mjs';
import {cognitiveRequest} from '../src/default-tools/index.mjs';
import {loadModel} from '../src/intuition/index.mjs';
import {schemasText} from '../src/contracts.mjs';
import {actualCallsText} from './default-tools-demo.mjs';
const root=new URL('../',import.meta.url);
export async function thinkingDemo(){
 const compiled=Object.fromEntries(await Promise.all([['catalogText','tools'],['bindingText','bindings'],['interpretationText','interpretation'],['knowledgeText','knowledge']].map(async([key,file])=>[key,await readFile(new URL('catalog/default/'+file+'.sop',root),'utf8')]))),intuitionModel=loadModel(await readFile(new URL('models/intuition-relevance/intuition-relevance-v1.sop',root),'utf8'));
 const options={sessionId:'retained_demo',compiled,intuitionModel},folder=new URL('runs/thinking/',root);await mkdir(folder,{recursive:true});await writeFile(new URL('schema.sop',folder),schemasText(thinkingSessionSchemas,'thinking_schema_'));
 let session=createThinkingSession(options),turn=0;const summaries=[];
 async function save(response){
  const at=++turn,prefix=new URL('turn-'+at+'-',folder);await writeFile(new URL(prefix.href+'response.sop'),response.responseText??'');
  if(response.sliceText)await writeFile(new URL(prefix.href+'slice.sop'),response.sliceText);
  if(response.effectiveRequestText)await writeFile(new URL(prefix.href+'request.sop'),response.effectiveRequestText);
  if(response.result){await writeFile(new URL(prefix.href+'calls.sop'),actualCallsText(response.result.calls));await writeFile(new URL(prefix.href+'trace.sop'),response.result.traceText);await writeFile(new URL(prefix.href+'progress.sop'),response.result.progressText);for(const [i,plan]of response.result.plans.entries())await writeFile(new URL(prefix.href+'plan-'+(i+1)+'.sop'),plan.text);for(const [i,observation]of response.result.observations.entries())await writeFile(new URL(prefix.href+'observation-'+(i+1)+'.sop'),observation.text);}
  summaries.push('Turn '+at+' ['+response.status+']: '+response.cnlText);console.log(summaries.at(-1));return response;
 }
 const input={nodes:['start','a','b','c','goal'],edges:[{from:'start',to:'a',cost:1},{from:'a',to:'b',cost:1},{from:'b',to:'c',cost:1},{from:'c',to:'goal',cost:1}],start:'start',goal:'goal',expansions:1,timeMs:50};
 let response=await save(await session.submit({requestText:cognitiveRequest('answer.progress-cnl',input)}));assert.equal(response.status,'progress');assert.equal(response.goalEstablished,false);
 const saved=session.exportText();await writeFile(new URL('after-first-slice.sop',folder),saved);session=createThinkingSession({...options,snapshotText:saved});
 for(let i=0;i<10&&!response.goalEstablished;i++)response=await save(await session.submitText('Continue.'));
 assert.equal(response.goalEstablished,true);assert.equal(response.work.totalExpanded,4);assert.deepEqual(response.work.path,['start','a','b','c','goal']);
 const firstRequest=session.history[0].original;
 response=await save(await session.submit({requestText:cognitiveRequest('history.get-request',{turn:1})}));assert.equal(response.status,'solved');assert.equal(response.observation.value.original,firstRequest);
 await writeFile(new URL('completed-session.sop',folder),session.exportText());
 const transcript='@transcript semantic-goal.attachment concept="text" text='+JSON.stringify(summaries.join('\n'))+'\n';await writeFile(new URL('transcript.sop',folder),transcript);
 return {turns:turn,session};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await thinkingDemo();
