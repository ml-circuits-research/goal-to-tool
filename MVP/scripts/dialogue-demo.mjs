import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createDialogue} from '../src/dialogue.mjs';
import {loadCatalog} from '../src/contracts.mjs';
import {parseSop,serializeCircuit} from '../src/sop.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';

export async function runDialogueDemo(outputDirectory=new URL('../runs/dialogue/',import.meta.url)){
 const root=typeof outputDirectory==='string'?resolve(outputDirectory):fileURLToPath(outputDirectory);
 const catalogText=await readFile(new URL('../examples/dialogue/catalog.sop',import.meta.url),'utf8'),interpretationText=await readFile(new URL('../examples/dialogue/interpretation.sop',import.meta.url),'utf8'),catalog=loadCatalog(catalogText),clock=()=>1796860800000;
 const one='@f semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body\n@body semantic-goal.attachment concept="text" text="one two three"\n';
 const two=one+'@draft semantic-goal.info concept="file" name="draft" theme="draft.txt" topic=$draft_body\n@draft_body semantic-goal.attachment concept="text" text="four five"\n';
 const count=(theme='notes.txt')=>'@g semantic-goal.task concept="count-words" agent=assistant theme="'+theme+'"\n';
 const query='@g semantic-goal.task concept="count-words" agent=assistant theme=$f\n@f semantic-goal.query concept="file" theme=asked\n';
 const summary=[];let scenario=0;
 async function run(name,options,exercise,expected){
  const directory=resolve(root,String(++scenario).padStart(2,'0')+'-'+name);await mkdir(directory,{recursive:true});
  const adapter=createDialogueFixture(catalog),session=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:'demo_'+name.replaceAll('-','_'),clock,...options});let at=0;
  async function save(result){const here=resolve(directory,'step-'+String(++at).padStart(2,'0'));await mkdir(here,{recursive:true});for(const [file,text]of [['original.sop',result.originalRequestText],['effective.sop',result.effectiveRequestText],['response.sop',result.responseText],['diagnostics.sop',result.diagnosticText],['progress.sop',result.result?.progressText],['interpretations.sop',result.interpretationText],['question.sop',result.question?.circuit]])if(text)await writeFile(resolve(here,file),text);for(const [index,choice]of (result.question?.choices??[]).entries())await writeFile(resolve(here,'choice-'+(index+1)+'.sop'),choice.circuit);for(const [index,plan]of (result.result?.plans??[]).entries())await writeFile(resolve(here,'plan-'+(index+1)+'.sop'),plan.text);for(const [index,observation]of (result.result?.observations??[]).entries())await writeFile(resolve(here,'observation-'+(index+1)+'.sop'),observation.text);return result;}
  const result=await exercise({session,adapter,save,catalogText,interpretationText,clock});assert.equal(result.status,expected,name+': '+(result.result?.detail??result.cnlText));
  await writeFile(resolve(directory,'session.sop'),result.demoSessionText??session.exportText());
  if(options.contextText)await writeFile(resolve(directory,'initial-context.sop'),options.contextText);
  if(options.domainContextText)await writeFile(resolve(directory,'initial-domain.sop'),options.domainContextText);
  summary.push({id:{$ref:'scenario_'+scenario},type:'dialogue.response',status:result.status,revision:session.revision,turn:session.history.length,original:result.originalRequestText??'',effective:result.effectiveRequestText??'',cnl:name+': '+result.status+'; '+adapter.calls.length+' tool calls; '+adapter.copies.length+' writes.'});
 }
 await run('exact-composition',{contextText:one},async({session,save})=>save(await session.submit({requestText:count()})),'solved');
 await run('history-query',{contextText:one},async({session,save})=>{await save(await session.submit({requestText:count()}));return save(await session.submit({requestText:query}));},'solved');
 await run('typo-confirmation',{contextText:one},async({session,save,adapter})=>{const ask=await save(await session.submit({requestText:count().replace('count-words','count-wrods')}));assert.equal(adapter.calls.length,0);return save(await session.reply({questionId:ask.question.id,answerText:'Choose 1.'}));},'solved');
 await run('equivalent-alias',{contextText:one+'@p semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n'},async({session,save})=>save(await session.submit({requestText:count().replace('count-words','word-count')})),'solved');
 await run('ambiguous-query',{contextText:two},async({session,save})=>{const ask=await save(await session.submit({requestText:query}));const choice=ask.question.choices.find(c=>c.circuit.includes('theme="draft.txt"'));return save(await session.reply({questionId:ask.question.id,choice:choice.number}));},'solved');
 await run('context-slot',{contextText:one},async({session,save})=>{const ask=await save(await session.submit({requestText:'@g semantic-goal.task concept="count-words" agent=assistant\n'}));return save(await session.reply({questionId:ask.question.id,choice:1}));},'solved');
 await run('typed-value',{},async({session,save})=>{const ask=await save(await session.submit({requestText:'@g semantic-goal.task concept="double" agent=assistant\n'}));return save(await session.reply({questionId:ask.question.id,answerText:'Set quantity to 12.'}));},'solved');
 await run('external-query',{},async({session,save})=>save(await session.submit({requestText:'@g semantic-goal.task concept="count-words" agent=assistant theme=$f\n@f semantic-goal.query concept="file" name="archive" theme=asked\n'})),'solved');
 await run('corrected-context',{contextText:one},async({session,save})=>{await save(await session.submit({requestText:count()}));session.remember({contextText:'@fix semantic-goal.correction concept="replace" theme=$new\n@new semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body\n@body semantic-goal.attachment concept="text" text="now there are four"\n'});return save(await session.submit({requestText:count()}));},'solved');
 await run('write-then-query',{contextText:one},async({session,save,adapter})=>{await save(await session.submit({requestText:'@g semantic-goal.task concept="copy-file" agent=assistant theme="notes.txt" destination="out.txt"\n'}));const done=await save(await session.submit({requestText:count('out.txt')}));assert.equal(adapter.copies.length,1);return done;},'solved');
 await run('preserved-no-write',{contextText:one+'@p semantic-goal.preference concept="execution" property="allow-write" theme="false"\n'},async({session,save,adapter})=>{const ask=await save(await session.submit({requestText:'@g semantic-goal.task concept="copy-fle" agent=assistant theme="notes.txt" destination="out.txt"\n'}));const result=await save(await session.reply({questionId:ask.question.id,choice:1}));assert.equal(adapter.calls.length,0);return result;},'blocked');
 await run('unavailable-meaning',{contextText:one},async({session,save})=>save(await session.submit({requestText:'@g semantic-goal.task concept="schedule-flight" agent=assistant theme="notes.txt"\n'})),'no_capability');
 await run('stale-question',{contextText:one},async({session,save,adapter})=>{const ask=await save(await session.submit({requestText:count().replace('count-words','count-wrods')}));session.remember({contextText:'@p semantic-goal.preference concept="execution" property="max-steps" quantity=2\n'});const fresh=await save(await session.reply({questionId:ask.question.id,choice:1}));assert.equal(adapter.calls.length,0);return save(await session.reply({questionId:fresh.question.id,choice:1}));},'solved');
 await run('restored-question',{contextText:one},async({session,save,adapter,catalogText,interpretationText,clock})=>{const ask=await save(await session.submit({requestText:count().replace('count-words','count-wrods')}));const snapshot=session.exportText(),sessionId=parseSop(snapshot).wires[0].name;const restored=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId,clock});restored.restoreText(snapshot);const result=await save(await restored.reply({questionId:ask.question.id,choice:1}));return {...result,demoSessionText:restored.exportText()};},'solved');
 await run('cumulative-budget',{contextText:two},async({session,save,adapter})=>{const request='@g semantic-goal.task concept="count-words" agent=assistant theme=$q given=$steps depends=$before\n@q semantic-goal.query concept="file" theme=asked\n@before semantic-goal.task concept="double" quantity=3 agent=assistant\n@steps semantic-goal.preference concept="execution" property="max-steps" quantity=2\n';const ask=await save(await session.submit({requestText:request}));const result=await save(await session.reply({questionId:ask.question.id,choice:1}));assert.equal(adapter.calls.length,2);return result;},'budget');
 await run('summary-retains-state',{contextText:two+'@p semantic-goal.preference concept="execution" property="report" theme="summary"\n'},async({session,save,adapter})=>{await save(await session.submit({requestText:'@g semantic-goal.task concept="copy-file" agent=assistant theme="notes.txt" destination="draft.txt"\n'}));const result=await save(await session.submit({requestText:count('draft.txt')}));assert.equal(adapter.calls.find(c=>c.tool==='answer.count').args.total,3);return result;},'solved');
 await mkdir(root,{recursive:true});await writeFile(resolve(root,'summary.sop'),serializeCircuit(summary));
 return {directory:root,scenarios:scenario,summary:serializeCircuit(summary)};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await runDialogueDemo(process.argv[2]);process.stdout.write(result.summary);
}
