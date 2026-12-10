import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {proposeInterpretations,probeInterpretation,validateInterpretationRelation,loadInterpretation} from '../lib/interpretation.mjs';
import {loadCatalog,prepareCatalog} from '../lib/contracts.mjs';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {createDialogue} from '../lib/dialogue.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';
import {parseSop} from '../lib/sop.mjs';
import {createValueWriter,emitSemantic} from '../lib/values.mjs';

const catalogText=await readFile(new URL('../examples/dialogue/catalog.sop',import.meta.url),'utf8');
const interpretationText=await readFile(new URL('../examples/dialogue/interpretation.sop',import.meta.url),'utf8');
const catalog=loadCatalog(catalogText),metadata=loadInterpretation(interpretationText,catalog),clock=()=>1796860800000;
const domain='@f kb.fact concept="file" path="notes.txt" label="notes" content="one two three"\n';
const proposal=requestText=>proposeInterpretations({catalogText,interpretationText,requestText,domainContextText:domain,clock});
const relate=(a,b)=>validateInterpretationRelation(a,b,{catalog,metadata});
let serial=0;
function session(extra={}){const adapter=createDialogueFixture(catalog);return {adapter,chat:createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:'v8_interpretation_'+(++serial),domainContextText:domain,clock,...extra})};}

test('concept typo followed by missing value stays a confirmable two-stage interpretation',async()=>{
 const request='@g semantic-goal.task concept="duble" agent=assistant\n';
 const p=proposal(request);assert.equal(p.candidates.length,1);assert.equal(p.candidates[0].probe.status,'needs_input');assert.equal(p.candidates[0].probe.issue.kind,'missing_role');assert.equal(p.candidates[0].equivalent,false);
 const {adapter,chat}=session();const asked=await chat.submit({requestText:request});assert.equal(asked.status,'needs_input');assert.equal(asked.question.kind,'choice');assert.equal(adapter.calls.length,0);
 const snapshot=chat.exportText(),restored=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:parseSop(snapshot).wires[0].name,clock});restored.restoreText(snapshot);
 const slot=await restored.reply({questionId:asked.question.id,choice:1});assert.equal(slot.status,'needs_input');assert.equal(slot.question.kind,'value');assert.equal(adapter.calls.length,0);
 const result=await restored.reply({questionId:slot.question.id,answerText:'Set quantity to 7.'});assert.equal(result.status,'solved');assert.equal(result.result.facts.find(f=>f.concept==='double-result').total,14);assert.match(result.originalRequestText,/duble/);
});

test('case-only unfamiliar task name is proposed but never treated as equivalent',async()=>{
 const request='@g semantic-goal.task concept="COUNT-WORDS" agent=assistant theme="notes.txt"\n',p=proposal(request);
 assert.equal(p.candidates.length,1);assert.equal(p.candidates[0].equivalent,false);assert.equal(p.candidates[0].probe.status,'planned');assert.equal(relate(request,p.candidates[0].text).equivalent,false);
 const {chat,adapter}=session({contextText:'@mode semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n'});
 const result=await chat.submit({requestText:request});assert.equal(result.status,'needs_input');assert.equal(adapter.calls.length,0);
});

test('role misspelling preserves the exact value and asks before calling any tool',async()=>{
 const request='@g semantic-goal.task concept="double" agent=assistant quantiy=7\n',p=proposal(request);
 assert.equal(p.candidates.length,1);assert.equal(checkSemanticGoal(p.candidates[0].text).ok,true);assert.match(p.candidates[0].text,/quantity=7/);assert.equal(p.candidates[0].equivalent,false);assert.equal(relate(request,p.candidates[0].text).equivalent,false);
 const {chat,adapter}=session();const asked=await chat.submit({requestText:request});assert.equal(asked.status,'needs_input');assert.equal(adapter.calls.length,0);
 const snapshot=chat.exportText(),restored=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:parseSop(snapshot).wires[0].name,clock});restored.restoreText(snapshot);
 const result=await restored.reply({questionId:asked.question.id,choice:1});assert.equal(result.status,'solved');assert.equal(adapter.calls.length,1);assert.equal(result.result.facts.find(f=>f.concept==='double-result').total,14);
});

test('role repair retains quoted asked and does not silently make it an unresolved hole',()=>{
 const request='@g semantic-goal.task concept="count-words" agent=assistant thme="asked"\n',p=proposal(request);
 assert.equal(p.candidates.length,1);assert.match(p.candidates[0].text,/theme="asked"/);assert.doesNotMatch(p.candidates[0].text,/theme=asked/);assert.equal(relate(request,p.candidates[0].text).equivalent,false);
});

test('bounded role repair can compose with a concept repair without dropping preferences',()=>{
 const request='@g semantic-goal.task concept="copy-fle" agent=assistant thme="notes.txt" destination="out.txt" given=$no\n@no semantic-goal.preference concept="execution" property="allow-write" theme="false"\n';
 const p=proposal(request);assert.equal(p.candidates.length,1);assert.equal(p.candidates[0].edits.length,2);assert.equal(p.candidates[0].probe.status,'blocked');assert.match(p.candidates[0].text,/given=\$no/);assert.match(p.candidates[0].text,/property="allow-write" theme="false"/);assert.equal(relate(request,p.candidates[0].text).equivalent,false);
 const limited=proposeInterpretations({catalogText,interpretationText,requestText:request,limits:{maxEdits:1}});assert.equal(limited.candidates.length,0);
});

test('role collisions, invented roles, broken references and changed negation have no implicit repair',()=>{
 for(const request of [
  '@g semantic-goal.task concept="count-words" agent=assistant theme="notes.txt" thme="other.txt"\n',
  '@g semantic-goal.task concept="count-words" agent=assistant invented="notes.txt"\n',
  '@g semantic-goal.task concept="count-words" agent=assistant thme=$missing\n',
  '@g semantic-goal.task concept="count-wrods" polarity=negative agent=assistant theme="notes.txt"\n',
 ])assert.equal(proposal(request).candidates.length,0,request);
 assert.throws(()=>relate('@g semantic-goal.task concept="count-words" polarity=negative agent=assistant theme="notes.txt"\n','@g semantic-goal.task concept="count-words" agent=assistant theme="notes.txt"\n'),/constraint|value/);
});

test('negative state assertions cannot supply supposedly confirmed missing arguments',()=>{
 const request='@g semantic-goal.task concept="double" agent=assistant\n';
 const p=proposeInterpretations({catalogText,interpretationText,requestText:request,domainContextText:'@n kb.fact concept="number-option" polarity="negative" name="not-seven" value=7\n',clock});
 assert.equal(p.candidates.length,0);
 const yes=proposeInterpretations({catalogText,interpretationText,requestText:request,domainContextText:'@n kb.fact concept="number-option" name="seven" value=7\n',clock});assert.equal(yes.candidates.length,1);assert.equal(yes.candidates[0].equivalent,false);
});

test('ambiguity alternatives retain all referent filters and do not infer equivalence',()=>{
 const request='@g semantic-goal.task concept="count-words" agent=assistant theme=$f\n@f semantic-goal.query concept="file" name="notes" theme=asked\n';
 const p=proposeInterpretations({catalogText,interpretationText,requestText:request,domainContextText:domain+'@g kb.fact concept="file" path="other.txt" label="notes" content="other"\n',clock});
 assert.equal(p.candidates.length,2);for(const c of p.candidates){assert.equal(c.equivalent,false);assert.match(c.text,/name="notes"/);assert.equal(relate(request,c.text).equivalent,false);}
});

test('a prepared catalog probe remains policy-isolated for subsequent requests',()=>{
 const preparedCatalog=prepareCatalog(catalogText),request='@g semantic-goal.task concept="copy-file" agent=assistant theme="notes.txt" destination="out.txt"';
 const blocked=probeInterpretation({catalogText,preparedCatalog,requestText:request+' given=$no\n@no semantic-goal.preference concept="execution" property="allow-write" theme="false"\n',domainContextText:domain,clock});assert.equal(blocked.status,'blocked');
 const allowed=probeInterpretation({catalogText,preparedCatalog,requestText:request+'\n',domainContextText:domain,clock});assert.equal(allowed.status,'planned');
 assert.equal(probeInterpretation({catalogText:catalogText+'\n',preparedCatalog,requestText:request+'\n',clock}).status,'invalid_input');
});

test('restored task holes require typed values and quoted asked stays protected',()=>{
 const before='@g semantic-goal.task concept="double" quantity=asked agent=assistant\n',after='@g semantic-goal.task concept="double" quantity=7 agent=assistant\n';assert.equal(relate(before,after).equivalent,false);
 assert.throws(()=>relate(before,after.replace('quantity=7','quantity="seven"')),/constraint|value|valid semantic-goal/);
 const quoted='@g semantic-goal.task concept="count-words" agent=assistant theme="asked"\n';assert.throws(()=>relate(quoted,quoted.replace('"asked"','"notes.txt"')),/constraint|value/);
});

test('restored typed literal repairs preserve valid siblings and cannot add executable wires',()=>{
 const extended=catalogText+'\n@pair type.spec name="Pair" kind="record" closed=true\n@pair_a type.field of=$pair name="a" datatype="integer" required=true\n@pair_b type.field of=$pair name="b" datatype="integer" required=true\n';
 const typed=loadCatalog(extended),meta=loadInterpretation(interpretationText.replace('concept="count-words" role="theme" fromConcept="file" fromRole="path"','concept="count-words" role="theme" datatype="Pair"'),typed);
 const request=(input,prefix)=>{const writer=createValueWriter(prefix);return emitSemantic([{id:{$ref:'g'},type:'semantic-goal.task',concept:'count-words',agent:'assistant',theme:writer.write(input)},...writer.wires]);};
 const before=request({a:1},'before'),after=request({a:1,b:2},'after');assert.equal(validateInterpretationRelation(before,after,{catalog:typed,metadata:meta}).equivalent,false);
 assert.throws(()=>validateInterpretationRelation(before,request({a:5,b:2},'changed'),{catalog:typed,metadata:meta}),/constraint|value|removed/);
 const original='@g semantic-goal.task concept="count-words" agent=assistant\n',evil='@g semantic-goal.task concept="count-words" agent=assistant theme=$extra\n@extra semantic-goal.query concept="file" theme=asked\n';
 assert.throws(()=>relate(original,evil),/undeclared|outside/);
});

test('typed repair relation protects a carrier shared by another original task',async()=>{
 const extended=catalogText+'\n@pair type.spec name="Pair" kind="record" closed=true\n@pair_a type.field of=$pair name="a" datatype="integer" required=true\n@pair_b type.field of=$pair name="b" datatype="integer" required=true\n';
 const typed=loadCatalog(extended),meta=loadInterpretation(interpretationText.replace('concept="count-words" role="theme" fromConcept="file" fromRole="path"','concept="count-words" role="theme" datatype="Pair"'),typed),env={catalog:typed,metadata:meta};
 const writer=createValueWriter('shared'),value=writer.write({a:1});
 const before=emitSemantic([{id:{$ref:'g'},type:'semantic-goal.task',concept:'count-words',agent:'assistant',theme:value,depends:{$ref:'sub'}},{id:{$ref:'sub'},type:'semantic-goal.task',concept:'count-words',agent:'assistant',theme:value},...writer.wires]);
 const {findInputClarification,applyInputAnswer}=await import('../lib/input-clarification.mjs');
 const after=applyInputAnswer(before,findInputClarification(before,env),2,env);
 assert.equal(validateInterpretationRelation(before,after,env).equivalent,false);
 const altered=after.replace('property="a" theme=1','property="a" theme=99');
 assert.notEqual(altered,after);assert.throws(()=>validateInterpretationRelation(before,altered,env),/constraint|value/);
});
