import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDialogue,dialogueSchemas} from '../src/dialogue.mjs';
import {loadCatalog} from '../src/contracts.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {parseSop,validateWires} from '../src/sop.mjs';
import {parseNativeFacts} from '../src/native-facts.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';
import {createThinkingSession} from '../src/thinking-session.mjs';
import {cognitiveRequest} from '../src/default-tools/index.mjs';

const catalogText=await readFile(new URL('../examples/dialogue/catalog.sop',import.meta.url),'utf8');
const interpretationText=await readFile(new URL('../examples/dialogue/interpretation.sop',import.meta.url),'utf8');
const catalog=loadCatalog(catalogText),clock=()=>1796860800000;
const files='@first kb.fact concept="file" path="notes.txt" label="notes" content="one two three"\n@second kb.fact concept="file" path="draft.txt" label="draft" content="four five"\n';
const count='@g semantic-goal.task concept="count-words" agent=assistant theme="notes.txt"\n';
let sequence=0;
function fixture(options={}){
 const adapter=createDialogueFixture(catalog),sessionId='v8_dialogue_'+(++sequence);
 return {adapter,sessionId,session:createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId,clock,...options})};
}
function restored(session,adapter){
 const snapshot=session.exportText();assert.deepEqual(validateWires(parseSop(snapshot).wires,dialogueSchemas),[]);
 const copy=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:parseSop(snapshot).wires[0].name,clock});
 copy.restoreText(snapshot);return copy;
}

test('clarification accepts short affirmative CNL and stores one valid choice circuit without calling early',async()=>{
 const {session,adapter}=fixture({domainContextText:files});
 const request=count.replace('count-words','count-wrods');
 const asked=await session.submit({requestText:request});
 assert.equal(asked.status,'needs_input');assert.equal(adapter.calls.length,0);
 assert.equal(session.history[0].status,'needs_input');
 assert.equal(checkSemanticGoal(asked.question.circuit).ok,true);
 const solved=await session.reply({questionId:asked.question.id,answerText:'yes!'});
 assert.equal(solved.status,'solved');assert.equal(adapter.calls.length,2);
 assert.equal(solved.originalRequestText,request);assert.match(solved.effectiveRequestText,/count-words/u);
});

test('an ambiguous yes does not pick an entity; numeric and structured choices select only displayed options',async()=>{
 for(const answerText of ['2','@a semantic-goal.answer concept="answer" theme=2\n']){
  const {session,adapter}=fixture({domainContextText:files});
  const request='@g semantic-goal.task concept="count-words" agent=assistant theme=$q\n@q semantic-goal.query concept="file" theme=asked\n';
  const asked=await session.submit({requestText:request});assert.equal(asked.question.choices.length,2);
  const unclear=await session.reply({questionId:asked.question.id,answerText:'yes'});
  assert.equal(unclear.status,'needs_input');assert.equal(unclear.originalRequestText,request);assert.equal(unclear.effectiveRequestText,request);assert.equal(adapter.calls.length,0);
  const chosen=asked.question.choices[1].circuit;
  const result=await session.reply({questionId:asked.question.id,answerText});assert.equal(result.status,'solved');assert.equal(result.effectiveRequestText,chosen);
 }
});

test('declining a reinterpretation preserves the original and cannot invoke any tool',async()=>{
 const {session,adapter}=fixture({domainContextText:files});
 const request=count.replace('count-words','count-wrods');
 const asked=await session.submit({requestText:request}),declined=await session.reply({questionId:asked.question.id,answerText:'No.'});
 assert.equal(declined.status,'cancelled');assert.equal(declined.originalRequestText,request);assert.equal(declined.effectiveRequestText,request);
 assert.equal(adapter.calls.length,0);assert.equal(session.pendingQuestion,null);assert.equal(session.history[0].status,'cancelled');
 assert.equal((await session.reply({questionId:asked.question.id,choice:1})).status,'stale_question');
 assert.equal(restored(session,adapter).history[0].status,'cancelled');
});

test('a typo plus a missing value is clarified step by step and survives restart between both questions',async()=>{
 const {session,adapter}=fixture();
 const request='@g semantic-goal.task concept="doubl" agent=assistant\n';
 const choice=await session.submit({requestText:request});assert.equal(choice.question.kind,'choice');assert.equal(adapter.calls.length,0);
 const first=restored(session,adapter),value=await first.reply({questionId:choice.question.id,answerText:'choose 1.'});
 assert.equal(value.question.kind,'value');assert.equal(value.question.role,'quantity');assert.equal(checkSemanticGoal(value.question.circuit).ok,true);
 const second=restored(first,adapter),done=await second.reply({questionId:value.question.id,answerText:'12'});
 assert.equal(done.status,'solved');assert.equal(done.result.facts.find(f=>f.concept==='double-result').total,24);
 assert.equal(second.history.length,1);assert.equal(second.history[0].original,request);assert.equal(adapter.calls.length,1);
});

test('an explicit task-role asked is a hole, even when a string role would otherwise accept its spelling',async()=>{
 const {session,adapter}=fixture({domainContextText:files});
 const request='@g semantic-goal.task concept="count-words" agent=assistant theme=asked\n';
 const asked=await session.submit({requestText:request});
 assert.equal(asked.question.kind,'value');assert.equal(asked.question.role,'theme');assert.equal(adapter.calls.length,0);
 const copy=restored(session,adapter),done=await copy.reply({questionId:asked.question.id,answerText:'notes.txt'});
 assert.equal(done.status,'solved');assert.equal(done.result.facts.find(f=>f.concept==='count-report').total,3);
 const literal=fixture({domainContextText:'@f kb.fact concept="file" path="asked" label="literal" content="one"\n'});
 const exact=await literal.session.submit({requestText:'@g semantic-goal.task concept="count-words" agent=assistant theme="asked"\n'});
 assert.equal(exact.status,'solved');assert.equal(literal.adapter.calls[0].args.path,'asked');
});

test('a missing argument on a dependency produces a standalone valid question before any call',async()=>{
 const {session,adapter}=fixture({domainContextText:files});
 const request='@g semantic-goal.task concept="count-words" agent=assistant theme="notes.txt" depends=$d\n@d semantic-goal.task concept="double" quantity=asked agent=assistant\n';
 const asked=await session.submit({requestText:request});assert.equal(asked.question.wire,'d');assert.equal(adapter.calls.length,0);
 const checked=checkSemanticGoal(asked.question.circuit);assert.equal(checked.ok,true);assert.equal(checked.root,'d');
 const done=await session.reply({questionId:asked.question.id,answerText:'7'});
 assert.equal(done.status,'solved');assert.deepEqual(adapter.calls.map(c=>c.tool),['number.double','words.count','answer.count']);
 assert.match(done.effectiveRequestText,/depends=\$d/u);
});

test('a wrong scalar datatype asks for a replacement without coercing it and supports uppercase Set',async()=>{
 const {session,adapter}=fixture({domainContextText:files});
 const request='@g semantic-goal.task concept="copy-file" agent=assistant theme=12\n';
 const asked=await session.submit({requestText:request});assert.equal(asked.question.inputPath,'');assert.equal(asked.question.datatype,'string');
 const invalid=await session.reply({questionId:asked.question.id,answerText:'12'});assert.equal(invalid.status,'needs_input');assert.equal(invalid.originalRequestText,request);assert.equal(adapter.calls.length,0);
 const next=await session.reply({questionId:asked.question.id,answerText:'SET THEME TO "notes.txt".'});assert.equal(next.question.role,'destination');
 const copy=restored(session,adapter),done=await copy.reply({questionId:next.question.id,answerText:'result.txt'});
 assert.equal(done.status,'solved');assert.equal(adapter.copies.length,1);assert.equal(adapter.copies[0].target,'result.txt');
});

test('standalone information, corrections, preferences and expressions are visible zero-call conversation turns',async()=>{
 const {session,adapter}=fixture();
 const info='@f semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$text\n@text semantic-goal.attachment concept="text" text="one two"\n';
 assert.equal((await session.submit({requestText:info})).status,'remembered');assert.equal(adapter.calls.length,0);
 assert.equal((await session.submit({requestText:'@hello semantic-goal.expressive concept="hello"\n'})).status,'acknowledged');
 assert.equal((await session.submit({requestText:'@p semantic-goal.preference concept="execution" property="allow-write" theme="false"\n'})).status,'remembered');
 const correction='@fix semantic-goal.correction concept="replace" theme=$new\n@new semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body\n@body semantic-goal.attachment concept="text" text="now there are four"\n';
 assert.equal((await session.submit({requestText:correction})).status,'remembered');assert.equal(adapter.calls.length,0);
 const done=await session.submit({requestText:count});assert.equal(done.status,'solved');assert.equal(done.result.facts.find(f=>f.concept==='count-report').total,4);
 assert.deepEqual(session.history.map(t=>t.status),['remembered','acknowledged','remembered','remembered','solved']);
 assert.equal(restored(session,adapter).history.length,5);
 const blocked=await session.submit({requestText:'@g semantic-goal.task concept="copy-file" agent=assistant theme="notes.txt" destination="out.txt"\n'});assert.equal(blocked.status,'blocked');assert.equal(adapter.copies.length,0);
});

test('a bad given assertion rejects a whole context update atomically and returns a repairable response',async()=>{
 const {session,adapter}=fixture();
 const contextText='@f semantic-goal.info concept="file" name="notes" theme="notes.txt" topic="word"\n';
 const requestText='@g semantic-goal.task concept="count-words" agent=assistant theme="notes.txt" given=$bad\n@bad semantic-goal.info concept="unknown-ontology" theme="x"\n';
 const rejected=await session.submit({requestText,contextText});
 assert.equal(rejected.status,'needs_input');assert.match(rejected.cnlText,/No new context was retained/u);assert.equal(adapter.calls.length,0);
 assert.equal(parseNativeFacts(session.context.domainContextText,{catalog}).facts.length,0);
 assert.equal(session.history[0].original,requestText);
 const retry=await session.submit({requestText:count,contextText});assert.equal(retry.status,'solved');
});

test('unknown standalone information is diagnosed instead of becoming a belief or escaping as an exception',async()=>{
 const {session,adapter}=fixture();
 const requestText='@f semantic-goal.info concept="unregistered" theme="value"\n';
 const response=await session.submit({requestText});assert.equal(response.status,'needs_input');assert.equal(response.originalRequestText,requestText);assert.equal(adapter.calls.length,0);
 assert.equal(session.context.domainContextText,'');
});

test('strict interpretation survives a translated unknown role, both as memory and a local preference',async()=>{
 const local='@g semantic-goal.task concept="copy-file" agent=assistant them="notes.txt" destination="out.txt" given=$p\n@p semantic-goal.preference concept="interpretation" property="mode" theme="strict"\n';
 const {session,adapter}=fixture({domainContextText:files});
 const a=await session.submit({requestText:local});assert.equal(a.status,'invalid_input');assert.equal(a.question,undefined);assert.equal(adapter.calls.length,0);
 const strict=fixture({domainContextText:files,contextText:'@p semantic-goal.preference concept="interpretation" property="mode" theme="strict"\n'});
 const b=await strict.session.submit({requestText:local.split(' given=')[0]+'\n'});assert.equal(b.status,'invalid_input');assert.equal(b.question,undefined);assert.equal(strict.adapter.calls.length,0);
});

test('new conversational information refreshes a pending question immediately and keeps the original task',async()=>{
 const {session,adapter}=fixture();
 const request='@g semantic-goal.task concept="count-words" agent=assistant\n';
 const first=await session.submit({requestText:request});assert.equal(first.question.kind,'value');
 const info='@f semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$text\n@text semantic-goal.attachment concept="text" text="one two three"\n';
 const remembered=await session.submit({requestText:info});
 assert.equal(remembered.status,'remembered');assert.notEqual(remembered.question.id,first.question.id);assert.equal(remembered.question.kind,'choice');assert.equal(adapter.calls.length,0);
 const restoredSession=restored(session,adapter),done=await restoredSession.reply({questionId:remembered.question.id,answerText:'Yes.'});
 assert.equal(done.status,'solved');assert.equal(done.originalRequestText,request);assert.equal(restoredSession.history.length,2);assert.equal(restoredSession.history[0].status,'solved');
});

test('an acknowledgement does not invalidate an otherwise unchanged pending value question',async()=>{
 const {session,adapter}=fixture();
 const first=await session.submit({requestText:'@g semantic-goal.task concept="double" agent=assistant\n'});
 await session.submit({requestText:'@thanks semantic-goal.expressive concept="thanks"\n'});
 const done=await session.reply({questionId:first.question.id,answerText:'7'});
 assert.equal(done.status,'solved');assert.equal(adapter.calls.length,1);
});

test('unsupported task semantics remain explicit and are not hidden by a missing-value question',async()=>{
 const {session,adapter}=fixture();
 const requestText='@g semantic-goal.task concept="double" polarity=negative agent=assistant\n';
 const response=await session.submit({requestText});
 assert.equal(response.status,'invalid_input');assert.equal(response.question,undefined);assert.equal(adapter.calls.length,0);
 assert.match(response.cnlText,/polarity/u);assert.equal(response.effectiveRequestText,requestText);
});

test('a declared equivalent alias may normalize before asking for a missing argument without a redundant confirmation',async()=>{
 const {session,adapter}=fixture({contextText:'@p semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n'});
 const original='@g semantic-goal.task concept="word-count" agent=assistant\n';
 const asked=await session.submit({requestText:original});
 assert.equal(asked.status,'needs_input');assert.equal(asked.question.kind,'value');assert.equal(asked.originalRequestText,original);assert.match(asked.effectiveRequestText,/count-words/u);assert.equal(adapter.calls.length,0);
 assert.match(asked.cnlText,/^Which /u);assert.doesNotMatch(asked.cnlText,/Execution status/u);
});

test('a clarification-resumed turn is marked running while tools inspect previous conversation history',async()=>{
 const adapter=createDialogueFixture(catalog),seen=[];let session;
 const invoke=async call=>{seen.push(session.history.filter(turn=>turn.status!=='running'));return adapter.invoke(call);};
 session=createDialogue({catalogText,interpretationText,invoke,clock,sessionId:'v8_current_history'});
 const info='@hello semantic-goal.expressive concept="hello"\n';
 await session.submit({requestText:info});
 const asked=await session.submit({requestText:'@g semantic-goal.task concept="double" agent=assistant\n'});
 const done=await session.reply({questionId:asked.question.id,answerText:'7'});
 assert.equal(done.status,'solved');assert.equal(seen.length,1);assert.deepEqual(seen[0].map(turn=>turn.original),[info]);
 assert.equal(session.history[1].status,'solved');
});

test('the actual default history tool excludes its own corrected request after a pending choice',async()=>{
 const session=createThinkingSession({sessionId:'v8_history_after_choice'});
 await session.submitText('@hello semantic-goal.expressive concept="hello"\n');
 const asked=await session.submit({requestText:cognitiveRequest('history.list-truns',{})});
 assert.equal(asked.status,'needs_input');
 const answer=await session.submitText('Yes');
 assert.equal(answer.status,'solved');assert.equal(answer.observation.value.total,1);
 assert.deepEqual(answer.observation.value.rows.map(row=>row.requested),['hello']);
});
