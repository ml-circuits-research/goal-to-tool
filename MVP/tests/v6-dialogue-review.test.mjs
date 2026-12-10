import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createDialogue} from '../src/dialogue.mjs';
import {loadCatalog} from '../src/contracts.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';
import {parseSop,serializeCircuit} from '../src/sop.mjs';
import {parseNativeFacts,makeNativeObservation} from '../src/native-facts.mjs';
import {proposeInterpretations,probeInterpretation,renderGoalCnl,loadInterpretation} from '../src/interpretation.mjs';
import {createValueWriter,emitSemantic} from '../src/values.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {createMemoryJournal} from '../src/checkpoint.mjs';

const catalogText=await readFile(new URL('../examples/dialogue/catalog.sop',import.meta.url),'utf8');
const interpretationText=await readFile(new URL('../examples/dialogue/interpretation.sop',import.meta.url),'utf8');
const catalog=loadCatalog(catalogText),clock=()=>1796860800000;
const sources='@a kb.fact concept="file" path="source.txt" label="source" content="one two three"\n@b kb.fact concept="file" path="target.txt" label="target" content="old"\n';
const copy='@g semantic-goal.task concept="copy-file" agent=assistant theme="source.txt" destination="target.txt"\n';
const count='@g semantic-goal.task concept="count-words" agent=assistant theme="target.txt"\n';
let serial=0;
function make(extra={}){const adapter=createDialogueFixture(catalog);return {adapter,session:createDialogue({catalogText,interpretationText,invoke:adapter.invoke,domainContextText:sources,clock,sessionId:'dialogue_review_'+(++serial),...extra})};}

test('turn-local new values still evict known-old session state',async()=>{
 const {session,adapter}=make({interpretationText:interpretationText.replace('concept="file" scope="session"','concept="file" scope="turn"')});
 const copied=await session.submit({requestText:copy});assert.equal(copied.status,'solved');
 const facts=parseNativeFacts(session.context.domainContextText,{catalog}).facts;
 assert.equal(facts.some(f=>f.path==='target.txt'),false,'The known-obsolete target is no longer an eligible assertion');
 const next=await session.submit({requestText:count});assert.equal(next.status,'blocked');assert.equal(adapter.calls.filter(c=>c.tool==='words.count').length,0);
});

test('summary reporting cannot change remembered effects or retain a stale target',async()=>{
 const {session,adapter}=make({contextText:'@p semantic-goal.preference concept="execution" property="report" theme="summary"\n'});
 const copied=await session.submit({requestText:copy});assert.equal(copied.status,'solved');assert.equal(copied.result.history.length,0,'The public summary preference remains effective');
 assert.equal(parseNativeFacts(session.context.domainContextText,{catalog}).facts.find(f=>f.path==='target.txt').content,'one two three');
 const next=await session.submit({requestText:count});assert.equal(next.status,'solved');assert.equal(adapter.calls.find(c=>c.tool==='answer.count').args.total,3);
});

test('accepted invalidation without replacement removes session assertions',async()=>{
 const deletion=`
@deleted fact.spec concept="deleted" mode="receipt"
@deleted_path fact.slot fact=$deleted role="path" datatype="string" required=true
@delete_intent goal.intent concept="delete-file"
@delete_wanted kb.pattern concept="deleted" path=?theme
@delete_want goal.want intent=$delete_intent order=1 pattern=$delete_wanted
@delete tool.spec name="file.delete" handler="file.delete" kind="write" cost=1 retries=0 idempotent=true
@delete_path tool.param tool=$delete name="path" variable=?path datatype="string" required=true
@delete_file kb.pattern concept="file" path=?path
@delete_need tool.need tool=$delete order=1 pattern=$delete_file
@delete_receipt kb.pattern concept="deleted" path=?path
@delete_provide tool.provide tool=$delete pattern=$delete_receipt
@delete_ok tool.outcome tool=$delete name="ok" action="continue" applied="yes"
@delete_seen tool.observe outcome=$delete_ok pattern=$delete_receipt required=true
@delete_invalidates tool.invalidate outcome=$delete_ok pattern=$delete_file
`;
 const text=catalogText+deletion,extended=loadCatalog(text),adapter=createDialogueFixture(extended);
 const session=createDialogue({catalogText:text,interpretationText,domainContextText:sources,clock,invoke:call=>call.tool.name==='file.delete'?makeNativeObservation({operation:call.operation,tool:call.tool.name,outcome:'ok',facts:[{concept:'deleted',path:call.args.path}],catalog:extended}):adapter.invoke(call)});
 const deleted=await session.submit({requestText:'@g semantic-goal.task concept="delete-file" agent=assistant theme="target.txt"\n'});assert.equal(deleted.status,'solved');
 assert.equal(parseNativeFacts(session.context.domainContextText,{catalog:extended}).facts.some(f=>f.path==='target.txt'),false);
});

test('semantic info projection and explicit replacement correction share query.role vocabulary',async()=>{
 const {session,adapter}=make({domainContextText:'',contextText:'@f semantic-goal.info concept="file" name="target" theme="target.txt" topic="old"\n'});
 await session.submit({requestText:count});
 session.remember({contextText:'@fix semantic-goal.correction concept="replace" theme=$new\n@new semantic-goal.info concept="file" name="target" theme="target.txt" topic=$body\n@body semantic-goal.attachment concept="text" text="one two three four"\n'});
 const result=await session.submit({requestText:count});assert.equal(result.status,'solved',result.result?.detail);
 assert.deepEqual(adapter.calls.filter(c=>c.tool==='answer.count').map(c=>c.args.total),[1,4]);
 assert.match(session.exportText(),/semantic-goal\.correction/u);
});

test('root given semantic info participates in probing and execution without promoting desired tasks',async()=>{
 const request='@g semantic-goal.task concept="count-wrods" agent=assistant theme="target.txt" given=$f\n@f semantic-goal.info concept="file" name="target" theme="target.txt" topic="one"\n';
 const proposals=proposeInterpretations({catalogText,interpretationText,requestText:request,clock});assert.equal(proposals.candidates.length,1);assert.equal(proposals.candidates[0].probe.status,'planned');
 const {session}=make({domainContextText:''});const result=await session.submit({requestText:request});assert.equal(result.status,'needs_input');const confirmed=await session.reply({questionId:result.question.id,choice:1});assert.equal(confirmed.status,'solved',confirmed.result?.detail);
});

test('several missing arguments are answered in separate typed questions without resetting the task',async()=>{
 const {session,adapter}=make();
 const first=await session.submit({requestText:'@g semantic-goal.task concept="copy-file" agent=assistant\n'});assert.equal(first.question.kind,'value');assert.equal(first.question.role,'theme');
 const second=await session.reply({questionId:first.question.id,answerText:'Set theme to "source.txt".'});assert.equal(second.status,'needs_input');assert.equal(second.question.role,'destination');assert.equal(adapter.calls.length,0);
 const done=await session.reply({questionId:second.question.id,answerText:'Set destination to "out.txt".'});assert.equal(done.status,'solved');assert.equal(adapter.copies.length,1);assert.equal(session.history.length,1);assert.equal(session.history[0].exchanges.filter(x=>x.kind==='answer').length,2);
 assert.equal(checkSemanticGoal(second.question.circuit).ok,true);
});

test('a semantic answer with extra disconnected instructions is rejected explicitly',async()=>{
 const {session,adapter}=make();const asked=await session.submit({requestText:'@g semantic-goal.task concept="double" agent=assistant\n'});
 const extra=await session.reply({questionId:asked.question.id,answerText:'@a semantic-goal.answer concept="answer" theme=7\n@bad semantic-goal.task concept="copy-file" agent=assistant theme="source.txt" destination="out.txt"\n'});
 assert.equal(extra.status,'needs_input');assert.match(extra.cnlText,/one answer/u);assert.equal(adapter.calls.length,0);
});

test('query-scoped source and freshness settings filter clarification candidates',()=>{
 const request='@g semantic-goal.task concept="count-words" agent=assistant theme=$q given=$p\n@q semantic-goal.query concept="file" theme=asked\n@p semantic-goal.preference concept="knowledge" property="source" theme="trusted" topic=$q\n';
 const domain=sources+'@ea kb.evidence fact=$a observedAt=1796860800000 source="trusted"\n@eb kb.evidence fact=$b observedAt=1796860800000 source="other"\n';
 const proposals=proposeInterpretations({catalogText,interpretationText,requestText:request,domainContextText:domain,clock});assert.equal(proposals.candidates.length,0,'One eligible value does not become an ambiguous question');
 const probe=probeInterpretation({catalogText,requestText:request,domainContextText:domain,clock});assert.equal(probe.status,'planned');assert.equal(probe.objective.goal.path,'source.txt');
});

test('a pending reply consumes the remaining user-turn call and cost budgets, including after restore',async()=>{
 const request='@g semantic-goal.task concept="count-words" agent=assistant theme=$q given=$steps given=$cost depends=$before\n@q semantic-goal.query concept="file" theme=asked\n@before semantic-goal.task concept="double" quantity=3 agent=assistant\n@steps semantic-goal.preference concept="execution" property="max-steps" quantity=2\n@cost semantic-goal.preference concept="execution" property="max-cost" quantity=2\n';
 const {session,adapter}=make();const asked=await session.submit({requestText:request});assert.equal(asked.status,'needs_input');assert.equal(adapter.calls.length,1);
 const exported=session.exportText(),id=parseSop(exported).wires[0].name,restored=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:id,clock});restored.restoreText(exported);
 const replied=await restored.reply({questionId:asked.question.id,choice:1});assert.equal(replied.status,'budget');assert.equal(adapter.calls.length,2);assert.equal(restored.history[0].steps,2);assert.equal(restored.history[0].spentCost,2);assert.equal(adapter.calls.filter(c=>c.tool==='number.double').length,1);
});

test('restoring proposals recomputes CNL and rejects removed original preferences',async()=>{
 const request='@g semantic-goal.task concept="copy-fle" agent=assistant theme="source.txt" destination="target.txt" given=$p\n@p semantic-goal.preference concept="execution" property="allow-write" theme="false"\n';
 const {session,adapter}=make();await session.submit({requestText:request});const rows=parseSop(session.exportText()).wires,id=rows[0].name,choice=rows.find(w=>w.type==='dialogue.choice');
 choice.cnl='This deliberately incorrect display text is never trusted.';
 const restored=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:id,clock});restored.restoreText(serializeCircuit(rows));assert.match(restored.pendingQuestion.cnl,/Keep execution\.allow-write = "false"/u);assert.doesNotMatch(restored.pendingQuestion.cnl,/incorrect display/u);
 choice.circuit=choice.circuit.replace(' given=$p','').split('\n').filter(line=>!line.startsWith('@p ')).join('\n')+'\n';
 const altered=createDialogue({catalogText,interpretationText,invoke:adapter.invoke,sessionId:id,clock});assert.throws(()=>altered.restoreText(serializeCircuit(rows)),/constraint|removed/u);assert.equal(adapter.calls.length,0);
});

test('CNL renders structured literals intelligibly and a probe excludes unregistered tool bindings',()=>{
 const writer=createValueWriter('v'),value=writer.write({columns:['name','cost'],limit:3}),request=emitSemantic([{id:'g',type:'semantic-goal.task',concept:'count-words',agent:'assistant',theme:value},...writer.wires]);
 const cnl=renderGoalCnl(request,{catalog,metadata:loadInterpretation(interpretationText,catalog)});assert.match(cnl,/record\(/u);assert.match(cnl,/list\("name", "cost"\)/u);assert.doesNotMatch(cnl,/object Object/u);
 const probe=probeInterpretation({catalogText,requestText:count,domainContextText:sources,availability:[{tool:'answer.count',available:false,reason:'Handler not registered'}],clock});assert.equal(probe.status,'blocked');
});

test('canonical role-order repair preserves quoted content and respects strict, ask and automatic modes',async()=>{
 const request='@g semantic-goal.task theme="asked" agent=assistant concept="count-words"\n',domain='@f kb.fact concept="file" path="asked" label="asked" content="one two"\n';
 const {session,adapter}=make({domainContextText:domain,contextText:'@mode semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n'});
 const result=await session.submit({requestText:request});assert.equal(result.status,'solved',result.result?.detail);assert.match(result.effectiveRequestText,/theme="asked"/u);assert.match(result.interpretationText,/kind="role-order"/u);assert.equal(adapter.calls.length,2);
 const asked=make({domainContextText:domain}),question=await asked.session.submit({requestText:request});assert.equal(question.status,'needs_input');assert.equal(asked.adapter.calls.length,0);
 const snapshot=asked.session.exportText(),sessionId=parseSop(snapshot).wires[0].name,restored=createDialogue({catalogText,interpretationText,invoke:asked.adapter.invoke,sessionId,clock});restored.restoreText(snapshot);assert.equal((await restored.reply({questionId:question.question.id,choice:1})).status,'solved');
 const strict=make({domainContextText:domain,contextText:'@mode semantic-goal.preference concept="interpretation" property="mode" theme="strict"\n'});assert.equal((await strict.session.submit({requestText:request})).status,'invalid_input');assert.equal(strict.adapter.calls.length,0);
 const unsupported=await asked.session.submit({requestText:request.replace('theme="asked"','invented="asked"')});assert.equal(unsupported.status,'invalid_input');assert.equal(unsupported.question,undefined);
});

test('restored suspended execution requires its original checkpoint and preserves prior accounting',async()=>{
 const journal=createMemoryJournal(),adapter=createDialogueFixture(catalog);let calls=0;
 const invoke=async call=>{calls++;await adapter.invoke(call);throw Error('Response lost after effect');};
 const session=createDialogue({catalogText,interpretationText,invoke,clock,sessionId:'missing_journal',domainContextText:sources,runOptions:{journal}});
 const result=await session.submit({requestText:copy});assert.equal(result.status,'needs_observation');assert.equal(calls,1);const snapshot=session.exportText();
 const restored=createDialogue({catalogText,interpretationText,invoke,clock,sessionId:'missing_journal',runOptions:{journal:createMemoryJournal()}});restored.restoreText(snapshot);
 const resumed=await restored.resume();assert.equal(resumed.status,'needs_checkpoint');assert.equal(calls,1);assert.equal(restored.history[0].steps,1);assert.equal(restored.history[0].spentCost,1);
 const newTask=await restored.submit({requestText:count});assert.equal(newTask.status,'needs_reconciliation');assert.equal(calls,1);
});
