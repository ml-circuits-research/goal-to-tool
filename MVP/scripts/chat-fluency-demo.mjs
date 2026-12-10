/** Reproducible chat interactions with actual tool execution and SOP evidence. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createThinkingSession} from '../src/thinking-session.mjs';
import {createDialogue} from '../src/dialogue.mjs';
import {defaultTools,buildToolCatalog,cognitiveRequest} from '../src/default-tools/index.mjs';
import {createValueWriter,emitSemantic} from '../src/values.mjs';
import {serializeCircuit} from '../src/sop.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {loadCatalog,schemasText} from '../src/contracts.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';
import {actualCallsText} from './default-tools-demo.mjs';

const ref=id=>({$ref:id}),shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([name,type])=>[name,{type,required:true}]))});
export const chatFluencySchemas={
 'chat-review.summary':shape({cases:'number',turns:'number',calls:'number',passed:'number',failed:'number'}),
 'chat-review.case':shape({order:'number',name:'string',turns:'number',calls:'number',status:'string',passed:'boolean'}),
 'chat-review.turn':shape({order:'number',status:'string',calls:'number',cnl:'string',original:'string',effective:'string'}),
};
const root=new URL('../',import.meta.url);
function answer(value){const writer=createValueWriter('reply_value');return emitSemantic([{id:ref('reply'),type:'semantic-goal.answer',concept:'answer',theme:writer.lower('theme',value)},...writer.wires]);}
const graph={nodes:['start','middle','goal'],edges:[{from:'start',to:'middle',cost:1},{from:'middle',to:'goal',cost:1}],start:'start',goal:'goal',expansions:1,timeMs:100};

export async function chatFluencyDemo(){
 const compiled=buildToolCatalog(defaultTools),destination=new URL('runs/chat-review-v8/',root),cases=[];
 await mkdir(destination,{recursive:true});await writeFile(new URL('schema.sop',destination),schemasText(chatFluencySchemas,'chat_review_schema_'));
 let active,folder,rows,calls,caseOrder=0;
 const fresh=extra=>createThinkingSession({sessionId:'chat_review_'+caseOrder,compiled,...extra});
 async function send(text,expected){
  const before=active.registered?.calls.length??active.adapter?.calls.length??0;
  const response=active.submitText?await active.submitText(text):active.pendingQuestion&&!text.trim().startsWith('@')?await active.reply({questionId:active.pendingQuestion.id,answerText:text}):await active.submit({requestText:text});
  const after=active.registered?.calls.length??active.adapter?.calls.length??0,n=rows.length+1,delta=after-before;calls+=delta;
  if(expected)assert.equal(response.status,expected,response.cnlText);
  if(response.question)assert.equal(checkSemanticGoal(response.question.circuit).ok,true,'Question must be a valid upstream circuit');
  const prefix='turn-'+n+'-';
  await writeFile(new URL(prefix+'input.sop',folder),serializeCircuit([{id:ref('input'),type:'semantic-goal.attachment',concept:'text',text}]));
  if(response.responseText)await writeFile(new URL(prefix+'response.sop',folder),response.responseText);
  if(response.question)await writeFile(new URL(prefix+'question.sop',folder),response.question.circuit);
  if(response.interpretationText)await writeFile(new URL(prefix+'interpretations.sop',folder),response.interpretationText);
  if(response.result){
   const run=response.result;
   if(run.calls)await writeFile(new URL(prefix+'calls.sop',folder),actualCallsText(run.calls));
   if(run.traceText)await writeFile(new URL(prefix+'trace.sop',folder),run.traceText);
   if(run.progressText)await writeFile(new URL(prefix+'progress.sop',folder),run.progressText);
   for(const [i,observation]of (run.observations??[]).entries())await writeFile(new URL(prefix+'observation-'+(i+1)+'.sop',folder),observation.text);
  }
  rows.push({id:ref('turn_'+n),type:'chat-review.turn',order:n,status:response.status,calls:delta,cnl:response.cnlText??'',original:response.originalRequestText??'',effective:response.effectiveRequestText??''});
  return response;
 }
 async function scenario(name,run){
  ++caseOrder;folder=new URL(String(caseOrder).padStart(2,'0')+'-'+name+'/',destination);await mkdir(folder,{recursive:true});rows=[];calls=0;active=fresh();
  await run();await writeFile(new URL('transcript.sop',folder),serializeCircuit(rows));
  cases.push({id:ref('case_'+caseOrder),type:'chat-review.case',order:caseOrder,name,turns:rows.length,calls,status:rows.at(-1)?.status??'',passed:true});
  console.log(name+': '+rows.length+' turns, '+calls+' calls, '+rows.at(-1)?.status);
 }
 await scenario('missing-field',async()=>{
  const first=await send(cognitiveRequest('math.integer.gcd',{a:84}),'needs_input');assert.equal(first.question.inputPath,'/b');assert.equal(calls,0);
  const done=await send(answer(30),'solved');assert.equal(done.observation.value.gcd,'6');assert.equal(calls,1);
 });
 await scenario('wrong-number-type',async()=>{
  await send(cognitiveRequest('math.integer.gcd',{a:'84',b:30}),'needs_input');assert.equal(calls,0);
  const done=await send('84','solved');assert.equal(done.observation.value.gcd,'6');
 });
 await scenario('typo-then-missing-field',async()=>{
  const original=cognitiveRequest('math.integer.gdc',{a:84});const q=await send(original,'needs_input');assert.equal(q.question.kind,'choice');
  await send('Yes.','needs_input');assert.equal(calls,0);
  const done=await send('30','solved');assert.equal(done.originalRequestText,original);assert.equal(done.observation.value.gcd,'6');
 });
 await scenario('role-name-typo',async()=>{
  const q=await send(cognitiveRequest('math.integer.gcd',{a:84,b:30}).replace(' theme=',' theem='),'needs_input');assert.equal(q.question.kind,'choice');assert.equal(calls,0);
  assert.equal((await send('1','solved')).observation.value.gcd,'6');
 });
 await scenario('clarification-restart',async()=>{
  await send(cognitiveRequest('math.integer.gcd',{}),'needs_input');await send('84','needs_input');
  const snapshot=active.exportText();await writeFile(new URL('pending-session.sop',folder),snapshot);active=fresh({snapshotText:snapshot});
  assert.equal((await send(answer(30),'solved')).observation.value.gcd,'6');assert.equal(calls,1);
 });
 await scenario('typed-list-item',async()=>{
  const q=await send(cognitiveRequest('math.statistics.describe',{values:[1,'mistake',3]}),'needs_input');assert.equal(q.question.inputPath,'/values/1');
  assert.equal((await send('2','solved')).observation.value.mean,2);
 });
 await scenario('invalid-reply-keeps-question',async()=>{
  const first=await send(cognitiveRequest('math.integer.gcd',{a:84}),'needs_input');
  const wrong=await send(answer('30'),'needs_input');assert.equal(wrong.question.id,first.question.id);assert.equal(calls,0);
  assert.equal((await send(answer(30),'solved')).observation.value.gcd,'6');
 });
 await scenario('declined-interpretation',async()=>{
  await send(cognitiveRequest('math.integer.gdc',{a:84,b:30}),'needs_input');await send('No.','cancelled');assert.equal(calls,0);
 });
 await scenario('answer-without-question',async()=>{await send(answer(30),'needs_input');assert.equal(calls,0);});
 await scenario('continue-without-work',async()=>{await send('Continue.','needs_input');assert.equal(calls,0);});
 await scenario('acknowledge-then-answer',async()=>{
  const asked=await send(cognitiveRequest('math.integer.gcd',{a:84}),'needs_input');
  await send('@thanks semantic-goal.expressive concept="thank"\n','acknowledged');assert.equal(active.dialogue.pendingQuestion.id,asked.question.id);
  assert.equal((await send('30','solved')).observation.value.gcd,'6');
 });
 await scenario('search-progress-restart',async()=>{
  let response=await send(cognitiveRequest('answer.progress-cnl',graph),'progress');assert.equal(response.goalEstablished,false);
  const snapshot=active.exportText();await writeFile(new URL('retained-session.sop',folder),snapshot);active=fresh({snapshotText:snapshot});
  for(let i=0;i<5&&!response.goalEstablished;i++)response=await send('Continue.');
  assert.equal(response.status,'solved');assert.deepEqual(response.work.path,['start','middle','goal']);
 });
 await scenario('budget-is-not-progress',async()=>{
  let tick=0;active=fresh({runOptions:{limits:{timeBudgetMs:1}},monotonicClock:()=>++tick});
  const response=await send(cognitiveRequest('answer.progress-cnl',graph),'budget');assert.equal(response.goalEstablished,false);assert.equal(calls,0);
 });
 await scenario('invalid-search-is-not-progress',async()=>{
  const response=await send(cognitiveRequest('answer.progress-cnl',{...graph,goal:'absent'}));
  assert.ok(!['solved','progress'].includes(response.status));assert.equal(active.jobs.length,0);
 });
 await scenario('unknown-meaning',async()=>{
  await send(cognitiveRequest('unknown-operation',{a:84}),'no_capability');assert.equal(calls,0);
 });
 await scenario('unknown-info-does-not-become-fact',async()=>{
  await send('@new semantic-goal.info concept="unregistered-place" location="Rome"\n','needs_input');assert.equal(calls,0);
 });
 await scenario('strict-keeps-translation',async()=>{
  const request=cognitiveRequest('math.integer.gcd',{a:84,b:30},{preferences:[{concept:'interpretation',property:'mode',value:'strict'}]}).replace(' theme=',' theem=');
  const response=await send(request,'invalid_input');assert.equal(response.effectiveRequestText,request);assert.equal(calls,0);
 });
 await scenario('declared-equivalent-name',async()=>{
  const interpreted={...compiled,interpretationText:compiled.interpretationText+'@gcd_alias interpretation.alias kind="task" from="greatest-common-divisor" to="math.integer.gcd" equivalent=true\n'};
  active=fresh({compiled:interpreted});
  const request=cognitiveRequest('greatest-common-divisor',{a:84,b:30},{preferences:[{concept:'interpretation',property:'mode',value:'auto-equivalent'}]});
  const done=await send(request,'solved');assert.equal(done.observation.value.gcd,'6');assert.equal(calls,1);
 });
 const domainCatalog=await readFile(new URL('examples/dialogue/catalog.sop',root),'utf8'),domainInterpretation=await readFile(new URL('examples/dialogue/interpretation.sop',root),'utf8');
 function fileChat(){const adapter=createDialogueFixture(loadCatalog(domainCatalog));return Object.assign(createDialogue({catalogText:domainCatalog,interpretationText:domainInterpretation,invoke:adapter.invoke,sessionId:'file_chat_'+caseOrder}),{adapter});}
 await scenario('info-before-task',async()=>{
  active=fileChat();
  await send('@file semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body\n@body semantic-goal.attachment concept="text" text="one two three"\n','remembered');assert.equal(calls,0);
  const done=await send('@task semantic-goal.task concept="count-words" agent=assistant theme="notes.txt"\n','solved');assert.equal(done.result.facts.find(f=>f.concept==='count-report').total,3);
 });
 await scenario('ambiguous-reference',async()=>{
  active=fileChat();active.remember({domainContextText:'@a kb.fact concept="file" path="first.txt" label="first" content="one two"\n@b kb.fact concept="file" path="second.txt" label="second" content="three four five"\n'});
  const q=await send('@task semantic-goal.task concept="count-words" agent=assistant theme=$file\n@file semantic-goal.query concept="file" theme=asked\n','needs_input');assert.equal(q.question.choices.length,2);
  await send('Yes.','needs_input');assert.equal(calls,0);await send('2','solved');
 });
 const summary={id:ref('summary'),type:'chat-review.summary',cases:cases.length,turns:cases.reduce((n,c)=>n+c.turns,0),calls:cases.reduce((n,c)=>n+c.calls,0),passed:cases.length,failed:0};
 await writeFile(new URL('summary.sop',destination),serializeCircuit([summary,...cases]));console.log(serializeCircuit([summary]).trim());return summary;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await chatFluencyDemo();
