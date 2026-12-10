/** Bounded conversation working memory. Archived dialogue is read-only.
 * Writes are explicit, revision-checked and replayed by operation identity.
 */
import {parseSop,serializeCircuit,validateWires} from '../../lib/sop.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {createValueWriter,decodeValueReference,emitSemantic} from '../../lib/values.mjs';
import {stableKey,unboxData} from '../../lib/terms.mjs';
import {validateProgress} from '../../lib/progress.mjs';

const clone=value=>structuredClone(value);
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const name=/^[A-Za-z_][A-Za-z0-9_.-]*$/u;
const strings=value=>Array.isArray(value)&&value.every(item=>typeof item==='string');
export class ConversationError extends Error{constructor(code,message){super(message);this.code=code;}}
const fail=(code,message)=>{throw new ConversationError(code,message);};
export function finiteRecord(value,{maxNodes=100000,maxDepth=48}={}){
 let nodes=0;const ancestors=new Set();
 function visit(item,depth){if(++nodes>maxNodes||depth>maxDepth)fail('budget','Conversation value exceeds the structural budget');if(item===null||typeof item==='string'||typeof item==='boolean'||typeof item==='number'&&Number.isFinite(item))return;if(!Array.isArray(item)&&!plain(item))fail('invalid','Conversation values must be finite records, lists and scalars');if(ancestors.has(item))fail('invalid','Cyclic conversation data is not supported');ancestors.add(item);for(const [key,child]of Object.entries(item)){if(['__proto__','constructor','prototype'].includes(key))fail('invalid','Reserved record key');visit(child,depth+1);}ancestors.delete(item);}
 if(!plain(value))fail('invalid','Expected a record');visit(value,0);return value;
}
function requireText(value,label){if(typeof value!=='string'||value.length===0||value.length>65536)fail('invalid','Expected bounded nonempty '+label);return value;}
function requireId(value,label){if(typeof value!=='string'||!name.test(value)||value.length>128)fail('invalid','Expected a canonical '+label);return value;}
function validateFact(source){
 finiteRecord(source);const fact=clone(source);requireId(fact.id,'fact ID');requireText(fact.concept,'fact concept');if(!plain(fact.value))fail('invalid','A fact value must be a record');
 fact.identity??=fact.id;requireText(fact.identity,'fact identity');fact.source??='user';requireText(fact.source,'fact source');fact.branch??='main';requireId(fact.branch,'branch');fact.status??='accepted';
 if(!['accepted','derived','assumption','invalidated','retracted'].includes(fact.status))fail('invalid','Unknown fact status');
 fact.supports??=[];if(!strings(fact.supports))fail('invalid','Fact supports must name fact IDs');
 fact.revision??=0;if(!Number.isSafeInteger(fact.revision)||fact.revision<0)fail('invalid','Invalid fact revision');
 if(fact.status==='assumption'&&fact.branch==='main')fail('invalid','An assumption must use a separate branch');
 return fact;
}
export function validateTaskCircuit(circuit){
 requireText(circuit,'semantic-goal circuit');const result=checkSemanticGoal(circuit);if(!result.ok)fail('invalid','Invalid semantic-goal circuit: '+result.findings.map(row=>row.code).join(', '));
 const wires=parseSop(circuit).wires;if(wires[0]?.type!=='semantic-goal.task')fail('invalid','The active request must have a task root');return wires;
}
/** Constraint and preference wires and their literal carriers cannot be weakened. */
export function validateTaskRevision(original,proposed){
 const before=validateTaskCircuit(original),after=validateTaskCircuit(proposed),afterById=new Map(after.map(w=>[w.id.$ref,w]));
 const lexical=text=>new Map(checkSemanticGoal(text).wires.map(w=>[w.id,{type:w.type,slots:w.slots.map(s=>({key:s.key,kind:s.kind,raw:s.raw}))}])),beforeLexical=lexical(original),afterLexical=lexical(proposed);
 if(before[0].id.$ref!==after[0].id.$ref)fail('invalid','A revision must retain the root wire identity');
 const beforeById=new Map(before.map(w=>[w.id.$ref,w])),protectedIds=new Set();
 function protect(id){if(protectedIds.has(id))return;const wire=beforeById.get(id);if(!wire)return;protectedIds.add(id);for(const [key,value]of Object.entries(wire))if(key!=='id')for(const item of Array.isArray(value)?value:[value])if(item?.$ref)protect(item.$ref);}
 for(const wire of before)if(['semantic-goal.constraint','semantic-goal.preference'].includes(wire.type))protect(wire.id.$ref);
 for(const id of protectedIds)if(stableKey(beforeById.get(id))!==stableKey(afterById.get(id))||stableKey(beforeLexical.get(id))!==stableKey(afterLexical.get(id)))fail('invalid','The proposed revision changes a protected constraint or preference: @'+id);
 const refs=value=>(Array.isArray(value)?value:value===undefined?[]:[value]).filter(x=>x?.$ref).map(x=>x.$ref);
 for(const wire of before){const required=refs(wire.given).filter(id=>protectedIds.has(id));if(required.some(id=>!refs(afterById.get(wire.id.$ref)?.given).includes(id)))fail('invalid','The proposed revision disconnects a protected preference');}
 return true;
}
function validateTask(source){
 finiteRecord(source);const task=clone(source);requireId(task.id,'task ID');validateTaskCircuit(task.circuit);task.status??='active';if(!['active','suspended','completed','cancelled'].includes(task.status))fail('invalid','Unknown task status');
 task.version??=1;if(!Number.isSafeInteger(task.version)||task.version<1)fail('invalid','Invalid task version');task.expected??=[];task.supported??=[];if(!strings(task.expected)||!strings(task.supported)||task.supported.some(id=>!task.expected.includes(id)))fail('invalid','Task obligations and support must be compatible string lists');task.parent??='';if(typeof task.parent!=='string')fail('invalid','Invalid task parent');task.note??='';return task;
}
function validateQuestion(source){
 finiteRecord(source);const question=clone(source);requireId(question.id,'question ID');requireText(question.text,'question text');question.status??='open';if(!['open','resolved'].includes(question.status))fail('invalid','Unknown question status');question.datatype??='string';if(!['string','number','integer','boolean'].includes(question.datatype))fail('invalid','Question datatype must be scalar');question.options??=[];if(!Array.isArray(question.options))fail('invalid','Question options must be a list');question.task??='';question.answer??=null;return question;
}
const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([key,type])=>[key,{type,required:true}]))});
export const conversationWorkspaceSchemas={'conversation.workspace':shape({format:'number',revision:'number',data:'ref'})};

export function createConversationWorkspace({history=()=>[],facts=[],tasks=[],questions=[],maxRecords=10000,maxHistoryTurns=1000,maxSnapshotBytes=16*1024*1024}={}){
 if(typeof history!=='function')fail('invalid','History must be a read-only getter');
 for(const value of [maxRecords,maxHistoryTurns,maxSnapshotBytes])if(!Number.isSafeInteger(value)||value<1)fail('invalid','Workspace bounds must be positive integers');
 let revision=0,serial=0,factRows=facts.map(validateFact),taskRows=tasks.map(validateTask),questionRows=questions.map(validateQuestion),proposals=[],events=[],operations=[];
 const ids=(rows,label)=>{if(new Set(rows.map(r=>r.id)).size!==rows.length)fail('invalid','Duplicate '+label+' identity');};
 ids(factRows,'fact');ids(taskRows,'task');ids(questionRows,'question');
 function assertBounds(next){if(next.facts.length+next.tasks.length+next.questions.length+next.proposals.length+next.events.length+next.operations.length>maxRecords)fail('budget','Workspace record budget exhausted');finiteRecord(next);}
 function view(){return clone({revision,facts:factRows,tasks:taskRows,questions:questionRows,proposals,events});}
 function snapshot(){return clone({format:1,revision,serial,facts:factRows,tasks:taskRows,questions:questionRows,proposals,events,operations});}
 function readHistory(){const rows=history();if(!Array.isArray(rows))fail('invalid','History getter must return a list');if(rows.length>maxHistoryTurns)fail('budget','History exceeds the configured scan budget; use an indexed source');finiteRecord({rows});return clone(rows);}
 assertBounds(snapshot());
 function mutate(action,input,{operationId}={}){
  finiteRecord(input);requireText(operationId,'operation identity');const fingerprint=stableKey({action,input}),previous=operations.find(row=>row.operationId===operationId);
  if(previous){if(previous.fingerprint!==fingerprint)fail('conflict','Operation identity was already used for different arguments');return clone(previous.result);}
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision!==revision)fail('conflict','Workspace revision changed; inspect current state and propose again');
  const next=snapshot(),beforeRevision=revision,newRevision=revision+1;let value={};
  const fact=id=>{const found=next.facts.find(row=>row.id===id);if(!found)fail('not-found','Fact '+id+' does not exist');return found;};
  const task=id=>{const found=next.tasks.find(row=>row.id===id);if(!found)fail('not-found','Task '+id+' does not exist');return found;};
  function invalidateSupport(id){const pending=[id],removed=new Set();while(pending.length){const dependency=pending.pop();for(const row of next.facts)if(row.status==='derived'&&row.supports.includes(dependency)&&!removed.has(row.id)){row.status='invalidated';row.revision=newRevision;removed.add(row.id);pending.push(row.id);}}return [...removed];}
  function assertSupport(record){for(const id of record.supports){const support=fact(id);if(!['accepted','derived'].includes(support.status)||support.branch!=='main')fail('invalid','Confirmed facts cannot depend on missing or hypothetical evidence');}}
  if(action==='memory.propose-change'){
   if(!['assert','replace'].includes(input.action))fail('invalid','A proposed change is assert or replace');const proposed=validateFact(input.fact);if(proposed.status!=='accepted'||proposed.branch!=='main')fail('invalid','A confirmed change must be an accepted main-branch assertion');assertSupport(proposed);
   if(input.action==='replace')fact(proposed.id);else if(next.facts.some(row=>row.id===proposed.id))fail('conflict','Assertion identity already exists; propose replace');
   const proposal={id:'proposal_'+(++next.serial),kind:'fact',action:input.action,baseRevision:newRevision,fact:proposed,previous:input.action==='replace'?clone(fact(proposed.id)):null,reason:requireText(input.reason,'change reason'),status:'pending'};next.proposals.push(proposal);value={proposalId:proposal.id,baseRevision:newRevision,change:clone(proposal)};
  }else if(action==='memory.apply-change'){
   const proposed=next.proposals.find(row=>row.id===input.proposalId&&row.kind==='fact');if(!proposed)fail('not-found','Fact proposal does not exist');if(proposed.status!=='pending'||proposed.baseRevision!==revision)fail('conflict','Fact proposal is stale or already applied');assertSupport(proposed.fact);
   const changed=clone(proposed.fact);changed.revision=newRevision;let invalidated=[];
   if(proposed.action==='replace'){const old=fact(changed.id);invalidated=invalidateSupport(old.id);Object.assign(old,changed);}else{if(next.facts.some(row=>row.id===changed.id))fail('conflict','Assertion identity already exists');next.facts.push(changed);}
   proposed.status='applied';value={fact:changed,invalidated,proposalId:proposed.id};
  }else if(action==='memory.retract-fact'){
   const record=fact(input.factId);if(!['accepted','derived'].includes(record.status))fail('invalid','Only an active confirmed fact can be retracted');const invalidated=invalidateSupport(record.id);record.status='retracted';record.revision=newRevision;value={factId:record.id,invalidated,reason:requireText(input.reason,'retraction reason')};
  }else if(action==='memory.assume'){
   const record=validateFact({...input.fact,status:'assumption',branch:input.branch});if(next.facts.some(row=>row.id===record.id))fail('conflict','Assumption identity already exists');if(record.branch==='main')fail('invalid','Use a non-main hypothesis branch');record.revision=newRevision;next.facts.push(record);value={assumption:record};
  }else if(action==='task.add'){
   const record=validateTask({id:input.taskId,circuit:input.circuit,expected:input.expected??[],supported:[],status:'active',parent:input.parent??''});if(next.tasks.some(row=>row.id===record.id))fail('conflict','Task identity already exists');if(record.parent)task(record.parent);next.tasks.push(record);value={task:record};
  }else if(action==='task.propose-revision'){
   const record=task(input.taskId);validateTaskRevision(record.circuit,input.circuit);const proposal={id:'proposal_'+(++next.serial),kind:'task',taskId:record.id,taskVersion:record.version,baseRevision:newRevision,original:record.circuit,circuit:input.circuit,reason:requireText(input.reason,'revision reason'),status:'pending'};next.proposals.push(proposal);value={proposalId:proposal.id,baseRevision:newRevision,change:clone(proposal)};
  }else if(action==='task.apply-revision'){
   const proposed=next.proposals.find(row=>row.id===input.proposalId&&row.kind==='task');if(!proposed)fail('not-found','Task proposal does not exist');const record=task(proposed.taskId);if(proposed.status!=='pending'||proposed.baseRevision!==revision||proposed.taskVersion!==record.version)fail('conflict','Task proposal is stale or already applied');validateTaskRevision(record.circuit,proposed.circuit);record.circuit=proposed.circuit;record.version++;record.supported=[];record.status='active';proposed.status='applied';value={task:clone(record),proposalId:proposed.id};
  }else if(action==='task.suspend'||action==='task.resume'){
   const record=task(input.taskId),wanted=action==='task.suspend'?'active':'suspended';if(record.status!==wanted)fail('invalid','Task must be '+wanted+' for this transition');record.status=action==='task.suspend'?'suspended':'active';record.note=requireText(input.reason,'transition reason');record.version++;value={task:clone(record)};
  }else if(action==='question.resolve'){
   const question=next.questions.find(row=>row.id===input.questionId);if(!question)fail('not-found','Question does not exist');if(question.status!=='open')fail('conflict','Question is already resolved');if(!plain(input.answer)||!Object.hasOwn(input.answer,'value')||Object.keys(input.answer).length!==1)fail('invalid','An answer is a record containing exactly value');const answer=input.answer.value,valid=question.datatype==='integer'?Number.isSafeInteger(answer):question.datatype==='number'?typeof answer==='number'&&Number.isFinite(answer):typeof answer===question.datatype;if(!valid)fail('invalid','Question answer has the wrong datatype');if(question.options.length&&!question.options.some(option=>stableKey(option)===stableKey(answer)))fail('invalid','Answer is outside the displayed choices');question.status='resolved';question.answer=clone(answer);question.revision=newRevision;value={question:clone(question)};
  }else if(action==='host.observe-execution'){
   const record=task(input.taskId),errors=validateProgress(input.progressText);if(errors.length)fail('invalid','Invalid executive progress: '+errors.join('; '));const wires=parseSop(input.progressText).wires,completion=wires.filter(w=>w.type==='agent.completion');if(completion.length!==1||completion[0].execution!==input.executionId||completion[0].status!==input.status)fail('invalid','Executive result and completion receipt disagree');const assessment=wires.filter(w=>w.type==='agent.assessment').at(-1);if(assessment&&assessment.concept!==validateTaskCircuit(record.circuit)[0].concept)fail('invalid','Executive progress belongs to another task meaning');
   const obligations=assessment?wires.filter(w=>w.type==='agent.obligation'&&w.assessment.$ref===assessment.id.$ref&&w.kind==='want'):[];record.expected=[...new Set(obligations.map(w=>w.source))];record.supported=[...new Set(obligations.filter(w=>['supported','completed'].includes(w.state)).map(w=>w.source))];record.execution={id:input.executionId,status:input.status,progress:input.progressText};if(input.status==='solved')record.status='completed';record.version++;value={task:clone(record)};
  }else fail('invalid','Unknown workspace mutation');
  const previousRecords={};
  for(const [key,id,rows]of [['fact',value.fact?.id??value.factId,factRows],['task',value.task?.id,taskRows],['question',value.question?.id,questionRows],['proposal',input.proposalId,proposals]])if(id)previousRecords[key]=clone(rows.find(row=>row.id===id)??null);
  if(value.invalidated?.length)previousRecords.invalidated=clone(factRows.filter(row=>value.invalidated.includes(row.id)));
  value.revision=newRevision;next.revision=newRevision;const event={order:next.events.length+1,revision:newRevision,operationId,action,input:clone(input),previous:previousRecords,result:clone(value)};next.events.push(event);next.operations.push({operationId,fingerprint,result:clone(value)});assertBounds(next);
  revision=next.revision;serial=next.serial;factRows=next.facts;taskRows=next.tasks;questionRows=next.questions;proposals=next.proposals;events=next.events;operations=next.operations;
  if(revision!==beforeRevision+1)throw Error('Workspace revision invariant failed');return clone(value);
 }
 function exportText(){const writer=createValueWriter('workspace_value'),data=writer.lower('theme',snapshot()),text=serializeCircuit([{id:{$ref:'workspace'},type:'conversation.workspace',format:1,revision,data}])+emitSemantic(writer.wires);if(new TextEncoder().encode(text).length>maxSnapshotBytes)fail('budget','Workspace snapshot byte budget exhausted');return text;}
 function restoreText(text){
  if(typeof text!=='string'||new TextEncoder().encode(text).length>maxSnapshotBytes)fail('invalid','Invalid or oversized workspace snapshot');const wires=parseSop(text).wires,headers=wires.filter(row=>row.type==='conversation.workspace');if(headers.length!==1||validateWires(headers,conversationWorkspaceSchemas).length||headers[0].format!==1)fail('invalid','Invalid workspace header');
  const carriers=wires.filter(row=>row.type!=='conversation.workspace');if(carriers.some(row=>!row.type.startsWith('semantic-goal.'))||!checkSemanticGoal(emitSemantic(carriers),{mode:'context'}).ok)fail('invalid','Invalid workspace value circuit');
  const used=new Set(),decoded=decodeValueReference(headers[0].data,new Map(wires.map(w=>[w.id.$ref,w])),{used});if(!decoded.handled||carriers.some(row=>!used.has(row.id.$ref)))fail('invalid','Unconsumed workspace values');const next=unboxData(decoded.value);finiteRecord(next);
  if(next.format!==1||next.revision!==headers[0].revision||!Number.isSafeInteger(next.revision)||next.revision<0||!Number.isSafeInteger(next.serial)||next.serial<0)fail('invalid','Invalid workspace revision');
  for(const key of ['facts','tasks','questions','proposals','events','operations'])if(!Array.isArray(next[key]))fail('invalid','Invalid workspace collection');next.facts=next.facts.map(validateFact);next.tasks=next.tasks.map(validateTask);next.questions=next.questions.map(validateQuestion);ids(next.facts,'fact');ids(next.tasks,'task');ids(next.questions,'question');ids(next.proposals,'proposal');
  if(next.events.length!==next.revision||next.operations.length!==next.events.length||new Set(next.operations.map(row=>row.operationId)).size!==next.operations.length)fail('invalid','Inconsistent workspace operation history');
  for(const [index,event]of next.events.entries()){const operation=next.operations[index];if(event.order!==index+1||event.revision!==index+1||operation.operationId!==event.operationId||operation.fingerprint!==stableKey({action:event.action,input:event.input})||stableKey(operation.result)!==stableKey(event.result))fail('invalid','Inconsistent workspace operation record');}
  for(const proposal of next.proposals){requireId(proposal.id,'proposal ID');if(!['fact','task'].includes(proposal.kind)||!['pending','applied'].includes(proposal.status)||!Number.isSafeInteger(proposal.baseRevision)||proposal.baseRevision<1||proposal.baseRevision>next.revision)fail('invalid','Invalid proposal');if(proposal.kind==='task')validateTaskRevision(proposal.original,proposal.circuit);else validateFact(proposal.fact);}
  assertBounds(next);revision=next.revision;serial=next.serial;factRows=next.facts;taskRows=next.tasks;questionRows=next.questions;proposals=next.proposals;events=next.events;operations=next.operations;return {revision};
 }
 function observeExecution(taskId,result,{expectedRevision=revision,operationId}={}){if(!result||typeof result.progressText!=='string')fail('invalid','An executive progress report is required');return mutate('host.observe-execution',{taskId,executionId:result.executionId,status:result.status,progressText:result.progressText,expectedRevision},{operationId});}
 return Object.freeze({view,history:readHistory,mutate,observeExecution,exportText,restoreText,get revision(){return revision;}});
}
