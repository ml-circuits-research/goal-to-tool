/** Typed clarification of literal task arguments. No guesses, tool calls or type coercion. */
import {checkSemanticGoal} from './semantic-goal.mjs';
import {parseSop} from './sop.mjs';
import {matchesDatatype} from './types.mjs';
import {createValueWriter,decodeValueReference,emitSemantic} from './values.mjs';
import {isRef,unboxData,stableKey} from './terms.mjs';

const own=(value,key)=>value!==null&&typeof value==='object'&&Object.hasOwn(value,key);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const ref=id=>({$ref:id});
const escaped=value=>String(value).replaceAll('~','~0').replaceAll('/','~1');
const pointer=path=>path.map(value=>'/'+escaped(value)).join('');
const pathOf=text=>text===''?[]:text.startsWith('/')?text.slice(1).split('/').map(value=>value.replaceAll('~1','/').replaceAll('~0','~')):null;
const safeSet=(target,key,value)=>Object.defineProperty(target,key,{value,writable:true,enumerable:true,configurable:true});

function literal(wire,role,wires){
 if(!Object.hasOwn(wire,role))return {handled:true,value:undefined,used:new Set()};
 const source=wire[role];
 if(Array.isArray(source))return {handled:false};
 if(!isRef(source))return {handled:true,value:source,used:new Set()};
 const used=new Set(),decoded=decodeValueReference(source,wires,{used});
 return {...decoded,value:decoded.handled?unboxData(decoded.value):undefined,used};
}

/** Locate one concrete repair. Limits bound traversal even with a very large literal. */
function firstIssue(value,datatype,types,path=[],budget={nodes:0},depth=0){
 if(++budget.nodes>4096||depth>32){budget.exhausted=true;return null;}
 const type=types.get(datatype);if(!type)return null;
 if(value===undefined){
  if(type.kind==='record'){
   const first=[...type.fields].find(([,field])=>field.required);
   if(first)return firstIssue(undefined,first[1].datatype,types,[...path,first[0]],budget,depth+1);
  }
  return {path,datatype,reason:'missing'};
 }
 if(type.kind==='record'&&record(value)){
  // An unknown closed-record field has no reviewed interpretation. Ask for the
  // complete value; never silently delete it or turn it into an existing field.
  if(type.closed&&Object.keys(value).some(key=>!type.fields.has(key)))return {path,datatype,reason:'type'};
  for(const [key,field]of type.fields){
   if(!own(value,key)&&!field.required)continue;
   const issue=firstIssue(own(value,key)?value[key]:undefined,field.datatype,types,[...path,key],budget,depth+1);
   if(issue)return issue;
   if(budget.exhausted)return null;
  }
  return null;
 }
 if(type.kind==='list'&&Array.isArray(value)&&value.length>=type.minimum&&value.length<=type.maximum){
  for(let index=0;index<value.length;index++){
   const issue=firstIssue(value[index],type.item,types,[...path,index],budget,depth+1);
   if(issue)return issue;
   if(budget.exhausted)return null;
  }
  return null;
 }
 return matchesDatatype(value,datatype,types)?null:{path,datatype,reason:'type'};
}

function typeDescription(datatype,types){
 const type=types.get(datatype);
 if(type?.kind==='scalar'&&type.values.length)return datatype+' ('+type.values.map(String).join(', ')+')';
 return datatype;
}

/**
 * Only interpretation.slot metadata supplies argument semantics. Query/entity
 * references remain the query resolver's responsibility and are never filled here.
 */
export function findInputClarification(requestText,{catalog,metadata}={}){
 const checked=checkSemanticGoal(requestText);if(!checked.ok)return null;
 const wires=parseSop(requestText).wires;
 for(const wire of wires){
  if(wire.type!=='semantic-goal.task'||wire.agent!=='assistant'||!catalog.intents.has(wire.concept))continue;
  for(const slot of metadata.slots.filter(item=>item.concept===wire.concept)){
   const lexical=checked.wires.find(item=>item.id===wire.id.$ref)?.slots.find(item=>item.key===slot.role);
   // Lexical asked is handled by the semantic slot clarification, not as text.
   if(lexical?.kind==='atom'&&lexical.value==='asked')continue;
   let decoded;try{decoded=literal(wire,slot.role,wires);}catch{continue;}
   if(!decoded.handled)continue;
   const issue=firstIssue(decoded.value,slot.datatype,catalog.types);if(!issue)continue;
   const inputPath=pointer(issue.path),label=issue.path.length?String(issue.path.at(-1)):slot.label??slot.role;
   const location=slot.role+inputPath,type=typeDescription(issue.datatype,catalog.types);
   const circuit=emitSemantic([{id:ref('argument_question'),type:'semantic-goal.query',concept:'argument-value',name:location,theme:'asked',property:issue.datatype,topic:wire.concept}]);
   const cnl='Which '+type+' value should I use for '+location+' in '+(metadata.intents.get(wire.concept)??wire.concept)+'? '+
    (issue.reason==='type'?'The supplied value does not match its declared type. ':'')+
    'Reply with that value or a semantic-goal.answer circuit.';
   return {kind:'value',wire:wire.id.$ref,role:slot.role,datatype:issue.datatype,label,inputPath,reason:issue.reason,circuit,cnl};
  }
 }
 return null;
}

/** Patch exactly the prompted location; keep shared literal carriers reachable elsewhere. */
export function applyInputAnswer(requestText,question,value,{catalog,metadata}={}){
 const current=findInputClarification(requestText,{catalog,metadata});
 if(!current||['wire','role','datatype','inputPath'].some(key=>current[key]!==question[key]))throw Error('The typed input question is stale or does not match the request');
 if(!matchesDatatype(value,current.datatype,catalog.types))throw Error('The answer must have datatype '+current.datatype+'.');
 const wires=parseSop(requestText).wires,wire=wires.find(item=>item.id.$ref===question.wire),decoded=literal(wire,question.role,wires);
 const path=pathOf(question.inputPath);if(!path)throw Error('Invalid argument path');
 let replacement=path.length?structuredClone(decoded.value??{}):structuredClone(value);
 if(path.length){
  let target=replacement;
  for(const key of path.slice(0,-1)){
   if(!own(target,key))safeSet(target,key,{});
   target=target[key];
   if(!record(target)&&!Array.isArray(target))throw Error('The argument path is no longer a container');
  }
  safeSet(target,path.at(-1),structuredClone(value));
 }
 const slot=metadata.slots.find(item=>item.concept===wire.concept&&item.role===question.role);
 if(!validateInputRepair(decoded.value,replacement,slot.datatype,catalog.types))throw Error('Keep the other valid argument fields unchanged, or submit a new request.');
 const usedIds=new Set(wires.map(item=>item.id.$ref));let prefix='clarified_input';
 while([...usedIds].some(id=>id.startsWith(prefix+'_')))prefix+='x';
 const writer=createValueWriter(prefix);wire[question.role]=writer.lower(question.role,replacement);
 // Remove only old carrier nodes that have become unreachable; a task or a
 // preference referring to the same input still owns its original value.
 const all=[...wires,...writer.wires],byId=new Map(all.map(item=>[item.id.$ref,item])),reachable=new Set(),agenda=[wires[0].id.$ref];
 while(agenda.length){const id=agenda.pop();if(reachable.has(id))continue;reachable.add(id);const row=byId.get(id);if(!row)continue;
  for(const [key,item]of Object.entries(row))if(key!=='id')for(const entry of Array.isArray(item)?item:[item])if(isRef(entry))agenda.push(entry.$ref);
 }
 const emitted=emitSemantic(all.filter(item=>!decoded.used.has(item.id.$ref)||reachable.has(item.id.$ref)),{sourceText:requestText});
 if(!checkSemanticGoal(emitted).ok)throw Error('The answer did not produce a valid semantic-goal circuit');
 return emitted;
}

/**
 * Snapshot relation check: unchanged or contract-invalid values can be repaired;
 * already valid sibling fields cannot change as a side effect of clarification.
 * Other still-invalid fields may await a later question.
 */
export function validateInputRepair(before,after,datatype,types){
 let visited=0;
 function check(left,right,name,depth){
  if(++visited>4096||depth>32)return false;
  if(stableKey(left)===stableKey(right))return true;
  const type=types.get(name);if(!type)return false;
  // A whole missing argument can be supplied completely, including valid
  // optional fields. Partial record construction still admits required fields.
  if(left===undefined&&matchesDatatype(right,name,types))return true;
  if(left!==undefined&&matchesDatatype(left,name,types))return false;
  if(type.kind==='record'&&(left===undefined||record(left))&&record(right)){
   const previous=left??{};
   // A whole-value answer may explicitly remove an unknown closed-record field,
   // but only when the new complete value is valid. Known valid fields stay put.
   for(const key of Object.keys(previous)){
    const field=type.fields.get(key);
    if(!own(right,key)){
     if(!field&&type.closed&&matchesDatatype(right,name,types))continue;
     return false;
    }
    if(field?!check(previous[key],right[key],field.datatype,depth+1):stableKey(previous[key])!==stableKey(right[key]))return false;
   }
   for(const key of Object.keys(right).filter(key=>!own(previous,key))){
    const field=type.fields.get(key);
    if(!field?.required||!check(undefined,right[key],field.datatype,depth+1))return false;
   }
   return true;
  }
  if(type.kind==='list'&&Array.isArray(left)&&Array.isArray(right)&&left.length===right.length){
   return left.every((item,index)=>check(item,right[index],type.item,depth+1));
  }
  return matchesDatatype(right,name,types);
 }
 try{return check(unboxData(before),unboxData(after),datatype,0);}catch{return false;}
}
