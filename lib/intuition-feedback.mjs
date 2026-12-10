/** Replayable, bounded operation boundary around the independently checked collector. */
import {createEpisodeCollector} from './intuition/collection.mjs';
import {serializeCircuit,parseSop,validateWires} from './sop.mjs';
import {createValueWriter,decodeValueReference,emitSemantic} from './values.mjs';
import {stableKey,unboxData} from './terms.mjs';

export const feedbackSchemas={'intuition.feedback-journal':{open:false,fields:{format:{type:'number',required:true},session:{type:'string',required:true},commands:{type:'ref',required:true}}}};
const clone=x=>structuredClone(x);
const bytes=x=>new TextEncoder().encode(x).length;
export function createVerifiedFeedbackRecorder({sessionId='feedback',maxOperations=10000,maxBytes=16*1024*1024,...collectorOptions}={}){
 if(!Number.isSafeInteger(maxOperations)||maxOperations<1||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw TypeError('Invalid feedback journal limits');
 let collector=createEpisodeCollector({sessionId,...collectorOptions});
 const commands=[],receipts=new Map();
 function encode(rows){const writer=createValueWriter('feedback_value',{maxNodes:1000000});return serializeCircuit([{id:{$ref:'feedback'},type:'intuition.feedback-journal',format:1,session:sessionId,commands:writer.write(rows)}])+emitSemantic(writer.wires);}
 function perform(target,event){
  if(!event||typeof event!=='object'||Array.isArray(event))throw TypeError('A feedback event record is required');
  if(event.kind==='begin'){if(!event.episode)throw TypeError('A begin event needs an episode');return {recorded:true,episodeId:target.begin(event.episode),labelsAdded:0};}
  if(event.kind==='select')return target.select(event.episodeId,{candidateIds:event.candidateIds,modelId:event.modelId,policy:event.policy});
  if(event.kind==='resolve')return target.resolve(event.episodeId,{supportIds:event.supportIds,negativeIds:event.negativeIds,verifier:event.verifier});
  throw TypeError('Feedback kind must be begin, select or resolve');
 }
 const record=(input,{operationId}={})=>{
  if(typeof operationId!=='string'||!operationId.length||operationId.length>256)throw TypeError('A bounded operation identity is required');
  const fingerprint=stableKey(input),prior=receipts.get(operationId);
  if(prior){if(prior.fingerprint!==fingerprint)throw TypeError('An operation identity cannot be reused with other feedback');return clone(prior.result);}
  if(commands.length>=maxOperations)throw Error('Feedback operation budget exhausted; archive this batch');
  const command={operationId,input:clone(input)};
  // Enforce storage limits before the collector changes. Verifier callbacks are trusted host code.
  if(bytes(encode([...commands,command]))>maxBytes)throw Error('Feedback journal byte budget exhausted');
  const result=perform(collector,command.input.event);
  commands.push(command);receipts.set(operationId,{fingerprint,result:clone(result)});return clone(result);
 };
 record.exportText=()=>encode(commands);
 record.collectionText=()=>collector.exportText();
 record.episodes=()=>collector.episodes;
 record.restoreText=text=>{
  if(commands.length)throw Error('Restore feedback into an empty recorder');
  if(typeof text!=='string'||bytes(text)>maxBytes)throw Error('Feedback journal byte budget exhausted');
  const wires=parseSop(text).wires,headers=wires.filter(w=>w.type==='intuition.feedback-journal');
  if(headers.length!==1||validateWires(headers,feedbackSchemas).length||headers[0].format!==1||headers[0].session!==sessionId)throw Error('Invalid feedback journal identity');
  const rows=unboxData(decodeValueReference(headers[0].commands,wires,{maxNodes:1000000,maxValueCells:1000000}).value);
  if(!Array.isArray(rows)||rows.length>maxOperations)throw Error('Invalid feedback command list');
  const fresh=createEpisodeCollector({sessionId,...collectorOptions}),next=new Map();
  for(const row of rows){if(!row||typeof row.operationId!=='string'||!row.operationId.length||next.has(row.operationId))throw Error('Invalid stored feedback operation');const fingerprint=stableKey(row.input),result=perform(fresh,row.input.event);next.set(row.operationId,{fingerprint,result:clone(result)});}
  collector=fresh;commands.push(...clone(rows));for(const [key,value]of next)receipts.set(key,value);return {operations:commands.length,episodes:collector.episodes.length};
 };
 return record;
}
