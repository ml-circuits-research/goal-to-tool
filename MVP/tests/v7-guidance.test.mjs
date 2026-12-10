import test from 'node:test';
import assert from 'node:assert/strict';
import {frontierStep,goalGap,backwardRelevance,informationGain,assessProgress,chooseStrategy} from '../src/default-tools/guidance.mjs';
import {createThinkingSession} from '../src/thinking-session.mjs';
import {cognitiveRequest,buildToolCatalog,defaultTools} from '../src/default-tools/index.mjs';
import {createVerifiedFeedbackRecorder} from '../src/intuition-feedback.mjs';
import {loadCollection} from '../src/intuition/index.mjs';
import {createConversationToolFixture,registerToolDefinitions,cognitiveResult} from '../src/default-tools/index.mjs';
import {createValueWriter,emitSemantic} from '../src/values.mjs';
import {runAgent} from '../src/engine.mjs';
import {parseSop} from '../src/sop.mjs';
const graph={nodes:['s','a','b','c','g'],edges:[{from:'s',to:'a',cost:2},{from:'s',to:'b',cost:1},{from:'a',to:'g',cost:3},{from:'b',to:'c',cost:1},{from:'c',to:'g',cost:1}],start:'s',goal:'g',expansions:1};
const compiled=buildToolCatalog(defaultTools);

test('bounded search retains actual work and checks a returned path independently',()=>{
 let input=structuredClone(graph),previous=0,result;
 for(let slice=0;slice<10;slice++){
  result=frontierStep(input,{monotonicClock:()=>0});assert.notEqual(result.status,'invalid');
  assert.ok(result.value.totalExpanded>=previous);assert.ok(result.value.expanded<=1);previous=result.value.totalExpanded;
  if(result.value.solved)break;
  assert.equal(result.complete,false);assert.equal(result.status,'partial');input={...input,frontier:result.value.frontier};
 }
 assert.equal(result.value.solved,true);assert.ok(result.value.totalExpanded<=graph.nodes.length);
 const path=result.value.path;assert.equal(path[0],'s');assert.equal(path.at(-1),'g');
 const sum=path.slice(1).reduce((n,to,i)=>n+graph.edges.find(e=>e.from===path[i]&&e.to===to).cost,0);
 assert.equal(result.value.cost,sum);assert.equal(result.value.optimal,false);
});
test('a budget stop, a forged witness, and another problem are distinct',()=>{
 const initial=frontierStep({...graph,timeMs:0});assert.equal(initial.status,'partial');assert.equal(initial.value.expanded,0);
 const prior=initial.value.frontier;
 assert.equal(frontierStep({...graph,goal:'a',frontier:prior}).status,'invalid');
 const forged=structuredClone(prior);forged.open=[{node:'g',cost:0,path:['s','g']}];assert.equal(frontierStep({...graph,frontier:forged}).status,'invalid');
 assert.equal(frontierStep({...graph,maxFrontier:0}).status,'invalid');
 const exhausted=frontierStep({nodes:['a','b'],edges:[],start:'a',goal:'b'});assert.equal(exhausted.status,'not-found');assert.equal(exhausted.value.exhaustive,false);
});
test('heuristics report candidates or conditional calculations rather than new world facts',()=>{
 const gap=goalGap({goals:[{door:'open'},{light:'on'}],facts:[{door:'open',source:'observation'}]});assert.equal(gap.value.missingCount,1);assert.deepEqual(gap.evidence,[{goal:0,fact:0}]);
 const slice=backwardRelevance({goal:'z',facts:['a','unrelated'],rules:[{id:'r',head:'z',body:['a']}]});assert.deepEqual(slice.value.facts,['a']);assert.equal(slice.epistemic,'candidate');
 const gain=informationGain({hypotheses:[{id:'h1',weight:1},{id:'h2',weight:1}],questions:[{id:'split',answers:[{ids:['h1']},{ids:['h2']}]},{id:'nothing',answers:[{ids:['h1','h2']}]}]});assert.equal(gain.value.ranked[0].gainBits,1);assert.equal(gain.value.ranked[1].gainBits,0);
 assert.equal(informationGain({hypotheses:[{id:'h',weight:1}],questions:[{id:'q',answers:[]}]}).status,'invalid');
 assert.equal(assessProgress({before:{expanded:0},after:{expanded:5}}).value.goalEstablished,false);
 const strategy=chooseStrategy({problemType:'proof',budget:1,strategies:[{name:'expensive',for:'proof',cost:2,expectedGain:100}]});assert.equal(strategy.status,'not-found');
});
test('chat preserves partial frontier across SOP restart and does not confuse rendering with success',async()=>{
 const session=createThinkingSession({sessionId:'progress_restart',compiled});
 const first=await session.submit({requestText:cognitiveRequest('answer.progress-cnl',graph)});
 assert.equal(first.result.status,'solved','The inner goal rendered a progress response');assert.equal(first.status,'progress');assert.equal(first.goalEstablished,false);assert.equal(first.work.totalExpanded,1);
 assert.equal(parseSop(first.responseText).wires[0].status,'progress');assert.equal(parseSop(first.responseText).wires[0].goalEstablished,false);
 assert.deepEqual(first.result.calls.map(c=>c.tool),['guidance.frontier-step','answer.progress-cnl']);
 const restored=createThinkingSession({sessionId:'progress_restart',compiled,snapshotText:session.exportText()});
 let next;for(let i=0;i<10;i++){next=await restored.submitText('Continue.');if(next.goalEstablished)break;}
 assert.equal(next.status,'solved');assert.ok(next.work.totalExpanded<=graph.nodes.length);assert.match(next.cnlText,/checked path/);
 assert.ok(restored.history.length>1);assert.equal(restored.history[0].original,session.history[0].original);
 const again=createThinkingSession({sessionId:'progress_restart',compiled,snapshotText:restored.exportText()});const known=await again.submitText('Continue.');assert.equal(known.calls,0);assert.equal(known.goalEstablished,true);
});
test('human guidance changes only allowed heuristic controls; explicit revision resets the frontier',async()=>{
 const session=createThinkingSession({sessionId:'progress_revision',compiled});await session.submit({requestText:cognitiveRequest('answer.progress-cnl',graph)});
 await assert.rejects(session.continueSearch({goal:'a'}),/continuation/);
 const revised=await session.reviseSearch({input:{...graph,goal:'a',expansions:10},reason:'The user selected the nearer meeting point.'});assert.equal(revised.goalEstablished,true);assert.equal(session.jobs[0].revisions.length,1);assert.equal(session.jobs[0].path.at(-1),'a');
 const plain=await session.submitText('Please solve anything.');assert.equal(plain.status,'needs_input');
});
test('feedback selection is unlabelled, independently proved support labels positives, and operation replay is stable',()=>{
 const record=createVerifiedFeedbackRecorder({sessionId:'feedback_test'}),episode={id:'e1',group:'problem_1',goal:{concept:'prove',target:'b',known:[]},candidates:[{id:'f',concept:'assertion',roles:{atom:'a'}},{id:'r',concept:'rule',roles:{body:['a'],head:'b'}},{id:'noise',concept:'assertion',roles:{atom:'unrelated'}}]};
 const begin={event:{kind:'begin',episode}};assert.deepEqual(record(begin,{operationId:'op1'}),record(begin,{operationId:'op1'}));assert.throws(()=>record({event:{kind:'begin',episode:{...episode,id:'x'}}},{operationId:'op1'}),/reused/);
 record({event:{kind:'select',episodeId:'e1',candidateIds:['f','r'],modelId:'measured-model'}},{operationId:'op2'});assert.equal(record.episodes()[0].labels.length,0);
 const invalid=record({event:{kind:'resolve',episodeId:'e1',supportIds:['noise']}},{operationId:'op3'});assert.equal(invalid.verified,false);
 const done=record({event:{kind:'resolve',episodeId:'e1',supportIds:['f','r']}},{operationId:'op4'});assert.equal(done.verified,true);assert.equal(done.unlabelled,1);
 const restored=createVerifiedFeedbackRecorder({sessionId:'feedback_test'});restored.restoreText(record.exportText());assert.deepEqual(restored.episodes(),record.episodes());assert.deepEqual(loadCollection(restored.collectionText()).episodes,record.episodes());
});
test('a workspace write invalidates cached read receipts and the following plan reads the new revision',async()=>{
 const fixture=createConversationToolFixture('memory.retract-fact'),definitions=defaultTools.filter(d=>['memory.inspect-fact','memory.retract-fact','memory.trace-support'].includes(d.name)),registered=registerToolDefinitions(definitions,{context:fixture.context}),writer=createValueWriter('revision_input');
 const first=writer.lower('theme',{factId:'f1'}),change=writer.lower('theme',{factId:'f1',expectedRevision:0,reason:'Withdraw the source reading.'});
 const requestText=emitSemantic([
  {id:{$ref:'trace'},type:'semantic-goal.task',concept:'memory.trace-support',agent:'assistant',theme:first,depends:[{$ref:'before'},{$ref:'retract'}]},
  {id:{$ref:'retract'},type:'semantic-goal.task',concept:'memory.retract-fact',agent:'assistant',theme:change},
  {id:{$ref:'before'},type:'semantic-goal.task',concept:'memory.inspect-fact',agent:'assistant',theme:first},...writer.wires]);
 const result=await runAgent({catalogText:registered.catalogText,domainContextText:registered.domainContextText,requestText,invoke:registered.invoke});
 assert.equal(result.status,'solved',result.detail);assert.deepEqual(registered.calls.map(c=>c.tool),['memory.inspect-fact','memory.retract-fact','memory.inspect-fact','memory.trace-support']);
 const trace=cognitiveResult(result,'memory.trace-support');assert.equal(trace.value.allActive,false);assert.equal(trace.value.supports[0].status,'retracted');
});
