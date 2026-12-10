/** Local CPU/end-to-end latency samples; no claim about remote services or LLM parity. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cpus} from 'node:os';
import assert from 'node:assert/strict';
import {loadCatalog,schemasText} from '../src/contracts.mjs';
import {runAgent} from '../src/engine.mjs';
import {createDialogue} from '../src/dialogue.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';
import {registerMaintenanceTools} from '../examples/tool-bindings/register.mjs';
import {serializeNativeFacts} from '../src/native-facts.mjs';
import {serializeCircuit} from '../src/sop.mjs';

const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([name,type])=>[name,{type,required:true}]))});
export const latencySchemas={
 'latency.environment':shape({node:'string',platform:'string',arch:'string',cpu:'string',warmup:'number',unit:'string',scope:'string'}),
 'latency.case':shape({name:'string',samples:'number',calls:'number',median:'number',p95:'number',minimum:'number',maximum:'number'}),
};
export async function benchmarkV6({samples=40,outputDirectory=resolve('runs/review-v6')}={}){
 if(!Number.isSafeInteger(samples)||samples<10||samples>200)throw Error('Use 10..200 samples');
 const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
 const [catalogText,interpretationText,toolCatalog,toolRequest,toolContext]=await Promise.all([
  read('examples/dialogue/catalog.sop'),read('examples/dialogue/interpretation.sop'),read('examples/tool-bindings/catalog.sop'),read('examples/tool-bindings/request.sop'),read('examples/tool-bindings/context.sop')
 ]);
 const catalog=loadCatalog(catalogText),registered=await registerMaintenanceTools(loadCatalog(toolCatalog));
 const domainContextText=serializeNativeFacts([{concept:'file',path:'a.txt',label:'notes',content:'one two three'},{concept:'file',path:'b.txt',label:'notes',content:'four five'}],{catalog});
 const task='@task semantic-goal.task concept="count-words" agent=assistant theme="a.txt"\n';
 const warmup=3,rows=[{id:{$ref:'latency_environment'},type:'latency.environment',node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model??'unknown',warmup,unit:'millisecond',scope:'local-small-fixtures-including-construction-and-public-reports'}];
 let sequence=0;
 async function measure(name,expectedCalls,work,count=samples){
  const times=[];
  for(let i=0;i<count+warmup;i++){
   const start=performance.now(),result=await work(++sequence),elapsed=performance.now()-start;
   assert.equal(result.calls,expectedCalls,name+' call count');
   if(i>=warmup)times.push(elapsed);
  }
  times.sort((a,b)=>a-b);const round=v=>Math.round(v*1000)/1000;
  const row={id:{$ref:'latency_'+rows.length},type:'latency.case',name,samples:count,calls:expectedCalls,median:round((times[Math.floor((count-1)/2)]+times[Math.floor(count/2)])/2),p95:round(times[Math.ceil(count*.95)-1]),minimum:round(times[0]),maximum:round(times.at(-1))};rows.push(row);
 }
 await measure('exact-dialogue',2,async n=>{
  const fixture=createDialogueFixture(catalog),session=createDialogue({catalogText,interpretationText,domainContextText,invoke:fixture.invoke,sessionId:'latency_exact_'+n});
  const result=await session.submit({requestText:task});assert.equal(result.status,'solved');return {calls:fixture.calls.length};
 });
 await measure('typo-question-and-confirmation',2,async n=>{
  const fixture=createDialogueFixture(catalog),session=createDialogue({catalogText,interpretationText,domainContextText,invoke:fixture.invoke,sessionId:'latency_typo_'+n});
  const ask=await session.submit({requestText:task.replace('count-words','count-wrods')});assert.equal(ask.status,'needs_input');assert.equal(fixture.calls.length,0);
  const done=await session.reply({questionId:ask.question.id,answerText:'Choose 1.'});assert.equal(done.status,'solved');return {calls:fixture.calls.length};
 });
 await measure('ambiguous-query-and-choice',2,async n=>{
  const fixture=createDialogueFixture(catalog),session=createDialogue({catalogText,interpretationText,domainContextText,invoke:fixture.invoke,sessionId:'latency_query_'+n});
  const ask=await session.submit({requestText:'@task semantic-goal.task concept="count-words" agent=assistant theme=$file\n@file semantic-goal.query concept="file" name="notes" theme=asked\n'});assert.equal(ask.status,'needs_input');assert.equal(ask.question.choices.length,2);
  const done=await session.reply({questionId:ask.question.id,choice:1});assert.equal(done.status,'solved');return {calls:fixture.calls.length};
 });
 await measure('two-functions-and-real-cli',3,async n=>{
  const result=await runAgent({catalogText:toolCatalog,requestText:toolRequest,domainContextText:toolContext,invoke:registered.invoke,executionId:'latency_cli_'+n});assert.equal(result.status,'solved');return {calls:result.calls.length};
 },Math.min(samples,20));
 await measure('missing-premise-diagnostic',0,async n=>{
  const result=await runAgent({catalogText:toolCatalog,requestText:toolRequest,domainContextText:'',invoke:registered.invoke,executionId:'latency_missing_'+n});assert.equal(result.status,'blocked');assert.ok(result.diagnosis.issues.some(i=>i.kind==='missing_premise'));return {calls:result.calls.length};
 });
 await mkdir(outputDirectory,{recursive:true});
 const text=serializeCircuit(rows);await writeFile(resolve(outputDirectory,'latency.sop'),text);await writeFile(resolve(outputDirectory,'latency-schema.sop'),schemasText(latencySchemas,'latency_schema_'));
 return {text,rows};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await benchmarkV6({samples:process.argv[2]===undefined?40:Number(process.argv[2]),...(process.argv[3]?{outputDirectory:resolve(process.argv[3])}:{})});process.stdout.write(result.text);
}
