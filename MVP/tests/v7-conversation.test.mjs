import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {conversationTools,createConversationToolFixture,createConversationWorkspace,validateTaskRevision} from '../src/default-tools/conversation.mjs';
import {runAgent} from '../src/engine.mjs';
import {loadCatalog} from '../src/contracts.mjs';
import {createDialogueFixture} from '../examples/dialogue/adapter.mjs';
const byName=new Map(conversationTools.map(tool=>[tool.name,tool]));
async function execute(name,input,context){const tool=byName.get(name);for(const dep of tool.dependencies??[]){const result=await execute(dep.tool,input,context);assert.equal(result.status,'ok',dep.tool+': '+result.summary);context.evidence[dep.as]=result.value;}return tool.run(input,context);}

test('all30 conversation capabilities have distinct names and execute their real sample',async()=>{
 assert.equal(conversationTools.length,30);assert.equal(byName.size,30);
 for(const tool of conversationTools){const fixture=createConversationToolFixture(tool.name),result=await execute(tool.name,structuredClone(tool.sample.input),fixture.context);assert.equal(result.status,'ok',tool.name+': '+result.summary);assert.equal(result.complete,true,tool.name);assert.equal(typeof result.summary,'string');assert.ok(result.summary.length);assert.equal(typeof result.value,'object');assert.ok(Array.isArray(result.evidence));}
});
test('archived rejected observations are inspectable but excluded from accepted evidence',async()=>{
 const fixture=createConversationToolFixture('history.get-observations'),read=byName.get('history.get-observations');
 const accepted=await read.run({turn:1},fixture.context);assert.equal(accepted.value.rows.length,1);assert.equal(accepted.value.rows[0].accepted,true);
 const all=await read.run({turn:1,includeRejected:true},fixture.context);assert.equal(all.value.rows.length,2);
 const provenance=await byName.get('history.provenance').run({operation:'rejected_count_1'},fixture.context);assert.equal(provenance.value.records[0].accepted,false);assert.deepEqual(provenance.evidence,[]);
});
test('history summarization and task status consume declared prerequisite results',async()=>{
 const fixture=createConversationToolFixture('history.get-task-status'),tool=byName.get('history.get-task-status');
 assert.equal((await tool.run({turn:1},fixture.context)).status,'invalid');
 assert.equal((await execute(tool.name,{turn:1},fixture.context)).value.completed,true);
 const summary=await execute('history.summarize',{},fixture.context);assert.deepEqual(summary.value.statusCounts,{solved:1,blocked:1});
});
test('history pagination reports partial results rather than false exhaustive completion',async()=>{
 const fixture=createConversationToolFixture('history.list-turns'),tool=byName.get('history.list-turns');
 const first=await tool.run({limit:1},fixture.context);assert.equal(first.status,'partial');assert.equal(first.complete,false);assert.equal(first.value.nextOffset,1);
 const second=await tool.run({limit:1,offset:1},fixture.context);assert.equal(second.complete,true);assert.equal(second.value.rows[0].turn,2);
 assert.equal((await tool.run({limit:0},fixture.context)).status,'invalid');
});
test('retrieved records and history snapshots cannot mutate their sources',async()=>{
 const fixture=createConversationToolFixture('memory.inspect-fact'),result=await byName.get('memory.inspect-fact').run({factId:'f1'},fixture.context);result.value.fact.value.celsius=999;
 assert.equal(fixture.workspace.view().facts.find(row=>row.id==='f1').value.celsius,20);
 const history=fixture.workspace.history();history[0].effective='altered';assert.notEqual(fixture.workspace.history()[0].effective,'altered');
});
test('conflicts concern shared identities, while assumptions remain outside main context',async()=>{
 const fixture=createConversationToolFixture('memory.find-conflicts'),result=await byName.get('memory.find-conflicts').run({},fixture.context);assert.equal(result.value.conflicts.length,1);assert.deepEqual(result.value.conflicts[0].facts.map(row=>row.id),['f1','f2']);
 const listed=await byName.get('memory.list-facts').run({},fixture.context);assert.ok(listed.value.rows.every(row=>row.status!=='assumption'));
 const branch=await byName.get('memory.list-facts').run({branch:'alpha'},fixture.context);assert.equal(branch.value.rows[0].status,'assumption');
});
test('writes require operation identity and exact revision without partial mutation',async()=>{
 const fixture=createConversationToolFixture('memory.retract-fact'),tool=byName.get('memory.retract-fact'),input=structuredClone(tool.sample.input);
 assert.equal((await tool.run(input,{...fixture.context,operationId:undefined})).status,'invalid');assert.equal(fixture.workspace.revision,0);
 assert.equal((await tool.run({...input,expectedRevision:9},fixture.context)).status,'invalid');assert.equal(fixture.workspace.revision,0);
 assert.equal((await tool.run(input,fixture.context)).status,'ok');assert.equal(fixture.workspace.revision,1);
});
test('replay returns the original receipt and cannot repeat or change a mutation',async()=>{
 const fixture=createConversationToolFixture('memory.retract-fact'),tool=byName.get('memory.retract-fact'),input=structuredClone(tool.sample.input);
 const first=await tool.run(input,fixture.context),second=await tool.run(input,fixture.context);assert.deepEqual(second,first);assert.equal(fixture.workspace.view().events.length,1);
 const changed=await tool.run({...input,factId:'f2'},fixture.context);assert.equal(changed.status,'invalid');assert.equal(fixture.workspace.revision,1);
});
test('applying a correction invalidates dependent conclusions and retains the original event',async()=>{
 const fixture=createConversationToolFixture('memory.apply-change');assert.equal(fixture.workspace.view().facts.find(row=>row.id==='f1').value.celsius,20);
 const result=await execute('memory.apply-change',{expectedRevision:1,proposalId:'proposal_1'},fixture.context);assert.deepEqual(result.value.invalidated,['f3']);
 assert.equal(fixture.workspace.view().facts.find(row=>row.id==='f1').value.celsius,21);assert.equal(fixture.workspace.view().facts.find(row=>row.id==='f3').status,'invalidated');assert.equal(fixture.workspace.view().events.length,2);
 const inspection=await byName.get('memory.inspect-fact').run({factId:'f1'},fixture.context);assert.equal(inspection.value.changes.at(-1).previous.fact.value.celsius,20);assert.equal(inspection.value.changes.at(-1).result.fact.value.celsius,21);
});
test('intervening changes make a proposal stale even with the newest CAS revision',async()=>{
 const fixture=createConversationToolFixture('memory.apply-change');fixture.workspace.mutate('memory.assume',{expectedRevision:1,branch:'beta',fact:{id:'newHyp',concept:'test',value:{x:1}}},{operationId:'another_operation'});
 const result=await byName.get('memory.apply-change').run({expectedRevision:2,proposalId:'proposal_1'},fixture.context);assert.equal(result.status,'invalid');assert.equal(fixture.workspace.view().facts.find(row=>row.id==='f1').value.celsius,20);assert.equal(fixture.workspace.revision,2);
});
test('support tracing distinguishes missing inactive and budget-limited evidence',async()=>{
 const fixture=createConversationToolFixture('memory.trace-support');let result=await execute('memory.trace-support',{factId:'f3'},fixture.context);assert.equal(result.value.allActive,true);assert.equal(result.value.supports.length,2);
 result=await execute('memory.trace-support',{factId:'f3',maxVisited:1},fixture.context);assert.equal(result.status,'partial');assert.equal(result.value.allActive,false);
 fixture.workspace.mutate('memory.retract-fact',{expectedRevision:0,factId:'f1',reason:'withdrawn'},{operationId:'retract'});result=await execute('memory.trace-support',{factId:'f3'},fixture.context);assert.equal(result.value.allActive,false);
});
test('task revisions cannot remove change or disconnect a protected preference',async()=>{
 const fixture=createConversationToolFixture('task.propose-revision'),tool=byName.get('task.propose-revision'),input=structuredClone(tool.sample.input);
 for(const circuit of ['@g semantic-goal.task concept="solve" agent=assistant theme="case-b"\n',input.circuit.replace('quantity=10','quantity=100'),input.circuit.replace(' given=$limit','')]){const result=await tool.run({...input,circuit},fixture.context);assert.equal(result.status,'invalid');assert.equal(fixture.workspace.revision,0);}
 assert.equal((await tool.run(input,fixture.context)).status,'ok');
});
test('lexical content in protected constraints is preserved across revisions',()=>{
 const original='@g semantic-goal.task concept="solve" agent=assistant given=$c\n@c semantic-goal.constraint concept="target" theme="asked"\n';
 assert.throws(()=>validateTaskRevision(original,original.replace('theme="asked"','theme=asked')),/protected/);
});
test('applying a task revision preserves original history and resets stale support',async()=>{
 const fixture=createConversationToolFixture('task.apply-revision'),before=fixture.workspace.history();const result=await execute('task.apply-revision',{expectedRevision:1,proposalId:'proposal_1'},fixture.context);assert.match(result.value.task.circuit,/case-b/);assert.equal(result.value.task.version,2);assert.deepEqual(result.value.task.supported,[]);assert.deepEqual(fixture.workspace.history(),before);
});
test('question answers preserve type and advertised alternatives',async()=>{
 const fixture=createConversationToolFixture('question.resolve'),tool=byName.get('question.resolve');for(const answer of [{value:'west'},{value:12},'north']){assert.equal((await tool.run({expectedRevision:0,questionId:'q1',answer},fixture.context)).status,'invalid');assert.equal(fixture.workspace.revision,0);}
 assert.equal((await tool.run(tool.sample.input,fixture.context)).value.question.answer,'north');
 const numeric=createConversationWorkspace({questions:[{id:'q',text:'How many?',datatype:'integer'}]});const result=numeric.mutate('question.resolve',{expectedRevision:0,questionId:'q',answer:{value:7}},{operationId:'numeric_answer'});assert.equal(result.question.answer,7);
});
test('workspace SOP snapshot restores revisions proposals and idempotent operation receipts',async()=>{
 const fixture=createConversationToolFixture('task.apply-revision'),tool=byName.get('task.apply-revision'),input=structuredClone(tool.sample.input);const first=await tool.run(input,fixture.context),text=fixture.workspace.exportText();assert.match(text,/conversation.workspace/);const restored=createConversationWorkspace();restored.restoreText(text);assert.deepEqual(restored.view(),fixture.workspace.view());const replay=await tool.run(input,{...fixture.context,workspace:restored});assert.deepEqual(replay,first);assert.equal(restored.revision,2);
});
test('malformed snapshots are rejected without altering live state',()=>{
 const fixture=createConversationToolFixture('memory.list-facts'),text=fixture.workspace.exportText(),before=fixture.workspace.view();assert.throws(()=>fixture.workspace.restoreText(text.replace('format=1 revision=0','format=1 revision=8')),/revision/);assert.deepEqual(fixture.workspace.view(),before);
});
test('record budgets reject mutation atomically and history scans have explicit bounds',async()=>{
 const work=createConversationWorkspace({maxRecords:1});assert.throws(()=>work.mutate('memory.assume',{expectedRevision:0,branch:'x',fact:{id:'a',concept:'x',value:{}}},{operationId:'one'}),/budget/);assert.equal(work.revision,0);assert.equal(work.view().facts.length,0);
 const huge=createConversationWorkspace({history:()=>Array.from({length:3},(_,i)=>({order:i+1})),maxHistoryTurns:2});assert.throws(()=>huge.history(),/budget/);
});
test('host-only executive progress derives support from actual validated runAgent evidence',async()=>{
 const [catalogText,requestText]=await Promise.all([readFile(new URL('../examples/dialogue/catalog.sop',import.meta.url),'utf8'),Promise.resolve('@g semantic-goal.task concept="double" quantity=3 agent=assistant\n')]);const fixture=createDialogueFixture(loadCatalog(catalogText));const result=await runAgent({catalogText,requestText,invoke:fixture.invoke,executionId:'observe_real'});assert.equal(result.status,'solved');const work=createConversationWorkspace({tasks:[{id:'double',circuit:requestText}]});const updated=work.observeExecution('double',result,{expectedRevision:0,operationId:'record_real'});assert.equal(updated.task.status,'completed');assert.ok(updated.task.supported.length);assert.deepEqual(updated.task.supported,updated.task.expected);
 assert.throws(()=>work.observeExecution('double',{...result,status:'blocked'},{expectedRevision:1,operationId:'wrong_result'}),/disagree/);assert.equal(work.revision,1);
});
