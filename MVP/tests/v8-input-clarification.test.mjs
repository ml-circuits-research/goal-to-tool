import test from 'node:test';
import assert from 'node:assert/strict';
import {buildToolCatalog,defaultTools,cognitiveRequest,cognitiveResult} from '../src/default-tools/index.mjs';
import {loadCatalog} from '../src/contracts.mjs';
import {loadInterpretation,validateInterpretationRelation} from '../src/interpretation.mjs';
import {findInputClarification,applyInputAnswer,validateInputRepair} from '../src/input-clarification.mjs';
import {createThinkingSession} from '../src/thinking-session.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {parseSop} from '../src/sop.mjs';
import {decodeValueReference,emitSemantic,createValueWriter} from '../src/values.mjs';
import {unboxData} from '../src/terms.mjs';

const compiled=buildToolCatalog(defaultTools),catalog=loadCatalog(compiled.catalogText),metadata=loadInterpretation(compiled.interpretationText,catalog),env={catalog,metadata};
function input(text){const wires=parseSop(text).wires;return unboxData(decodeValueReference(wires[0].theme,wires).value);}
function answer(value){const writer=createValueWriter('answer_literal');return emitSemantic([{id:{$ref:'answer'},type:'semantic-goal.answer',concept:'answer',theme:writer.lower('theme',value)},...writer.wires]);}

test('a missing declared problem field produces a valid standalone question and a one-field repair',()=>{
 const request=cognitiveRequest('math.integer.gcd',{a:84},{preferences:[{concept:'execution',property:'max-steps',value:2}]}),question=findInputClarification(request,env);
 assert.equal(question.inputPath,'/b');assert.equal(question.datatype,'integer');assert.ok(checkSemanticGoal(question.circuit).ok);
 const effective=applyInputAnswer(request,question,30,env);assert.deepEqual(input(effective),{a:84,b:30});
 assert.match(effective,/concept="execution" property="max-steps" quantity=2/);assert.ok(checkSemanticGoal(effective).ok);
 assert.throws(()=>applyInputAnswer(request,question,'30',env),/datatype integer/);
 assert.throws(()=>applyInputAnswer(request,{...question,inputPath:'/a'},30,env),/stale/);
});

test('missing record arguments are filled incrementally without invented defaults',()=>{
 let request='@task semantic-goal.task concept="math.integer.gcd" agent=assistant\n';
 let question=findInputClarification(request,env);assert.equal(question.inputPath,'/a');
 request=applyInputAnswer(request,question,84,env);assert.deepEqual(input(request),{a:84});
 question=findInputClarification(request,env);assert.equal(question.inputPath,'/b');
 request=applyInputAnswer(request,question,30,env);assert.equal(findInputClarification(request,env),null);
});

test('typed questions distinguish an erroneous number string from an accepted number',()=>{
 const request=cognitiveRequest('math.integer.gcd',{a:'84',b:30});
 const q=findInputClarification(request,env);assert.equal(q.inputPath,'/a');assert.equal(q.reason,'type');
 assert.deepEqual(input(applyInputAnswer(request,q,84,env)),{a:84,b:30});
 assert.equal(findInputClarification(cognitiveRequest('math.integer.gcd',{a:84,b:30}),env),null);
});

test('list item repair preserves other items and parameters',()=>{
 const request=cognitiveRequest('math.statistics.describe',{values:[1,'mistake',3],maxWork:100});
 const question=findInputClarification(request,env);assert.equal(question.inputPath,'/values/1');
 const repaired=applyInputAnswer(request,question,2,env);assert.deepEqual(input(repaired),{values:[1,2,3],maxWork:100});
 assert.equal(validateInputRepair({values:[1,'mistake',3]},{values:[999,2,3]},'Input_math_statistics_describe',catalog.types),false);
});

test('entity queries and uncertain semantic structures do not become literal input answers',()=>{
 const request='@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$problem\n@problem semantic-goal.query concept="cognitive-capability" name=asked\n';
 assert.equal(findInputClarification(request,env),null);
 assert.equal(findInputClarification('@task semantic-goal.task concept="math.integer.gcd" agent=assistant theem=3\n',env),null);
 assert.equal(findInputClarification('@task semantic-goal.task concept="math.integer.gcd" agent=user\n',env),null);
});

test('shared literal carriers remain unchanged for the other task',()=>{
 const initial=cognitiveRequest('math.integer.gcd',{a:84});
 const wires=parseSop(initial).wires;wires[0].depends={$ref:'other'};
 wires.push({id:{$ref:'other'},type:'semantic-goal.task',concept:'math.integer.gcd',agent:'assistant',theme:wires[0].theme});
 const request=emitSemantic(wires),q=findInputClarification(request,env),repaired=applyInputAnswer(request,q,30,env),rows=parseSop(repaired).wires;
 assert.ok(checkSemanticGoal(repaired).ok);assert.deepEqual(input(repaired),{a:84,b:30});
 assert.deepEqual(unboxData(decodeValueReference(rows.find(row=>row.id.$ref==='other').theme,rows).value),{a:84});
});

test('valid scalar values cannot change under a typed repair relation',()=>{
 assert.equal(validateInputRepair(84,999,'integer',catalog.types),false);
 assert.equal(validateInputRepair('84',84,'integer',catalog.types),true);
 assert.equal(validateInputRepair({a:84},{a:84,b:30},'Input_math_integer_gcd',catalog.types),true);
 assert.equal(validateInputRepair({a:84},{a:85,b:30},'Input_math_integer_gcd',catalog.types),false);
 assert.equal(validateInputRepair({a:84,extra:'preserve'},{a:84,b:30},'Input_math_integer_gcd',catalog.types),false);
});

test('a real default tool waits for its missing field and consumes the semantic answer',async()=>{
 const session=createThinkingSession({sessionId:'typed_dialogue',compiled});
 const original=cognitiveRequest('math.integer.gcd',{a:84});
 const first=await session.submitText(original);assert.equal(first.status,'needs_input');assert.equal(first.question.inputPath,'/b');assert.equal(session.registered.calls.length,0);
 const solved=await session.submitText(answer(30));assert.equal(solved.status,'solved');assert.equal(solved.originalRequestText,original);
 assert.equal(solved.observation.value.gcd,'6');assert.equal(session.registered.calls.length,1);assert.deepEqual(session.registered.calls[0].input,{a:84,b:30});
});

test('a partial typed clarification survives restart and does not erase request preferences',async()=>{
 const original=cognitiveRequest('math.integer.gcd',{}, {preferences:[{concept:'execution',property:'max-steps',value:1}]}),session=createThinkingSession({sessionId:'typed_restart',compiled});
 const q1=await session.submitText(original);assert.equal(q1.question.inputPath,'/a');
 const q2=await session.submitText(answer(84));assert.equal(q2.status,'needs_input');assert.equal(q2.question.inputPath,'/b');
 const restored=createThinkingSession({sessionId:'typed_restart',compiled});restored.restoreText(session.exportText());
 const result=await restored.submitText(answer(30));assert.equal(result.status,'solved');assert.equal(result.observation.value.gcd,'6');
 assert.equal(result.originalRequestText,original);assert.match(result.effectiveRequestText,/concept="execution" property="max-steps" quantity=1/);assert.equal(restored.registered.calls.length,1);
});

test('invalid answers retain the exact pending question and do not invoke a tool',async()=>{
 const session=createThinkingSession({sessionId:'typed_wrong_answer',compiled});
 const q=await session.submitText(cognitiveRequest('math.integer.gcd',{a:84}));
 const bad=await session.submitText(answer('30'));assert.equal(bad.status,'needs_input');assert.equal(bad.question.id,q.question.id);assert.equal(session.registered.calls.length,0);
 const valid=await session.submitText('30');assert.equal(valid.status,'solved');assert.equal(valid.observation.value.gcd,'6');
});

test('a missing whole record accepts valid optional fields rather than requiring an empty record',async()=>{
 const session=createThinkingSession({sessionId:'typed_optional_record',compiled});
 await session.submitText('@hello semantic-goal.expressive concept="hello"\n');
 const q=await session.submitText('@task semantic-goal.task concept="history.list-turns" agent=assistant\n');
 assert.equal(q.status,'needs_input');assert.equal(q.question.inputPath,'');
 const result=await session.submitText(answer({limit:1}));assert.equal(result.status,'solved',result.cnlText);
 assert.equal(result.observation.value.total,1);assert.equal(result.observation.value.rows[0].turn,1);
 assert.deepEqual(session.registered.calls[0].input,{limit:1});assert.equal(session.registered.calls.length,1);
});
