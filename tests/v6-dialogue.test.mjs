import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDialogue,dialogueSchemas} from '../lib/dialogue.mjs';
import {proposeInterpretations,renderGoalCnl,loadInterpretation,interpretationSchemas,interpretationReportSchemas} from '../lib/interpretation.mjs';
import {loadCatalog} from '../lib/contracts.mjs';
import {parseSop,validateWires} from '../lib/sop.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';
import {parseNativeFacts} from '../lib/native-facts.mjs';

const catalogText=await readFile(new URL('../examples/dialogue/catalog.sop',import.meta.url),'utf8');
const interpretationText=await readFile(new URL('../examples/dialogue/interpretation.sop',import.meta.url),'utf8');
const catalog=loadCatalog(catalogText),clock=()=>1796860800000;
const one='@a kb.fact concept="file" path="notes.txt" label="notes" content="one two three"\n';
const two=one+'@b kb.fact concept="file" path="draft.txt" label="draft" content="four five"\n';
const count=(theme='notes.txt')=>'@g semantic-goal.task concept="count-words" agent=assistant theme="'+theme+'"\n';
let serial=0;
function fixture(options={}){const adapter=createDialogueFixture(catalog,options.adapterOptions);return {adapter,session:createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:'dialogue_test_'+(++serial),clock,...options})};}

test('a new context-referenced request composes tools; a prior receipt cannot satisfy a new turn',async()=>{
 const {session,adapter}=fixture({domainContextText:one});
 const first=await session.submit({requestText:count()});assert.equal(first.status,'solved',first.result?.detail);assert.equal(adapter.calls.length,2);
 const second=await session.submit({requestText:'@g semantic-goal.task concept="count-words" agent=assistant theme=$f\n@f semantic-goal.query concept="file" name="notes" theme=asked\n'});
 assert.equal(second.status,'solved',second.result?.detail);assert.equal(adapter.calls.length,4,'A new request is not silently treated as an old completion receipt');
 assert.equal(second.result.facts.find(f=>f.concept==='count-report').total,3);
 assert.equal(session.history.length,2);assert.match(session.history[0].original,/count-words/u);
});

test('a spelling candidate asks before any invocation and CNL is derived from its circuit',async()=>{
 const {session,adapter}=fixture({domainContextText:one});
 const result=await session.submit({requestText:count().replace('count-words','count-wrods')});
 assert.equal(result.status,'needs_input');assert.equal(adapter.calls.length,0);assert.equal(result.question.choices.length,1);
 assert.equal(checkSemanticGoal(result.question.choices[0].circuit).ok,true);
 assert.match(result.question.cnl,/Please count words with file "notes.txt"/u);
 assert.match(result.originalRequestText,/count-wrods/u);assert.match(result.effectiveRequestText,/count-wrods/u);
 const confirmed=await session.reply({questionId:result.question.id,answerText:'Choose 1.'});
 assert.equal(confirmed.status,'solved',confirmed.result?.detail);assert.equal(adapter.calls.length,2);
 assert.match(confirmed.originalRequestText,/count-wrods/u);assert.match(confirmed.effectiveRequestText,/count-words/u);
});

test('an explicitly equivalent alias can run automatically, a spelling guess cannot',async()=>{
 const {session,adapter}=fixture({domainContextText:one,contextText:'@p semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n'});
 const alias=await session.submit({requestText:count().replace('count-words','word-count')});
 assert.equal(alias.status,'solved',alias.result?.detail);assert.match(alias.interpretationText,/equivalent=true/u);assert.equal(adapter.calls.length,2);
 const typo=await session.submit({requestText:count().replace('count-words','count-wrods')});
 assert.equal(typo.status,'needs_input');assert.equal(adapter.calls.length,2);
});

test('an ambiguous query is narrowed while all original filters remain present',async()=>{
 const {session,adapter}=fixture({domainContextText:two});
 const requestText='@g semantic-goal.task concept="count-words" agent=assistant theme=$f\n@f semantic-goal.query concept="file" theme=asked\n';
 const result=await session.submit({requestText});assert.equal(result.status,'needs_input',result.result?.detail);assert.equal(adapter.calls.length,0);assert.equal(result.question.choices.length,2);
 const choice=result.question.choices.find(c=>c.circuit.includes('theme="draft.txt"'));assert.ok(choice);
 const resolved=await session.reply({questionId:result.question.id,choice:choice.number});assert.equal(resolved.status,'solved',resolved.result?.detail);
 assert.equal(resolved.result.facts.find(f=>f.concept==='count-report').total,2);
 assert.match(resolved.effectiveRequestText,/semantic-goal.query concept="file" theme="draft.txt"/u);
});

test('the engine tries a declared lookup tool before asking for external query information',async()=>{
 const {session,adapter}=fixture();
 const result=await session.submit({requestText:'@g semantic-goal.task concept="count-words" agent=assistant theme=$f\n@f semantic-goal.query concept="file" name="archive" theme=asked\n'});
 assert.equal(result.status,'solved',result.result?.detail);
 assert.deepEqual(adapter.calls.map(c=>c.tool),['file.lookup','words.count','answer.count']);
 assert.ok(parseNativeFacts(session.context.domainContextText,{catalog}).facts.some(f=>f.path==='archive.txt'),'Explicit memory policy retains file observations for later turns');
});

test('missing argument suggestions come from declared context joins and require confirmation',async()=>{
 const {session,adapter}=fixture({domainContextText:two});
 const result=await session.submit({requestText:'@g semantic-goal.task concept="count-words" agent=assistant\n'});
 assert.equal(result.status,'needs_input');assert.equal(adapter.calls.length,0);assert.equal(result.question.choices.length,2);
 const chosen=result.question.choices.find(c=>c.circuit.includes('theme="notes.txt"'));
 const confirmed=await session.reply({questionId:result.question.id,choice:chosen.number});assert.equal(confirmed.status,'solved');
});

test('missing values accept bounded English CNL or a typed semantic-goal.answer',async()=>{
 const {session,adapter}=fixture();
 const result=await session.submit({requestText:'@g semantic-goal.task concept="double" agent=assistant\n'});
 assert.equal(result.status,'needs_input');assert.equal(result.question.kind,'value');assert.match(result.question.cnl,/Which integer/u);
 const invalid=await session.reply({questionId:result.question.id,answerText:'Set quantity to "twelve".'});assert.equal(invalid.status,'needs_input');assert.equal(adapter.calls.length,0);
 const accepted=await session.reply({questionId:result.question.id,answerText:'Set quantity to 12.'});assert.equal(accepted.status,'solved',accepted.result?.detail);assert.equal(accepted.result.facts.find(f=>f.concept==='double-result').total,24);
 const next=await session.submit({requestText:'@g semantic-goal.task concept="double" agent=assistant\n'});
 const semantic=await session.reply({questionId:next.question.id,answerText:'@a semantic-goal.answer concept="answer" theme=7\n'});assert.equal(semantic.status,'solved');assert.equal(semantic.result.facts.find(f=>f.concept==='double-result').total,14);
});

test('preference restrictions survive reinterpretation and are never relaxed to find a plan',async()=>{
 const {session,adapter}=fixture({domainContextText:one,contextText:'@p semantic-goal.preference concept="execution" property="allow-write" theme="false"\n'});
 const result=await session.submit({requestText:'@g semantic-goal.task concept="copy-fle" agent=assistant theme="notes.txt" destination="out.txt"\n'});
 assert.equal(result.status,'needs_input');assert.equal(adapter.calls.length,0);
 const chosen=await session.reply({questionId:result.question.id,choice:1});assert.equal(chosen.status,'blocked');assert.equal(adapter.calls.length,0);assert.equal(adapter.copies.length,0);
});

test('correction replaces one canonical state identity, causes recount and invalidates old questions',async()=>{
 const {session,adapter}=fixture({domainContextText:one});
 const asked=await session.submit({requestText:count().replace('count-words','count-wrods')});
 session.remember({domainContextText:'@new kb.fact concept="file" path="notes.txt" label="notes" content="now there are four"\n'});
 const stale=await session.reply({questionId:asked.question.id,choice:1});assert.equal(stale.status,'needs_input');assert.notEqual(stale.question.id,asked.question.id);assert.equal(adapter.calls.length,0);assert.match(stale.cnlText,/context changed/u);
 const final=await session.reply({questionId:stale.question.id,choice:1});assert.equal(final.status,'solved');assert.equal(final.result.facts.find(f=>f.concept==='count-report').total,4);
 assert.equal(parseNativeFacts(session.context.domainContextText,{catalog}).facts.filter(f=>f.path==='notes.txt').length,1);
});

test('a write observation can inform a later task but the historical write task is not replayed',async()=>{
 const {session,adapter}=fixture({domainContextText:one});
 const copy=await session.submit({requestText:'@g semantic-goal.task concept="copy-file" agent=assistant theme="notes.txt" destination="out.txt"\n'});assert.equal(copy.status,'solved',copy.result?.detail);assert.equal(adapter.copies.length,1);
 const countResult=await session.submit({requestText:count('out.txt')});assert.equal(countResult.status,'solved',countResult.result?.detail);assert.equal(adapter.copies.length,1);
 assert.deepEqual(adapter.calls.map(c=>c.tool),['file.copy','words.count','answer.count']);
});

test('session SOP export restores pending choice, evidence, history and explicit memory policy',async()=>{
 const {session}=fixture({domainContextText:one});
 const first=await session.submit({requestText:count().replace('count-words','count-wrods')});const text=session.exportText();
 assert.deepEqual(validateWires(parseSop(text).wires,dialogueSchemas),[]);
 const sessionId=parseSop(text).wires[0].name,adapter=createDialogueFixture(catalog),restored=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId,clock});
 assert.equal(restored.restoreText(text).pendingQuestion,first.question.id);
 const result=await restored.reply({questionId:first.question.id,choice:1});assert.equal(result.status,'solved',result.result?.detail);assert.equal(adapter.calls.length,2);
 assert.match(restored.history[0].original,/count-wrods/u);
 assert.throws(()=>createDialogue({catalogText,interpretationText:interpretationText+'\n',invoke:adapter.invoke,sessionId,clock}).restoreText(text),/mismatch/u);
});

test('candidate probes preserve given preferences, never invoke tools and respect edit budgets',()=>{
 const requestText='@g semantic-goal.task concept="count-wrods" agent=assistant theme="notes.txt" given=$p\n@p semantic-goal.preference concept="execution" property="max-steps" quantity=1\n';
 const result=proposeInterpretations({catalogText,interpretationText,requestText,domainContextText:one,clock,limits:{maxEdits:1,maxCandidates:2,maxProbes:2}});
 assert.equal(result.candidates.length,1);assert.match(result.candidates[0].text,/given=\$p/u);assert.match(result.candidates[0].text,/property="max-steps" quantity=1/u);
 assert.deepEqual(validateWires(parseSop(result.text).wires,interpretationReportSchemas),[]);
 assert.deepEqual(validateWires(parseSop(interpretationText).wires,interpretationSchemas),[]);
 assert.throws(()=>proposeInterpretations({catalogText,requestText,limits:{maxEdits:0}}),/budget/u);
});

test('strict mode gives a diagnosis without proposing altered circuits',async()=>{
 const {session,adapter}=fixture({domainContextText:one,contextText:'@p semantic-goal.preference concept="interpretation" property="mode" theme="strict"\n'});
 const result=await session.submit({requestText:count().replace('count-words','count-wrods')});assert.equal(result.status,'no_capability');assert.equal(result.question,undefined);assert.equal(adapter.calls.length,0);assert.match(result.cnlText,/count-wrods/u);
});

test('session budgets fail before starting another request and shared default IDs are avoided',async()=>{
 const {session,adapter}=fixture({domainContextText:one,limits:{maxTurns:1}});await session.submit({requestText:count()});await assert.rejects(()=>session.submit({requestText:count()}),/turn budget/u);assert.equal(adapter.calls.length,2);
 const a=createDialogue({catalogText,interpretationText,invoke:adapter.invoke}),b=createDialogue({catalogText,interpretationText,invoke:adapter.invoke});assert.notEqual(parseSop(a.exportText()).wires[0].name,parseSop(b.exportText()).wires[0].name);
});
