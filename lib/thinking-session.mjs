import {providesIntent} from './intent-provider.mjs';
/** Chat orchestration with bounded, resumable work products. No runtime language model. */
import {createDialogue} from './dialogue.mjs';
import {presentReceiptRows} from './evidence-presentation.mjs';
import {defaultTools,buildToolCatalog,registerToolDefinitions,cognitiveRequest,cognitiveResult,workspaceRevisionText,defaultToolSchemas,createConversationWorkspace} from '../tools/default/index.mjs';
import {createVerifiedFeedbackRecorder} from './intuition-feedback.mjs';
import {parseSop,serializeCircuit,validateWires} from './sop.mjs';
import {decodeValueReference,createValueWriter,emitSemantic} from './values.mjs';
import {unboxData,stableKey,isRef} from './terms.mjs';
import {frontierStep} from '../tools/default/guidance.mjs';
import {checkSemanticGoal} from './semantic-goal.mjs';
import {visibleHistory} from './visible-history.mjs';

const clone=x=>structuredClone(x),ref=id=>({$ref:id});
const now=()=>globalThis.performance?.now()??Date.now();
const bytes=x=>new TextEncoder().encode(x).length;
const safe=x=>typeof x==='string'&&/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(x);
const unresolved=new Set(['needs_observation','paused','persistence_error','persistence_conflict','state_export_error','needs_checkpoint','needs_reconciliation']);
export const thinkingSessionSchemas={...defaultToolSchemas,
 'thinking.feedback':{open:false,fields:{text:{type:'string',required:true}}},
 'thinking.response':{open:false,fields:Object.fromEntries(Object.entries({status:'string',task:'string',goalEstablished:'boolean',continuationAvailable:'boolean',cnl:'string',original:'string',effective:'string',elapsedMs:'number',innerStatus:'string'}).map(([name,type])=>[name,{type,required:true}]))},
};

function decodeTask(text){
 let wires;try{wires=parseSop(text).wires;}catch{return null;}const root=wires[0];
 if(root?.type!=='semantic-goal.task')return null;
 if(!root.theme?.$ref)return {tool:root.concept,input:root.theme};
 try{const decoded=decodeValueReference(root.theme,wires);return {tool:root.concept,input:decoded.handled?unboxData(decoded.value):null};}catch{return null;}
}
function replaceInput(text,input){
 // Replace only this task's problem value. Other tasks may share a literal
 // carrier with it, so only newly unreachable old carriers can be removed.
 const wires=parseSop(text).wires,root=wires[0],used=new Set();
 decodeValueReference(root.theme,wires,{used});
 const ids=new Set(wires.map(w=>w.id.$ref));let prefix='slice_input';
 while([...ids].some(id=>id.startsWith(prefix+'_')))prefix+='x';
 const writer=createValueWriter(prefix);root.theme=writer.lower('theme',input);
 const all=[...wires,...writer.wires],byId=new Map(all.map(w=>[w.id.$ref,w])),reachable=new Set(),agenda=[root.id.$ref];
 while(agenda.length){const id=agenda.pop();if(reachable.has(id))continue;reachable.add(id);const wire=byId.get(id);if(!wire)continue;
  for(const [key,value]of Object.entries(wire))if(key!=='id')for(const item of Array.isArray(value)?value:[value])if(isRef(item))agenda.push(item.$ref);
 }
 return emitSemantic(all.filter(w=>!used.has(w.id.$ref)||reachable.has(w.id.$ref)),{sourceText:text});
}

export function createThinkingSession({sessionId='thinking',intuitionModel,intuitionRanker,definitions=defaultTools,compiled=buildToolCatalog(definitions),facts=[],tasks=[],questions=[],maxJobs=100,maxSnapshotBytes=32*1024*1024,runOptions={},historySource,clock=()=>Date.now(),monotonicClock=now,context={},snapshotText,presentEvidence=false,failurePresentationText='',requestProjection}={}){
 if(!safe(sessionId)||!Number.isSafeInteger(maxJobs)||maxJobs<1||!Number.isSafeInteger(maxSnapshotBytes)||maxSnapshotBytes<1)throw Error('Invalid thinking session configuration');
 if(intuitionRanker!==undefined&&typeof intuitionRanker!=='function')throw new TypeError('intuitionRanker must be callable');
 if(historySource!==undefined&&typeof historySource!=='function')throw new TypeError('historySource must be a read-only callback');
 const failures=presentEvidence?definitions.flatMap(tool=>(tool.failurePresentation??[]).map(notice=>({...notice,tool:tool.name}))):[];
 const presenters=presentEvidence?new Map(definitions.filter(tool=>tool.presentation).map(tool=>[tool.name,tool])):null;
 let hostHistory;
 let dialogue,sequence=0,busy=false,lastJob=null,contextSeeded=false,workspaceContextRevision=null,confirmedSnapshot=null;
 const history=()=>historySource?(hostHistory??visibleHistory(historySource,dialogue?.history??[])):(dialogue?.history??[]).filter(turn=>turn.status!=='running'),workspace=createConversationWorkspace({history,facts,tasks,questions});
 const feedbackRecorder=createVerifiedFeedbackRecorder({sessionId:sessionId+'_feedback'});
 const registered=registerToolDefinitions(definitions,{compiled,context:{...context,workspace,history,intuitionModel,intuitionRanker,feedbackRecorder,monotonicClock,knowledgeStore:runOptions.knowledgeStore??context.knowledgeStore}});
 const jobs=new Map();
 dialogue=createDialogue({catalogText:compiled.catalogText,interpretationText:compiled.interpretationText,invoke:registered.invoke,sessionId,clock,requestProjection,presentEvidence,failurePresentationText,failurePresentation:failures,runOptions:{...runOptions,monotonicClock,onState:async(snapshot,metadata)=>{confirmedSnapshot=metadata.initialized?clone(snapshot):null;if(runOptions.onState)await runOptions.onState(snapshot,metadata);}},domainContextText:''});

 async function exclusive(fn){
  if(busy)throw Error('Only one thinking turn may run at a time');
  busy=true;
  try{
   if(historySource)hostHistory=visibleHistory(historySource,dialogue.history);
   return await fn();
  }finally{hostHistory=undefined;busy=false;}
 }
 function responseEnvelope(fields){
  const row={id:ref('thinking_response'),type:'thinking.response',status:fields.status,task:fields.taskId??'',goalEstablished:fields.goalEstablished===true,continuationAvailable:fields.continuationAvailable===true,cnl:fields.cnlText??'',original:fields.originalRequestText??'',effective:fields.effectiveRequestText??'',elapsedMs:fields.elapsedMs??0,innerStatus:fields.innerStatus??fields.status};
  return {...fields,responseText:serializeCircuit([row])};
 }
 function receiptFor(result,tool){return cognitiveResult(result??{},tool)??cognitiveResult({facts:confirmedSnapshot?.records?.filter(record=>record.active).map(record=>record.fact)??[]},tool);}
 function intentReceipt(response,task){
  if(!task?.input||!registered.catalog.intents.has(task.tool))return null;
  const run=response.result,input=stableKey(task.input),solved=response.status==='solved';
  const claimed=solved&&run?.facts?.findLast(fact=>fact.concept==='intent-result'&&fact.intent===task.tool&&
   stableKey(unboxData(fact.input))===input);
  const call=solved?run?.calls?.findLast(row=>row.tool===claimed?.tool&&stableKey(row.args?.input)===input):
   response.status==='tool_stopped'?run?.calls?.at(-1):null;
  if(!call||stableKey(call.args?.input)!==input||
   !run.observations?.some(row=>row.tool===call.tool&&row.operation===call.operation))return null;
  if(!providesIntent(registered.catalog,call.tool,task.tool))return null;
  const receipt=cognitiveResult(run,call.tool);
  if(!receipt||stableKey(receipt.input)!==input)return null;
  return solved?(receipt.status==='ok'&&receipt.complete&&receipt.usable&&
   stableKey(receipt.value)===stableKey(unboxData(claimed.value))?receipt:null):
   (receipt.status!=='ok'?receipt:null);
 }
 function syncKnownWorkspaceRevision(){const row=parseSop(dialogue.context.domainContextText).wires.find(w=>w.type==='kb.fact'&&w.concept==='conversation-revision'&&w.scope==='main');workspaceContextRevision=row?.revision??null;}
 function present(response,started){
  // A confirmed reinterpretation can change the requested tool or problem. The
  // receipt must be matched against the effective request, never an old label.
  const task=decodeTask(response.effectiveRequestText??''),receipt=task?(receiptFor(response.result,task.tool)??intentReceipt(response,task)):null;
  const observation=receipt&&task.input!==null&&stableKey(receipt.input)===stableKey(task.input)?receipt:null;
  const {presentedEvidence:nativeEvidence,...fields}=response;
  let cnlText=response.cnlText??'',presentedEvidence=nativeEvidence===true;
  if(!response.question&&observation){
   if(response.status==='solved'){
    const rendered=presenters&&presentReceiptRows(observation,presenters.get(observation.tool));
    cnlText=rendered||observation.summary;
    presentedEvidence=Boolean(rendered);
   }else if(!response.presentedFailure&&!unresolved.has(response.status))cnlText=observation.summary+' '+cnlText;
  }
  const elapsedMs=Math.max(0,monotonicClock()-started);
  // Keep the machine-readable response in agreement with the visible answer.
  let responseText=response.responseText;
  if(responseText&&cnlText!==response.cnlText){const wires=parseSop(responseText).wires;const root=wires.find(w=>w.type==='dialogue.response');if(root){root.cnl=cnlText;responseText=serializeCircuit(wires);}}
  return {...fields,responseText,observation,cnlText,elapsedMs,...(presentedEvidence?{presentedEvidence:true}:{})};
 }
 async function executeRequest(requestText,options={}){
  const started=monotonicClock();confirmedSnapshot=null;
  if(!contextSeeded){dialogue.remember({domainContextText:registered.domainContextText});contextSeeded=true;workspaceContextRevision=workspace.revision;}
  // The internal revision is an identity, not a fresh user assertion. Repeating
  // the same one must not stale a pending clarification on an acknowledgement.
  const revisionText=workspaceContextRevision===workspace.revision?'':workspaceRevisionText(workspace);
  const response=await dialogue.submit({...options,requestText,domainContextText:revisionText+(options.domainContextText??'')});
  if(revisionText||workspaceContextRevision!==workspace.revision)syncKnownWorkspaceRevision();
  return present(response,started);
 }
 function problemError(input){
  // A zero-time slice validates all graph data and witnesses without expanding.
  const checked=frontierStep({...clone(input),timeMs:0});
  return checked.status==='invalid'?checked.summary:null;
 }
 function validateProblem(input){const error=problemError(input);if(error)throw Error(error);}
 function pendingResponse(){
  const question=dialogue.pendingQuestion;
  return responseEnvelope({status:'needs_input',question,goalEstablished:false,continuationAvailable:false,cnlText:'Please answer the pending question before continuing retained work. '+question.cnl});
 }
 function searchedValue(response,input){
  const rendered=response.observation?.tool==='answer.progress-cnl'?response.observation.value:null;
  const receipt=receiptFor(response.result,'guidance.frontier-step');
  const searched=rendered?.work??(receipt&&stableKey(receipt.input)===stableKey(input)?receipt.value:null);
  return {rendered,searched};
 }
 function recordSlice(job,response,input,requestText){
  const {rendered,searched}=searchedValue(response,input);
  job.slices++;job.input={...clone(input)};delete job.input.frontier;
  if(searched){
   job.frontier=clone(searched.frontier);job.totalExpanded=searched.totalExpanded;
   job.status=searched.solved?'solved':searched.canContinue?'progress':'exhausted';
   job.lastAnswer=rendered?.text??(searched.solved?'A checked path reaches '+input.goal+'.':'The goal is not established. Retained '+searched.frontier.open.length+' frontier states. Reply: Continue.');
   if(searched.solved){job.path=clone(searched.path);job.cost=searched.cost;}
  }else job.lastAnswer=response.cnlText;
  if(unresolved.has(response.status)&&response.result?.executionId)job.pendingExecution=response.result.executionId;else delete job.pendingExecution;
  const stopped=Boolean(response.question)||unresolved.has(response.status),goalEstablished=job.status==='solved'&&!stopped;
  if(stopped)job.lastAnswer=response.cnlText;
  // Without an accepted search observation, preserve the actual reason for the
  // stop. A blocked/invalid/uncertain operation is not computational progress.
  const status=stopped?response.status:searched?(goalEstablished?'solved':job.status==='exhausted'?'blocked':'progress'):response.status;
  const continuationAvailable=job.status==='progress'&&!response.question&&!unresolved.has(response.status)&&['progress','budget'].includes(status);
  job.continuationAvailable=continuationAvailable;
  const execution=response.result?.executionId,priorSteps=execution?job.executionUsage?.[execution]??0:0,newCalls=Math.max(0,(response.result?.steps??0)-priorSteps);
  if(execution){job.executionUsage??={};job.executionUsage[execution]=response.result.steps??0;}
  const slice={id:ref('slice'),type:'thinking.slice',task:job.id,order:job.slices,status,goalEstablished,elapsedMs:response.elapsedMs??0,calls:newCalls,detail:job.lastAnswer};
  job.sliceReports.push(slice);lastJob=job.id;
  return responseEnvelope({...response,status,taskId:job.id,goalEstablished,originalRequestText:job.originalRequestText??job.requestText,effectiveRequestText:requestText,cnlText:job.lastAnswer,continuationAvailable,innerStatus:response.status,newCalls:response.result?.calls?.slice(priorSteps)??[],dialogueResponseText:response.responseText,sliceText:serializeCircuit([slice]),work:searched?clone(searched):null});
 }
 function adoptProgress(response){
  const task=decodeTask(response.effectiveRequestText??'');
  if(task?.tool!=='answer.progress-cnl'||!checkSemanticGoal(response.effectiveRequestText).ok||problemError(task.input)||response.question||unresolved.has(response.status))return response;
  const {searched}=searchedValue(response,task.input);
  if(!searched&&response.status!=='budget')return response;
  // A reply or accepted alias can be the first executable path request too.
  // Adopt its already observed frontier; never repeat its first tool calls.
  if(jobs.size>=maxJobs||!Number.isSafeInteger(sequence+1))return responseEnvelope({...response,status:'budget',goalEstablished:false,continuationAvailable:false,innerStatus:response.status,cnlText:'The retained-task budget is full. Archive completed work before starting another retained search.'});
  const id='work_'+(++sequence),job={id,originalRequestText:response.originalRequestText,requestText:response.effectiveRequestText,input:clone(task.input),frontier:null,status:'progress',slices:0,totalExpanded:0,lastAnswer:'',path:[],cost:null,sliceReports:[],revisions:[]};
  jobs.set(id,job);return recordSlice(job,response,task.input,response.effectiveRequestText);
 }
 async function runSlice(job,updates={}){
  if(dialogue.pendingQuestion)return pendingResponse();
  if(dialogue.suspendedExecution){const saved=dialogue.suspendedExecution;return responseEnvelope({status:'needs_reconciliation',goalEstablished:false,continuationAvailable:false,originalRequestText:saved.original,effectiveRequestText:saved.effective,cnlText:'An earlier operation has an uncertain or suspended outcome. Reply: Resume. before continuing retained work.'});}
  if(job.status==='solved'){lastJob=job.id;return responseEnvelope({status:'solved',taskId:job.id,goalEstablished:true,continuationAvailable:false,originalRequestText:job.originalRequestText??job.requestText,effectiveRequestText:job.requestText,cnlText:job.lastAnswer,calls:0});}
  if(job.status==='exhausted'){lastJob=job.id;return responseEnvelope({status:'blocked',taskId:job.id,goalEstablished:false,continuationAvailable:false,originalRequestText:job.originalRequestText??job.requestText,effectiveRequestText:job.requestText,cnlText:'The retained frontier is exhausted. Revise the problem explicitly.',calls:0});}
  const allowed=new Set(['expansions','timeMs','maxFrontier','heuristic','weight']);
  if(Object.keys(updates).some(k=>!allowed.has(k)))throw Error('A continuation changes only slice budgets or declared heuristic estimates');
  const input={...clone(job.input),...clone(updates),...(job.frontier?{frontier:clone(job.frontier)}:{})};
  validateProblem(input);
  const requestText=replaceInput(job.requestText,input),response=await executeRequest(requestText);
  return recordSlice(job,response,input,requestText);
 }
 async function submit({requestText,...options}={}){
  let root;try{root=parseSop(requestText).wires[0];}catch{/* Invalid circuits go to dialogue diagnosis. */}
  if(root?.type==='semantic-goal.answer')return reply(requestText,options);
  return exclusive(async()=>{
  const task=decodeTask(requestText);
  if(task?.tool==='answer.progress-cnl'){
   if(task.input?.frontier!==undefined)return responseEnvelope({status:'needs_input',originalRequestText:requestText,effectiveRequestText:requestText,cnlText:'Start with a fresh problem. Restore a saved session to resume its frontier.',goalEstablished:false});
   if(jobs.size>=maxJobs)return responseEnvelope({status:'budget',originalRequestText:requestText,effectiveRequestText:requestText,cnlText:'The retained-task budget is full. Archive completed work before starting another retained search.',goalEstablished:false});
  }
  // Human omissions and malformed fields go through the normal typed dialogue
  // diagnosis. They must not throw before that layer can ask a useful question.
  return adoptProgress(await executeRequest(requestText,options));
 });}
 async function continueSearch({taskId=lastJob,...updates}={}){return exclusive(async()=>{const job=jobs.get(taskId);if(!job)throw Error('Unknown retained task');return runSlice(job,updates);});}
 async function reviseSearch({taskId=lastJob,input,reason}={}){return exclusive(async()=>{
  if(dialogue.pendingQuestion)return pendingResponse();
  if(dialogue.suspendedExecution){const saved=dialogue.suspendedExecution;return responseEnvelope({status:'needs_reconciliation',goalEstablished:false,continuationAvailable:false,originalRequestText:saved.original,effectiveRequestText:saved.effective,cnlText:'Resume the suspended operation before revising retained work. Reply: Resume.'});}
  const job=jobs.get(taskId);if(!job||typeof reason!=='string'||!reason.trim())throw Error('A known task and an explicit revision reason are required');
  if(input?.frontier!==undefined)throw Error('A revised problem starts a new frontier');validateProblem(input);
  job.revisions.push({requestText:job.requestText,originalRequestText:job.originalRequestText??job.requestText,input:clone(job.input),frontier:clone(job.frontier),status:job.status,reason,slices:job.slices});
  job.requestText=replaceInput(job.requestText,input);job.originalRequestText=job.requestText;job.input=clone(input);job.frontier=null;job.status='progress';job.path=[];job.cost=null;job.totalExpanded=0;
  return runSlice(job);
 });}
 async function reply(answerText,options={}){return exclusive(async()=>{
  const question=dialogue.pendingQuestion;
  if(!question)return responseEnvelope({status:'needs_input',goalEstablished:false,cnlText:'There is no pending question. Submit a new semantic-goal task, or continue retained work.'});
  const started=monotonicClock();confirmedSnapshot=null;
  const revisionText=workspaceContextRevision===workspace.revision?'':workspaceRevisionText(workspace);
  if(revisionText||options.contextText||options.domainContextText){try{dialogue.remember({contextText:options.contextText??'',domainContextText:revisionText+(options.domainContextText??'')});syncKnownWorkspaceRevision();}catch(error){return responseEnvelope({status:'needs_input',question,goalEstablished:false,cnlText:'The supplied context is not usable: '+error.message+'. No new context was retained.'});}}
  const response=present(await dialogue.reply({questionId:question.id,answerText}),started);
  if(workspaceContextRevision!==workspace.revision)syncKnownWorkspaceRevision();
  return adoptProgress(response);
 });}
 async function resume(){return exclusive(async()=>{
  const suspended=dialogue.suspendedExecution,started=monotonicClock();confirmedSnapshot=null;
  const response=present(await dialogue.resume(),started);
  if(workspaceContextRevision!==workspace.revision)syncKnownWorkspaceRevision();
  // A journal resume may finish the first slice or a retained slice. Its
  // effective request identifies the latter by the exact retained frontier.
  const task=decodeTask(response.effectiveRequestText??'');
  if(task?.tool==='answer.progress-cnl'&&task.input?.frontier){
   const job=[...jobs.values()].find(j=>j.pendingExecution===suspended?.execution)??[...jobs.values()].filter(j=>stableKey(j.frontier)===stableKey(task.input.frontier)&&stableKey([j.input.nodes,j.input.edges,j.input.start,j.input.goal])===stableKey([task.input.nodes,task.input.edges,task.input.start,task.input.goal])).find(j=>j.id===lastJob);
   if(job)return recordSlice(job,response,task.input,response.effectiveRequestText);
  }
  return adoptProgress(response);
 });}
 async function submitText(text){
  if(typeof text!=='string')throw Error('Chat text must be a string');
  const trimmed=text.trim();
  if(/^Continue\.?$/iu.test(trimmed)){
   if(dialogue.pendingQuestion)return pendingResponse();
   if(!lastJob||!jobs.has(lastJob))return responseEnvelope({status:'needs_input',goalEstablished:false,continuationAvailable:false,cnlText:'There is no retained search to continue. Submit a semantic-goal task first.'});
   return continueSearch();
  }
  if(/^Resume\.?$/iu.test(trimmed))return resume();
  if(trimmed.startsWith('@')){
   let root;try{root=parseSop(text).wires[0];}catch{/* The dialogue reports malformed circuits. */}
   if(root?.type==='semantic-goal.answer')return reply(text);
   return submit({requestText:text});
  }
  if(dialogue.pendingQuestion)return reply(text);
  return responseEnvelope({status:'needs_input',goalEstablished:false,cnlText:'Supply a semantic-goal task circuit, or use the displayed English command. To continue a retained search, reply: Continue.'});
 }
 function exportText(){
  if(busy)throw Error('Export at an observation boundary');
  const writer=createValueWriter('thinking_value',{maxNodes:1000000}),rows=[{id:ref('thinking'),type:'thinking.session',format:1,name:sessionId,sequence,dialogue:dialogue.exportText(),workspace:workspace.exportText(),jobs:writer.write([...jobs.values()]),...(lastJob?{lastJob}:{})},{id:ref('feedback'),type:'thinking.feedback',text:feedbackRecorder.exportText()}];
  const text=serializeCircuit(rows)+emitSemantic(writer.wires);if(bytes(text)>maxSnapshotBytes)throw Error('Thinking snapshot byte budget exhausted');return text;
 }
 function restoreText(text){
  if(busy||jobs.size||dialogue.history.length||workspace.revision||facts.length||tasks.length||questions.length)throw Error('Restore into an empty thinking session');
  if(typeof text!=='string'||bytes(text)>maxSnapshotBytes)throw Error('Thinking snapshot byte budget exhausted');
  const wires=parseSop(text).wires,headers=wires.filter(w=>w.type.startsWith('thinking.')),root=headers.find(w=>w.type==='thinking.session'),feedback=headers.find(w=>w.type==='thinking.feedback');
  if(headers.length!==2||validateWires(headers,thinkingSessionSchemas).length||!root||root.format!==1||root.name!==sessionId||!Number.isSafeInteger(root.sequence)||root.sequence<0||!feedback)throw Error('Invalid thinking session identity');
  const rows=unboxData(decodeValueReference(root.jobs,wires,{maxNodes:1000000,maxValueCells:1000000}).value),ids=new Set();
  if(!Array.isArray(rows)||rows.length>maxJobs)throw Error('Invalid job list');
  for(const job of rows){
   const identity=/^work_([1-9]\d*)$/.exec(job.id??'');
   if(!identity||!Number.isSafeInteger(Number(identity[1]))||Number(identity[1])>root.sequence||ids.has(job.id)||!['progress','solved','exhausted'].includes(job.status)||!Number.isSafeInteger(job.slices)||job.slices<0||!Array.isArray(job.sliceReports)||job.sliceReports.length!==job.slices||!Array.isArray(job.revisions))throw Error('Invalid retained job or identity sequence');
   if(job.pendingExecution!==undefined&&!safe(job.pendingExecution)||job.executionUsage!==undefined&&(job.executionUsage===null||typeof job.executionUsage!=='object'||Array.isArray(job.executionUsage)||Object.entries(job.executionUsage).some(([id,steps])=>!safe(id)||!Number.isSafeInteger(steps)||steps<0)))throw Error('Invalid retained execution accounting');
   ids.add(job.id);const request=decodeTask(job.requestText);
   if(request?.tool!=='answer.progress-cnl'||!request.input||stableKey([request.input.nodes,request.input.edges,request.input.start,request.input.goal])!==stableKey([job.input.nodes,job.input.edges,job.input.start,job.input.goal]))throw Error('Retained job differs from its semantic goal');
   validateProblem({...job.input,...(job.frontier?{frontier:job.frontier}:{})});
   if(job.status==='solved'){
    // Recheck a stored success witness. Snapshot text is not a proof by itself.
    const witness={format:1,signature:job.frontier?.signature,open:[{node:job.input.goal,cost:job.cost,path:job.path}],best:[{node:job.input.goal,cost:job.cost}],expanded:job.totalExpanded,discarded:0};
    const checked=frontierStep({...job.input,frontier:witness,expansions:1,timeMs:1000});
    if(checked.status!=='ok'||!checked.value.solved)throw Error('Stored success has no valid path witness');
   }
  }
  if(root.lastJob!==undefined&&!ids.has(root.lastJob))throw Error('The active retained task does not exist');
  // Validate all subordinate snapshots in disposable instances before committing.
  const probeWorkspace=createConversationWorkspace({history});probeWorkspace.restoreText(root.workspace);
  const probeDialogue=createDialogue({catalogText:compiled.catalogText,interpretationText:compiled.interpretationText,invoke:registered.invoke,sessionId,clock,requestProjection,runOptions});probeDialogue.restoreText(root.dialogue);
  const probeFeedback=createVerifiedFeedbackRecorder({sessionId:sessionId+'_feedback'});probeFeedback.restoreText(feedback.text);
  workspace.restoreText(root.workspace);dialogue.restoreText(root.dialogue);feedbackRecorder.restoreText(feedback.text);sequence=root.sequence;contextSeeded=Boolean(dialogue.context.domainContextText);syncKnownWorkspaceRevision();
  for(const job of rows)jobs.set(job.id,clone(job));lastJob=root.lastJob??rows.at(-1)?.id??null;
  return {turns:dialogue.history.length,jobs:jobs.size};
 }
 if(snapshotText)restoreText(snapshotText);
 return {submit,submitText,reply,resume,continueSearch,reviseSearch,exportText,restoreText,workspace,feedbackRecorder,dialogue,registered,get jobs(){return clone([...jobs.values()]);},get activeJob(){return lastJob?clone(jobs.get(lastJob)):null;},get history(){return clone(history());}};
}
