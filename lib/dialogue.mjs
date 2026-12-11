/** Conversation orchestration around the symbolic executive. No language model. */
import {configureRequestProjection} from './request-projection.mjs';
import {runAgent} from './engine.mjs';
import {presentGoalEvidence} from './evidence-presentation.mjs';
import {compileFailurePresentation} from './failure-presentation.mjs';
import {loadCatalog,prepareCatalog,instantiatePreparedCatalog,validateFact,matchesDatatype} from './contracts.mjs';
import {parseSop,serializeCircuit,validateWires} from './sop.mjs';
import {checkSemanticGoal} from './semantic-goal.mjs';
import {emitSemantic,createValueWriter,decodeValueReference} from './values.mjs';
import {parseContextDetailed} from './observations.mjs';
import {parseNativeFacts,serializeNativeFacts} from './native-facts.mjs';
import {createBeliefState} from './state.mjs';
import {compileControls} from './controls.mjs';
import {compileRequest} from './goals.mjs';
import {loadInterpretation,proposeInterpretations,renderGoalCnl,projectSemanticInfo,probeInterpretation,validateInterpretationRelation} from './interpretation.mjs';
import {stableKey,isRef,unboxData} from './terms.mjs';
import {observedClarification,bindObservedChoice,observedChoiceQuestion,refinementInvoker} from './observed-clarification.mjs';
import {findInputClarification,applyInputAnswer} from './input-clarification.mjs';

const constraintFields={hostReadOnly:'boolean?',hostMaxSteps:'number?',hostMaxCost:'number?',hostTimeBudgetMs:'number?'};
const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([key,type])=>[key,{type:type.replace(/\?$/,''),required:!type.endsWith('?')}]))});
export const dialogueSchemas={
 'dialogue.session':shape({format:'number',name:'string',revision:'number',sequence:'number',catalog:'string',interpretation:'string'}),
 'dialogue.context':shape({facts:'string',preferences:'string'}),
 'dialogue.turn':shape({order:'number',original:'string',effective:'string',status:'string',detail:'string',execution:'string',report:'string',progress:'string',projection:'string?',steps:'number',spentCost:'number'}),
 'dialogue.execution':shape({turn:'ref',execution:'string',steps:'number',spentCost:'number'}),
 'dialogue.observation':shape({turn:'ref',order:'number',operation:'string',tool:'string',accepted:'boolean',circuit:'string'}),
 'dialogue.exchange':shape({turn:'ref',order:'number',kind:'string',question:'string',revision:'number',text:'string',circuit:'string'}),
 'dialogue.remember':shape({order:'number',revision:'number',semantic:'string',domain:'string'}),
 'dialogue.pending':shape({question:'string',revision:'number',turn:'number',attempt:'number',original:'string',effective:'string',context:'string',domain:'string',kind:'string',cnl:'string',circuit:'string',wire:'string?',role:'string?',datatype:'string?',inputPath:'string?',...constraintFields}),
 'dialogue.refinement':shape({order:'number',binding:'string',selection:'string'}),
 'dialogue.choice':shape({order:'number',circuit:'string',cnl:'string',equivalent:'boolean',probe:'string'}),
 'dialogue.suspended':shape({turn:'number',attempt:'number',original:'string',effective:'string',context:'string',domain:'string',execution:'string',status:'string',...constraintFields}),
 'dialogue.response':shape({status:'string',revision:'number',turn:'number',original:'string',effective:'string',cnl:'string',question:'string?'}),
};
function validateExecutionConstraints(constraints){
 if(constraints===undefined)return;
 if(!constraints||typeof constraints!=='object'||Array.isArray(constraints)||Object.entries(constraints).some(([key,value])=>
  key==='readOnly'?value!==true:!['maxSteps','maxCost','timeBudgetMs'].includes(key)||
   !Number.isFinite(value)||value<(key==='timeBudgetMs'?1:0)||key==='maxSteps'&&!Number.isSafeInteger(value)))
  throw TypeError('Invalid per-execution constraint');
}
const constraintKeys={hostReadOnly:'readOnly',hostMaxSteps:'maxSteps',hostMaxCost:'maxCost',hostTimeBudgetMs:'timeBudgetMs'};
function constraintSnapshot(constraints){
 return Object.fromEntries(Object.entries(constraintKeys).filter(([,key])=>constraints?.[key]!==undefined)
  .map(([wire,key])=>[wire,constraints[key]]));
}
function restoreConstraints(wire){
 const constraints=Object.fromEntries(Object.entries(constraintKeys).filter(([key])=>wire[key]!==undefined)
  .map(([key,field])=>[field,wire[key]]));
 if(!Object.keys(constraints).length)return undefined;
 validateExecutionConstraints(constraints);
 return constraints;
}
const ref=id=>({$ref:id});
const many=x=>x===undefined?[]:Array.isArray(x)?x:[x];
const allowedRepair=new Set(['invalid_input','no_capability','needs_input','blocked']);
const uncertain=new Set(['needs_observation','paused','persistence_error','persistence_conflict','state_export_error','needs_checkpoint']);
const clone=x=>structuredClone(x);
const textBytes=text=>new TextEncoder().encode(text).length;
const factText=(records,catalog)=>serializeNativeFacts(records.map(r=>r.fact),{catalog,metadata:records.map(r=>({observedAt:r.observedAt,source:r.source}))});

function renameSemantic(text,prefix){
 const checked=checkSemanticGoal(text,{mode:'context'});if(!checked.ok)throw Error('Cannot rename invalid semantic context');
 const map=new Map(checked.wires.map(w=>[w.id,prefix+w.id]));
 return checked.wires.map(w=>'@'+map.get(w.id)+' '+w.type+w.slots.map(s=>' '+s.key+'='+(s.kind==='ref'?'$'+(map.get(s.value.$ref)??s.value.$ref):s.raw)).join('')).join('\n')+(checked.wires.length?'\n':'');
}
function parseRemember(text,catalog,state){
 const checked=checkSemanticGoal(text,{mode:'context'});if(!checked.ok)throw Error('Invalid dialogue context: '+checked.findings.map(f=>f.code).join('; '));
 const wires=parseSop(text).wires,byId=new Map(wires.map(w=>[w.id.$ref,w])),corrections=wires.filter(w=>w.type==='semantic-goal.correction');
 for(const w of corrections){
  if(w.concept!=='replace'||!isRef(w.theme)||Object.keys(w).some(k=>!['id','type','concept','theme'].includes(k))||byId.get(w.theme.$ref)?.type!=='semantic-goal.info')throw Error('A correction is concept="replace" theme=$replacementInfo');
 }
 const lowered=emitSemantic(wires.filter(w=>w.type!=='semantic-goal.correction'),{sourceText:text});
 const parsed=parseContextDetailed(lowered);parsed.entries=parsed.entries.map(e=>({...e,fact:projectSemanticInfo(e.fact,catalog)}));parsed.facts=parsed.entries.map(e=>e.fact);
 for(const row of parsed.entries){validateFact(row.fact,catalog);if(catalog.facts.get(row.fact.concept).mode!=='state')throw Error('Conversation assertions must be state facts, not completion receipts or inferred facts');}
 for(const correction of corrections){const entry=parsed.entries.find(e=>e.id===correction.theme.$ref);if(!entry||!state.getByIdentity(entry.fact))throw Error('A replacement correction must name an existing canonical state identity');}
 const prefs=[];
 for(const wire of wires.filter(w=>w.type==='semantic-goal.preference')){
  if(isRef(wire.topic))throw Error('A persistent preference must use a literal scope; query references are local to one request');
  const selected=new Set([wire.id.$ref]);
  function include(value){for(const v of many(value))if(isRef(v)&&!selected.has(v.$ref)){const row=byId.get(v.$ref);if(!row)throw Error('Missing preference literal');selected.add(v.$ref);Object.entries(row).filter(([k])=>k!=='id').forEach(([,x])=>include(x));}}
  include(wire.theme);
  prefs.push({key:wire.concept+'.'+wire.property+'|'+String(wire.topic??'*'),text:emitSemantic(wires.filter(w=>selected.has(w.id.$ref)),{sourceText:text})});
 }
 return {entries:parsed.entries,prefs};
}
function givenContext(requestText){
 const checked=checkSemanticGoal(requestText);if(!checked.ok&&checked.findings.some(f=>f.code!=='key-order'))return '';
 const wires=parseSop(requestText).wires,byId=new Map(wires.map(w=>[w.id.$ref,w])),selected=new Set();
 function include(value){for(const v of many(value))if(isRef(v)&&!selected.has(v.$ref)){const w=byId.get(v.$ref);if(!w||!['semantic-goal.info','semantic-goal.attachment'].includes(w.type))return;selected.add(v.$ref);Object.entries(w).filter(([k])=>k!=='id').forEach(([,x])=>include(x));}}
 for(const value of many(wires[0]?.given))if(byId.get(value?.$ref)?.type==='semantic-goal.info')include(value);
 return emitSemantic(wires.filter(w=>selected.has(w.id.$ref)),{sourceText:requestText});
}
function literalAnswer(answerText,{datatype,types}={}){
 if(typeof answerText!=='string')throw Error('The answer must be CNL or a semantic-goal.answer circuit');
 if(answerText.trim().startsWith('@')){
  const checked=checkSemanticGoal(answerText);if(!checked.ok)throw Error('Invalid semantic-goal answer: include one answer and its connected literal carriers only');
  const wires=parseSop(answerText).wires,root=wires[0],byId=new Map(wires.map(w=>[w.id.$ref,w]));
  if(root?.type!=='semantic-goal.answer'||root.concept!=='answer'||!Object.hasOwn(root,'theme')||Object.keys(root).some(k=>!['id','type','concept','theme'].includes(k)))throw Error('An answer uses concept="answer" theme=value');
  const used=new Set(),decoded=isRef(root.theme)?decodeValueReference(root.theme,byId,{used}):null;
  if(isRef(root.theme)&&!decoded?.handled)throw Error('Answer references must be literal carriers');
  if(wires.slice(1).some(w=>!used.has(w.id.$ref)))throw Error('The answer contains unconsumed semantic wires');
  return {value:decoded?.handled?unboxData(decoded.value):root.theme,label:null};
 }
 const text=answerText.trim(),match=/^Set ([A-Za-z][A-Za-z ._-]*) to (.+?)[.]?$/iu.exec(text);
 const raw=match?match[2]:text,label=match?.[1]??null;
 let value;
 if(/^"(?:[^"\\]|\\.)*"$/u.test(raw))value=JSON.parse(raw);
 else if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(raw))value=Number(raw);
 else if(/^(?:true|false)$/iu.test(raw))value=raw.toLowerCase()==='true';
 else if(datatype&&matchesDatatype(false,datatype,types)&&/^(?:yes|no)$/iu.test(raw))value=raw.toLowerCase()==='yes';
 else if(datatype&&(matchesDatatype('',datatype,types)||matchesDatatype(raw,datatype,types))&&raw&&!/[\n\r]/u.test(raw))value=raw;
 else throw Error('Reply with a typed value, or use: Set <role> to <quoted text or number>.');
 if(typeof value==='number'&&!Number.isFinite(value))throw Error('Answer number must be finite');
 return {label,value};
}

/**
 * A session owns one serialized conversation. The executive owns each operation's
 * durable journal; resume uses its exact original execution fingerprint.
 */
export function createDialogue({catalogText,interpretationText='',invoke,sessionId,contextText='',domainContextText='',clock=()=>Date.now(),limits={},runOptions={},diagnose,presentEvidence=false,failurePresentationText='',failurePresentation=[],requestProjection}={}){
 sessionId??='conversation_'+globalThis.crypto.randomUUID().replaceAll('-','_');
 const preparedCatalog=prepareCatalog(catalogText),catalog=instantiatePreparedCatalog(preparedCatalog,catalogText),metadata=loadInterpretation(interpretationText,catalog);
 const project=configureRequestProjection(requestProjection,{catalog,sessionId,hostLimits:runOptions.limits});
 if(typeof invoke!=='function'||!/^[A-Za-z_][A-Za-z0-9_.-]*$/u.test(sessionId))throw Error('A dialogue needs an invoker and stable session identifier');
 const bounds={maxTurns:1000,maxMemoryFacts:10000,maxSnapshotBytes:16*1024*1024,maxCandidates:8,maxEdits:2,maxProbes:16,...limits};
 for(const [key,value] of Object.entries(bounds))if(!['maxTurns','maxMemoryFacts','maxSnapshotBytes','maxCandidates','maxEdits','maxProbes'].includes(key)||!Number.isSafeInteger(value)||value<1)throw Error('Invalid dialogue budget '+key);
 let state=createBeliefState(catalog,[],{clock}),preferences=new Map(),revision=0,sequence=0,busy=false,pending=null,suspended=null;
 const turns=[],remembers=[],usage=new Map();
 const preferenceText=()=>[...preferences.values()].map((text,index)=>renameSemantic(text,'pref_'+index+'_')).join('');
 const memoryText=()=>factText(state.active().filter(r=>r.mode==='state'),catalog);
 function rememberMany(items){
  if(busy)throw Error('A running dialogue turn owns its context');
  const next=createBeliefState(catalog,[],{clock,snapshot:state.exportSnapshot()}),prefs=new Map(preferences),accepted=[];
  for(const {contextText='',domainContextText=''} of items){
   const parsed=parseRemember(contextText,catalog,next),native=parseNativeFacts(domainContextText,{catalog});
   for(const entry of native.entries)if(catalog.facts.get(entry.fact.concept).mode!=='state')throw Error('Conversation assertions must be state facts');
   const entries=[...parsed.entries,...native.entries];
   next.integrate(entries.map(e=>e.fact),{metadataByFact:new Map(entries.map(e=>[stableKey(e.fact),{observedAt:e.observedAt,source:e.source}]))});
   if(next.activeCount()>bounds.maxMemoryFacts)throw Error('Dialogue memory fact budget exhausted; supply an external knowledge store');
   parsed.prefs.forEach(p=>prefs.set(p.key,p.text));
   if(contextText||domainContextText)accepted.push({semantic:contextText,domain:domainContextText});
  }
  const candidatePrefs=[...prefs.values()].map((text,index)=>renameSemantic(text,'pref_'+index+'_')).join('');
  compileControls('@check semantic-goal.task concept="check" agent=assistant\n',candidatePrefs);
  if(accepted.length){state=next;preferences=prefs;for(const item of accepted)remembers.push({revision:++revision,...item});}
  return {revision,facts:state.activeCount(),preferences:preferences.size};
 }
 function remember(item={}){return rememberMany([item]);}
 function readControls(text){
  const checked=checkSemanticGoal(text);
  try{if(!checked.ok&&checked.findings.length&&checked.findings.every(f=>f.code==='key-order'))text=emitSemantic(parseSop(text).wires,{sourceText:text});return compileControls(text,preferenceText());}
  catch{
   // Invalid translated roles cannot erase an already declared strict policy.
   // A local strict preference is conservative even when another part is malformed.
   const base=compileControls('@check semantic-goal.task concept="check" agent=assistant\n',preferenceText());
   const strict=checked.wires.some(w=>w.type==='semantic-goal.preference'&&w.attrs.concept==='interpretation'&&w.attrs.property==='mode'&&w.attrs.theme==='strict');
   return strict?{...base,get:(key,...args)=>key==='interpretation.mode'?'strict':base.get(key,...args)}:base;
  }
 }

 function combinedFacts(extra=''){
  if(!extra)return memoryText();
  const extraEntries=parseNativeFacts(extra,{catalog}).entries.filter(e=>{const tool=catalog.tools.find(t=>t.name===e.source);return !tool||catalog.facts.get(e.fact.concept).mode==='receipt'&&tool.kind==='write'||metadata.memory.get(e.fact.concept)==='session';}),combined=createBeliefState(catalog,[],{clock});
  const entries=[...extraEntries,...state.active().filter(r=>r.mode==='state')];
  // Integrate sequentially: the latest observed state may replace an earlier assertion.
  for(const e of entries)combined.integrate([e.fact],{source:e.source,observedAt:e.observedAt});
  return factText(combined.active(),catalog);
 }
 function temporaryFacts(result){
  const records=result.history?.filter(r=>r.active&&r.mode!=='derived')??[];
  return records.length?factText(records,catalog):'';
 }
 function retainObserved(result){
  const history=result.history??[],activeKeys=new Set(history.filter(r=>r.active).map(r=>stableKey(r.fact)));
  const removed=history.filter(r=>!r.active&&r.mode==='state'&&!activeKeys.has(stableKey(r.fact))&&state.findExact(r.fact));
  const records=history.filter(r=>r.active&&r.mode==='state'&&metadata.memory.get(r.fact.concept)==='session'&&catalog.tools.some(t=>t.name===r.source));
  if(!records.length&&!removed.length)return null;
  const next=createBeliefState(catalog,[],{clock,snapshot:state.exportSnapshot()});
  if(removed.length)next.integrate([],{invalidate:removed.map(r=>r.fact)});
  const invalidated=createBeliefState(catalog,[],{clock,snapshot:next.exportSnapshot()});
  for(const record of records)next.integrate([record.fact],{source:record.source,observedAt:record.observedAt});
  if(next.activeCount()>bounds.maxMemoryFacts){state=invalidated;revision++;return 'Observed results are archived, but session memory is full. Known-obsolete facts were removed; new state must be retrieved before reuse.';}
  state=next;revision++;return null;
 }
 function observationsFor(result){
  const accepted=new Set(parseSop(result.traceText??'').wires.filter(w=>w.type==='agent.event'&&w.kind==='observed').map(w=>w.operation));
  return (result.observations??[]).map(o=>({...o,accepted:accepted.has(o.operation)}));
 }
 function response(fields){
  const cnlText=fields.cnlText??'',row={id:ref('response'),type:'dialogue.response',status:fields.status,revision,turn:fields.turn??turns.length,original:fields.originalRequestText??'',effective:fields.effectiveRequestText??'',cnl:cnlText,...(fields.question?{question:fields.question.id}:{})};
  return {...fields,revision,responseText:serializeCircuit([row])};
 }
 const projectFailure=presentEvidence&&(failurePresentationText||failurePresentation.length)
  ? compileFailurePresentation(catalog,failurePresentationText,failurePresentation):null;
 function presentedFailure(result,diagnosis,mode){
  const notice=projectFailure?.(result);
  if(!notice)return {...diagnosis,cnlText:diagnosis.cnlText};
  return {...diagnosis,presentedFailure:true,
   cnlText:notice.message+(mode!=='strict'&&notice.question?' '+notice.question:'')};
 }
 function fallbackExplanation(result){
  const complete=result.assessments?.at(-1)?.trace?.filter(r=>['completed','supported'].includes(r.state)&&r.kind==='task').map(r=>r.concept)??[];
  return 'Execution status: '+result.status+'. '+(result.steps?'Tool calls: '+result.steps+'. ':'')+(complete.length?'Supported tasks: '+[...new Set(complete)].join(', ')+'. ':'')+(result.detail??'');
 }
 async function diagnoseResult(options,result){
  if(typeof diagnose==='function')return await diagnose({...options,result});
  if(result.diagnosis)return {diagnosis:result.diagnosis,cnlText:result.cnlText??result.diagnosis.cnlText,diagnosticText:result.diagnosticText??result.diagnosis.diagnosticText};
  return {cnlText:fallbackExplanation(result),diagnosticText:result.progressText??''};
 }
 function questionCnl(candidates){return candidates.length===1?'Did you mean the following request? '+candidates[0].cnl+' Reply: Yes, No, or Choose 1.':'Which request do you mean? '+candidates.map((c,index)=>(index+1)+'. '+c.cnl).join(' ')+' Reply: Choose <number>, or Cancel.';}
 function choiceCircuit(candidates){return emitSemantic([{id:ref('clarification'),type:'semantic-goal.query',concept:'choose',quantity:'asked',minimum:1,maximum:candidates.length}]);}
 function unresolvedTaskArgument(requestText){
  const checked=checkSemanticGoal(requestText);if(!checked.ok)return null;
  for(const w of checked.wires.filter(w=>w.type==='semantic-goal.task'))for(const slot of metadata.slots.filter(s=>s.concept===w.attrs.concept)){
   const values=w.slots.filter(v=>v.key===slot.role);
   if(values.length===1&&values[0].kind==='atom'&&values[0].value==='asked')return {wire:w.id,role:slot.role,concept:w.attrs.concept,kind:'missing_role'};
  }
  return null;
 }
 function canClarifyArguments(requestText,activeCatalog=catalog){
  try{compileRequest(requestText,activeCatalog);return true;}catch(error){return error.status==='needs_input'&&error.goalIssue?.kind==='missing_role';}
 }
 function missingQuestion(requestText,result,activeCatalog=catalog){
  if(!checkSemanticGoal(requestText).ok||!canClarifyArguments(requestText,activeCatalog))return null;
  const nested=findInputClarification(requestText,{catalog:activeCatalog,metadata});if(nested)return nested;
  let wires;try{wires=parseSop(requestText).wires;}catch{return null;}
  const issue=unresolvedTaskArgument(requestText)??result.failure??result.goalIssue;
  let selected;
  if(issue?.wire&&issue?.role)selected={wire:wires.find(w=>w.id.$ref===issue.wire),role:issue.role};
  if(!selected?.wire){
   for(const wire of wires.filter(w=>w.type==='semantic-goal.task')){
    const slot=metadata.slots.find(s=>s.concept===wire.concept&&!Object.hasOwn(wire,s.role));
    if(slot){selected={wire,role:slot.role};break;}
   }
  }
  if(!selected?.wire||Object.hasOwn(selected.wire,selected.role)&&!(issue?.kind==='missing_role'&&selected.wire[selected.role]==='asked'))return null;
  const slot=metadata.slots.find(s=>s.concept===selected.wire.concept&&s.role===selected.role);if(!slot)return null;
  const questionWire=clone(selected.wire);questionWire.type='semantic-goal.query';questionWire[selected.role]='asked';
  const byId=new Map(wires.map(w=>[w.id.$ref,w])),selectedIds=new Set([questionWire.id.$ref]),queue=[questionWire];
  for(let at=0;at<queue.length;at++)for(const [key,value] of Object.entries(queue[at]))if(key!=='id')for(const item of many(value))if(isRef(item)&&!selectedIds.has(item.$ref)){
   selectedIds.add(item.$ref);queue.push(clone(byId.get(item.$ref)));
  }
  let circuit='';try{circuit=emitSemantic(queue,{sourceText:requestText});if(!checkSemanticGoal(circuit).ok)circuit='';}catch{}
  if(!circuit)return null;
  return {kind:'value',wire:selected.wire.id.$ref,role:selected.role,datatype:slot.datatype,label:slot.label,circuit,cnl:'Which '+slot.label+' should I use for '+(metadata.intents.get(selected.wire.concept)??selected.wire.concept)+'? Reply with a '+slot.datatype+' value, or use: Set '+selected.role+' to "<value>".'};
 }

 async function offer({original,effective,turn,attempt,context,domain,result,stale=false,refinements=[],executionConstraints,signal,projection}){
  const activeCatalog=projection?.catalog??catalog;
  const diagnosis=await diagnoseResult({catalogText:projection?.catalogText??catalogText,requestText:effective,contextText:context,domainContextText:domain},result),controls=readControls(effective),mode=controls?.get('interpretation.mode')??'ask';
  const clarification=!stale&&(projection||original===effective||refinements.length)&&['blocked','tool_stopped'].includes(result.status)
   ?observedClarification(effective,observationsFor(result),activeCatalog,bounds.maxCandidates):null;
  if(clarification){
   const id=sessionId+'_question_'+(++sequence),question={...observedChoiceQuestion(clarification),id,revision,
    choices:clarification.options.map(({id,label},index)=>({number:index+1,id,label}))};
   pending={question,revision,original,effective,turn,attempt,context,domain,candidates:[],clarification,refinements,executionConstraints};
   Object.assign(turns[turn-1],{status:'needs_input',detail:question.cnl});
   turns[turn-1].exchanges.push({kind:'question',question:id,revision,text:question.cnl,circuit:question.circuit});
   return response({status:'needs_input',turn,originalRequestText:original,effectiveRequestText:effective,result,question,cnlText:question.cnl});
  }
  if(projection&&mode!=='strict'&&!stale){
   const question=missingQuestion(effective,result,activeCatalog);
   if(question){
    const id=sessionId+'_question_'+(++sequence);
    const questionRecord={...question,id,revision,choices:[]};
    pending={question:questionRecord,revision,original,effective,turn,attempt,context,domain,candidates:[],refinements,executionConstraints};
    Object.assign(turns[turn-1],{status:'needs_input',detail:question.cnl});
    turns[turn-1].exchanges.push({kind:'question',question:id,revision,text:question.cnl,circuit:question.circuit});
    return response({status:'needs_input',turn,originalRequestText:original,effectiveRequestText:effective,result,question:questionRecord,cnlText:question.cnl});
   }
  }
  if(projection||refinements.length)return response({status:result.status,turn,originalRequestText:original,effectiveRequestText:effective,result,
   ...presentedFailure(result,diagnosis,mode)});
  if(!allowedRepair.has(result.status)||mode==='strict')return response({status:result.status,turn,originalRequestText:original,effectiveRequestText:effective,result,...presentedFailure(result,diagnosis,mode)});
  const proposals=proposeInterpretations({catalogText,preparedCatalog,interpretationText,requestText:effective,contextText:context,domainContextText:domain,clock,availability:invoke.availability,limits:{maxCandidates:Math.min(controls?.get('interpretation.max-candidates')??8,bounds.maxCandidates),maxEdits:Math.min(controls?.get('interpretation.max-edits')??2,bounds.maxEdits),maxProbes:Math.min(controls?.get('interpretation.max-probes')??16,bounds.maxProbes)}});
  const candidates=proposals.candidates.filter(c=>c.probe.status!=='needs_input'||c.edits.some(e=>e.kind!=='context-slot')).map(c=>({circuit:c.text,cnl:c.cnl,equivalent:c.equivalent,probe:c.probe.status,edits:c.edits}));
  if(stale&&!candidates.length){const probe=probeInterpretation({catalogText,preparedCatalog,requestText:effective,contextText:context,domainContextText:domain,clock,availability:invoke.availability});if(['planned','supported'].includes(probe.status))candidates.push({circuit:effective,cnl:renderGoalCnl(effective,{catalog,metadata}),equivalent:true,probe:probe.status,edits:[]});}
  const auto=candidates.filter(c=>c.equivalent&&['planned','supported','needs_input'].includes(c.probe));
  if(!stale&&proposals.complete&&mode==='auto-equivalent'&&auto.length===1&&candidates.filter(c=>c.equivalent).length===1&&attempt<bounds.maxEdits+1){
   turns[turn-1].exchanges.push({kind:'reinterpretation',question:'',revision,text:auto[0].cnl,circuit:auto[0].circuit});
   return await execute({original,effective:auto[0].circuit,turn,attempt:attempt+1,context,domain,repair:proposals.text,executionConstraints,signal});
  }
  const missing=!candidates.length?missingQuestion(effective,result):null;
  if(!candidates.length&&!missing)return response({status:result.status,turn,originalRequestText:original,effectiveRequestText:effective,result,
   ...presentedFailure(result,diagnosis,mode),interpretationText:proposals.text});
  const id=sessionId+'_question_'+(++sequence),question={id,revision,kind:missing?.kind??'choice',cnl:missing?.cnl??questionCnl(candidates),circuit:missing?.circuit??choiceCircuit(candidates),choices:candidates.map((c,index)=>({number:index+1,...c})),...(missing?{wire:missing.wire,role:missing.role,datatype:missing.datatype,label:missing.label,...(missing.inputPath!==undefined?{inputPath:missing.inputPath}:{})}:{})};
  pending={question,revision,original,effective,turn,attempt,context,domain,candidates,executionConstraints};
  Object.assign(turns[turn-1],{status:'needs_input',detail:question.cnl});
  turns[turn-1].exchanges.push({kind:'question',question:id,revision,text:question.cnl,circuit:question.circuit});
  return response({status:'needs_input',turn,originalRequestText:original,effectiveRequestText:effective,result,...diagnosis,question,interpretationText:proposals.text,cnlText:(stale?'The context changed; please review the current question. ':'')+(result.status==='needs_input'&&!result.steps&&question.kind==='value'?'':diagnosis.cnlText+' ')+question.cnl});
 }
 function regenerate(row,active){
  if(!row.projection)return null;
  if(!project)throw Error('The projected turn has no configured strategy');
  const projection=project(row.original,row.order,JSON.parse(row.projection),active);
  if(!projection?.record)throw Error('The projected turn cannot be regenerated');
  return projection;
 }
 async function execute({original,effective,turn,attempt,context,domain,repair='',resuming=false,executionId,signal,refinements=[],executionConstraints}){
  const saved=turns[turn-1].projection;
  let projection,activeInvoke=invoke;
  try{
   if(saved)projection=regenerate(turns[turn-1],{context,executionConstraints});
   else if(project&&attempt===1&&!resuming)projection=project(original,turn,undefined,{context,executionConstraints});
   if(projection?.record&&invoke.catalogSource!==undefined){
    if(typeof invoke.withCatalogExtension!=='function'||invoke.catalogSource!==catalogText)
     throw Error('Registered invoker cannot bind the validated request scope');
    activeInvoke=invoke.withCatalogExtension(projection.catalogExtension);
    if(activeInvoke.catalogSource!==projection.catalogText)throw Error('Scoped binding has a different catalog');
   }
  }catch(error){
   const detail='The request-scoped projection could not be validated. '+error.message;
   Object.assign(turns[turn-1],{status:'invalid_input',detail});
   return response({status:'invalid_input',turn,originalRequestText:original,effectiveRequestText:effective,cnlText:detail});
  }
  if(projection&&!projection.record){
   const detail='The original request still has unresolved semantic roles.';
   Object.assign(turns[turn-1],{status:'needs_input',detail});
   return response({status:'needs_input',turn,originalRequestText:original,effectiveRequestText:original,
    cnlText:detail,projection:{pending:projection.pending,consumed:projection.consumed??[]}});
  }
  if(projection&&!saved){
   turns[turn-1].projection=JSON.stringify(projection.record);
   effective=projection.effective;
  }
  const activeCatalog=projection?.catalog??catalog;
  const visibleProjection=projection&&{...projection.record,consumed:projection.consumed,pending:projection.pending};
  // History consumers exclude the active turn, including when a clarification
  // resumes a turn that was previously waiting for input.
  Object.assign(turns[turn-1],{status:'running',effective});
  const execution=executionId??sessionId+'_turn_'+turn+'_attempt_'+attempt;
  const controls=readControls(effective),otherUsage=[...usage].filter(([key,item])=>key!==execution&&item.turn===turn).map(([,item])=>item);
  const priorSteps=otherUsage.reduce((sum,item)=>sum+item.steps,0),priorCost=otherUsage.reduce((sum,item)=>sum+item.spentCost,0),stepLimit=Math.min(controls?.get('execution.max-steps')??40,runOptions.limits?.maxSteps??Infinity,executionConstraints?.maxSteps??Infinity);
  const costLimits=[controls?.get('execution.max-cost'),runOptions.limits?.maxCost,executionConstraints?.maxCost].filter(x=>x!==null&&x!==undefined),costLimit=costLimits.length?Math.min(...costLimits):null;
  const executionLimits={...runOptions.limits,maxSteps:Math.max(0,stepLimit-priorSteps),...(costLimit!==null?{maxCost:Math.max(0,costLimit-priorCost)}:{})};
  if(executionConstraints?.timeBudgetMs!==undefined)
   executionLimits.timeBudgetMs=Math.min(executionConstraints.timeBudgetMs,executionLimits.timeBudgetMs??Infinity);
  let executiveSnapshot=null,executiveInitialized=false;
  const clarify=canClarifyArguments(effective,activeCatalog),inputQuestion=clarify?findInputClarification(effective,{catalog:activeCatalog,metadata}):null,unknown=clarify?unresolvedTaskArgument(effective):null;
  const preliminary=inputQuestion||unknown;
  const executionSignal=signal&&runOptions.signal?AbortSignal.any([signal,runOptions.signal]):signal??runOptions.signal;
  const result=preliminary?{status:'needs_input',detail:inputQuestion?'Task @'+inputQuestion.wire+' requires a '+inputQuestion.datatype+' value for '+inputQuestion.role+(inputQuestion.inputPath??'')+'.':'Task @'+unknown.wire+' requires a value for '+unknown.role+'.',failure:unknown??{kind:'missing_role',wire:inputQuestion.wire,role:inputQuestion.role},steps:0,spentCost:0,observations:[],assessments:[],history:[],facts:[]}:await runAgent({...runOptions,readOnly:Boolean(projection)||runOptions.readOnly===true||executionConstraints?.readOnly===true,signal:executionSignal,catalogText:projection?.catalogText??catalogText,preparedCatalog:projection?.preparedCatalog??preparedCatalog,requestText:effective,contextText:context,domainContextText:domain,invoke:refinementInvoker(activeInvoke,activeCatalog,refinements.map(row=>row.binding)),clock,executionId:execution,resume:resuming?'require':runOptions.resume,limits:executionLimits,onState:async(snapshot,metadata)=>{executiveSnapshot=clone(snapshot);executiveInitialized=metadata.initialized;if(runOptions.onState)await runOptions.onState(snapshot,metadata);}});
  const executiveState={...result,history:executiveSnapshot?.records??result.history};
  const prior=usage.get(execution),accountedSteps=Math.max(result.steps,prior?.steps??0),accountedCost=Math.max(result.spentCost,prior?.spentCost??0);
  usage.set(execution,{turn,steps:accountedSteps,spentCost:accountedCost});
  const warning=retainObserved(executiveState),row=turns[turn-1];
  Object.assign(row,{effective,status:result.status,detail:result.detail,execution,report:result.reportText??'',progress:result.progressText??'',steps:priorSteps+accountedSteps,spentCost:priorCost+accountedCost});
  row.observations.push(...observationsFor(result).filter(o=>!row.observations.some(old=>old.operation===o.operation&&old.text===o.text)));
  // Empty confirmed state is meaningful: an observation may invalidate the
  // final premise. Only a failure before initialization can reuse the input.
  const currentDomain=executiveInitialized?temporaryFacts(executiveState):domain;
  const lastTool=result.calls?.at(-1)?.tool,possibleWrite=result.status==='invalid_observation'&&catalog.tools.find(t=>t.name===lastTool)?.kind==='write';
  if(uncertain.has(result.status)||possibleWrite){suspended={turn,attempt,original,effective,context,domain,execution,status:result.status,refinements,executionConstraints};pending=null;}
  else suspended=null;
  if(result.status==='solved'){
   const evidence=presentEvidence?presentGoalEvidence({catalog:activeCatalog,requestText:effective,result}):'';
   pending=null;return response({status:'solved',turn,originalRequestText:original,effectiveRequestText:effective,result,...(visibleProjection&&{projection:visibleProjection}),interpretationText:repair,warning,...(evidence&&{presentedEvidence:true}),cnlText:evidence||'Completed: '+renderGoalCnl(effective,{catalog,metadata})});
  }
  const offered=await offer({original,effective,turn,attempt,context,domain:currentDomain,result,refinements,executionConstraints,signal,projection});
  if(visibleProjection)offered.projection=visibleProjection;
  if(repair)offered.automaticInterpretationText=repair;
  if(warning)offered.warning=warning;
  return offered;
 }
 function recordTurn(requestText,status='running',detail=''){
  const turn=turns.length+1;turns.push({order:turn,original:requestText,effective:requestText,status,detail,execution:'',report:'',progress:'',steps:0,spentCost:0,observations:[],exchanges:[]});revision++;return turn;
 }
 async function submit({requestText,contextText='',domainContextText='',signal,executionConstraints}={}){
  if(busy)throw Error('Only one dialogue turn may execute at a time');
  if(typeof requestText!=='string')throw Error('The request must be a semantic-goal text string');
  validateExecutionConstraints(executionConstraints);
  if(executionConstraints)executionConstraints={...executionConstraints};
  if(suspended)return response({status:'needs_reconciliation',originalRequestText:suspended.original,effectiveRequestText:suspended.effective,cnlText:'Execution '+suspended.execution+' is suspended. Resume its original operation before accepting another task.'});
  if(turns.length>=bounds.maxTurns)throw Error('Conversation turn budget exhausted; export the session and provide a larger explicit budget');
  const checked=checkSemanticGoal(requestText),root=checked.wires[0],contextKind=checked.ok&&['semantic-goal.info','semantic-goal.preference','semantic-goal.correction'].includes(root?.type),expressive=checked.ok&&root?.type==='semantic-goal.expressive';
  const givens=!contextKind&&!expressive?givenContext(requestText):'';
  try{
   rememberMany([{contextText,domainContextText},...(contextKind?[{contextText:requestText}]:givens?[{contextText:givens}]:[])]);
  }catch(error){
   const detail='The supplied context is not usable: '+error.message+'. No new context was retained. Please correct its declared concept or value.';
   const turn=recordTurn(requestText,'needs_input',detail);
   return response({status:'needs_input',turn,originalRequestText:requestText,effectiveRequestText:requestText,cnlText:detail});
  }
  if(contextKind||expressive){
   const status=contextKind?'remembered':'acknowledged',cnlText=contextKind?'Recorded the supplied information or preference. No tool was called.':'Acknowledged.';
   const turn=recordTurn(requestText,status,cnlText);
   if(pending&&(contextKind||contextText||domainContextText)){
    const saved=pending;pending=null;busy=true;
    try{
     const refreshed=await offer({...saved,projection:regenerate(turns[saved.turn-1]),context:preferenceText(),domain:combinedFacts(saved.domain),result:{status:'needs_input',detail:'The conversation context changed.',steps:0,observations:[],assessments:[]},stale:true});
     return response({status,turn,originalRequestText:requestText,effectiveRequestText:requestText,...(refreshed.question?{question:refreshed.question}:{}),cnlText:cnlText+' '+(refreshed.question?.cnl??refreshed.cnlText)});
    }finally{busy=false;}
   }
   if(pending){pending.revision=revision;pending.question.revision=revision;}
   return response({status,turn,originalRequestText:requestText,effectiveRequestText:requestText,cnlText});
  }
  pending=null;
  const turn=recordTurn(requestText);busy=true;
  try{return await execute({original:requestText,effective:requestText,turn,attempt:1,context:preferenceText(),domain:memoryText(),signal,executionConstraints});}finally{busy=false;}
 }
 function pendingResponse(saved,fields){return response({turn:saved.turn,originalRequestText:saved.original,effectiveRequestText:saved.effective,...fields});}
 function cancel({questionId=pending?.question.id,reason='The proposed interpretation was declined.'}={}){
  if(busy)throw Error('Only one dialogue turn may execute at a time');
  if(!pending||pending.question.id!==questionId)return response({status:'stale_question',cnlText:'This question is no longer pending. Use the latest question identifier.'});
  const saved=pending;pending=null;const text=typeof reason==='string'&&reason.trim()?reason:'The proposed interpretation was declined.';
  const row=turns[saved.turn-1];row.status='cancelled';row.detail=text;row.exchanges.push({kind:'rejection',question:questionId,revision,text,circuit:''});
  return pendingResponse(saved,{status:'cancelled',cnlText:text+' The original goal has not been changed. Supply a revised semantic-goal request when ready.'});
 }
 async function reply({questionId,choice,answerText}={}){
  if(busy)throw Error('Only one dialogue turn may execute at a time');
  if(!pending||pending.question.id!==questionId)return response({status:'stale_question',cnlText:'This question is no longer pending. Use the latest question identifier.'});
  const saved=pending,text=typeof answerText==='string'?answerText.trim():'';
  if(/^(?:cancel|stop)[.!]?$/iu.test(text)||['choice','observed-choice'].includes(saved.question.kind)&&/^(?:no|none|neither|reject)[.!]?$/iu.test(text))return cancel({questionId});
  busy=true;
  turns[saved.turn-1].exchanges.push({kind:'answer',question:questionId,revision,text:answerText??(choice!==undefined?'Choose '+choice+'.':''),circuit:typeof answerText==='string'&&answerText.trim().startsWith('@')?answerText:''});
  const retry=cnlText=>pendingResponse(saved,{status:'needs_input',question:saved.question,cnlText});
  try{
   const projection=regenerate(turns[saved.turn-1]),activeCatalog=projection?.catalog??catalog;
   if(saved.revision!==revision){pending=null;return await offer({...saved,projection,context:preferenceText(),domain:combinedFacts(saved.domain),result:{status:'needs_input',detail:'Conversation facts or preferences changed.',steps:0,observations:[],assessments:[]},stale:true});}
   let effective,refinements=saved.refinements??[];
   if(saved.question.kind==='observed-choice'){
    const options=saved.clarification.options;
    let requested=choice??text;
    if(choice===undefined&&text.startsWith('@')){
     try{requested=literalAnswer(answerText).value;}catch(error){return retry(error.message);}
    }
    const number=typeof requested==='string'?/^(?:Choose\s+)?([1-9]\d*)[.]?$/iu.exec(requested):null;
    const selected=Number.isSafeInteger(requested)?options[requested-1]:number?options[Number(number[1])-1]:
     typeof requested==='string'?options.find(option=>option.id.toLowerCase()===requested.toLowerCase()):null;
    if(!selected)return retry('Reply with a listed ID or number, or Cancel before asking a new question.');
    effective=bindObservedChoice(saved.effective,saved.clarification.binding,selected.value);
    refinements=[...refinements,{binding:saved.clarification.binding,selection:selected.id}];
   }else if(saved.question.kind==='choice'){
    if(choice===undefined&&typeof answerText==='string'){
     const match=/^(?:Choose\s+)?([1-9]\d*)[.]?$/iu.exec(text);
     if(match)choice=Number(match[1]);
     else if(saved.candidates.length===1&&/^(?:yes|confirm)[.!]?$/iu.test(text))choice=1;
     else if(text.startsWith('@')){try{const value=literalAnswer(answerText).value;if(Number.isSafeInteger(value))choice=value;}catch(error){return retry(error.message);}}
    }
    if(!Number.isSafeInteger(choice)||choice<1||choice>saved.candidates.length)return retry(saved.candidates.length===1?'Reply Yes, No, or Choose 1.':'Choose one displayed number, or reply Cancel.');
    effective=saved.candidates[choice-1].circuit;
   }else{
    let answer;try{answer=literalAnswer(answerText,{datatype:saved.question.datatype,types:activeCatalog.types});}catch(error){return retry(error.message);}
    if(answer.label&&![saved.question.role,saved.question.label].some(label=>label?.toLowerCase()===answer.label.toLowerCase()))return retry('This question asks for '+saved.question.label+' ('+saved.question.role+').');
    if(!matchesDatatype(answer.value,saved.question.datatype,activeCatalog.types))return retry('The answer must have datatype '+saved.question.datatype+'.');
    try{
     if(saved.question.inputPath!==undefined)effective=applyInputAnswer(saved.effective,saved.question,answer.value,{catalog:activeCatalog,metadata});
     else{
      const wires=parseSop(saved.effective).wires,wire=wires.find(w=>w.id.$ref===saved.question.wire),usedIds=new Set(wires.map(w=>w.id.$ref));
      let prefix='answer_'+sequence;while([...usedIds].some(id=>id.startsWith(prefix+'_')))prefix+='_value';
      const writer=createValueWriter(prefix);wire[saved.question.role]=writer.lower(saved.question.role,answer.value);wires.push(...writer.wires);effective=emitSemantic(wires,{sourceText:saved.effective});
     }
    }catch(error){return retry('The answer could not be applied: '+error.message);}
   }
   try{compileRequest(effective,activeCatalog);}catch(error){if(error.status!=='needs_input')return retry('The proposed answer does not form an executable request: '+error.message);}
   pending=null;return await execute({...saved,effective,refinements,attempt:saved.attempt+1});
  }finally{busy=false;}
 }

 async function resume(){
  if(busy)throw Error('Only one dialogue turn may execute at a time');
  if(!suspended)return response({status:'no_suspended_execution',cnlText:'There is no suspended execution.'});
  if(!runOptions.journal)return response({status:'needs_checkpoint',cnlText:'The suspended execution needs its original journal before it can resume.'});
  const saved=suspended;busy=true;try{return await execute({...saved,executionId:saved.execution,resuming:true});}finally{busy=false;}
 }
 function exportText(){
  if(busy)throw Error('Export after the turn reaches an observation or question boundary');
  const rows=[{id:ref('session'),type:'dialogue.session',format:1,name:sessionId,revision,sequence,catalog:catalogText,interpretation:interpretationText},{id:ref('context'),type:'dialogue.context',facts:memoryText(),preferences:preferenceText()}];
  turns.forEach((turn,index)=>{const id='turn_'+(index+1);const {observations,exchanges,...data}=turn;rows.push({id:ref(id),type:'dialogue.turn',...data});observations.forEach((o,at)=>rows.push({id:ref(id+'_observation_'+(at+1)),type:'dialogue.observation',turn:ref(id),order:at+1,operation:o.operation,tool:o.tool,accepted:o.accepted,circuit:o.text}));exchanges.forEach((e,at)=>rows.push({id:ref(id+'_exchange_'+(at+1)),type:'dialogue.exchange',turn:ref(id),order:at+1,...e}));});
  remembers.forEach((r,index)=>rows.push({id:ref('remember_'+(index+1)),type:'dialogue.remember',order:index+1,...r}));
  for(const [execution,item] of usage)rows.push({id:ref('usage_'+(rows.length+1)),type:'dialogue.execution',turn:ref('turn_'+item.turn),execution,steps:item.steps,spentCost:item.spentCost});
  if(pending){const p=pending;rows.push({id:ref('pending'),type:'dialogue.pending',...constraintSnapshot(p.executionConstraints),question:p.question.id,revision:p.revision,turn:p.turn,attempt:p.attempt,original:p.original,effective:p.effective,context:p.context,domain:p.domain,kind:p.question.kind,cnl:p.question.cnl,circuit:p.question.circuit,...(p.question.kind==='value'?{wire:p.question.wire,role:p.question.role,datatype:p.question.datatype,...(p.question.inputPath!==undefined?{inputPath:p.question.inputPath}:{})}:{})});p.candidates.forEach((c,index)=>rows.push({id:ref('choice_'+(index+1)),type:'dialogue.choice',order:index+1,circuit:c.circuit,cnl:c.cnl,equivalent:c.equivalent,probe:c.probe}));}
  (pending?.refinements??suspended?.refinements??[]).forEach((value,index)=>rows.push({id:ref('refinement_'+index),type:'dialogue.refinement',order:index+1,...value}));
  if(suspended){const {refinements,executionConstraints,...saved}=suspended;rows.push({id:ref('suspended'),type:'dialogue.suspended',...saved,...constraintSnapshot(executionConstraints)});}
  const text=serializeCircuit(rows);if(textBytes(text)>bounds.maxSnapshotBytes)throw Error('Session snapshot byte budget exhausted');return text;
 }
 function restoreText(text){
  if(busy||turns.length||remembers.length||state.activeCount()||preferences.size)throw Error('Restore into a new, empty dialogue');
  if(textBytes(text)>bounds.maxSnapshotBytes)throw Error('Session snapshot byte budget exhausted');
  const wires=parseSop(text).wires,errors=validateWires(wires,dialogueSchemas),root=wires[0],contexts=wires.filter(w=>w.type==='dialogue.context');
  if(errors.length)throw Error(errors.join('; '));
  if(root?.type!=='dialogue.session'||root.format!==1||root.name!==sessionId||root.catalog!==catalogText||root.interpretation!==interpretationText||contexts.length!==1||wires.filter(w=>w.type==='dialogue.session').length!==1)throw Error('Session identity, schema or catalog mismatch');
  for(const value of [root.revision,root.sequence])if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid session counter');
  const rows=wires.filter(w=>w.type==='dialogue.turn').sort((a,b)=>a.order-b.order);
  if(rows.length>bounds.maxTurns||rows.some((row,index)=>row.order!==index+1))throw Error('Invalid turn history');
  const memory=parseNativeFacts(contexts[0].facts,{catalog});if(memory.entries.length>bounds.maxMemoryFacts||memory.entries.some(e=>catalog.facts.get(e.fact.concept).mode!=='state'))throw Error('Invalid session memory');
  const fresh=createBeliefState(catalog,[],{clock});fresh.integrate(memory.facts,{metadataByFact:new Map(memory.entries.map(e=>[stableKey(e.fact),{source:e.source,observedAt:e.observedAt}]))});
  const prefs=parseRemember(contexts[0].preferences,catalog,fresh);compileControls('@check semantic-goal.task concept="check" agent=assistant\n',contexts[0].preferences);
  const nextTurns=rows.map(w=>{const {id,type,...row}=w;return {...row,observations:wires.filter(o=>o.type==='dialogue.observation'&&o.turn.$ref===id.$ref).sort((a,b)=>a.order-b.order).map(o=>({operation:o.operation,tool:o.tool,accepted:o.accepted,text:o.circuit})),exchanges:wires.filter(o=>o.type==='dialogue.exchange'&&o.turn.$ref===id.$ref).sort((a,b)=>a.order-b.order).map(({kind,question,revision,text,circuit})=>({kind,question,revision,text,circuit}))};});
  const pendings=wires.filter(w=>w.type==='dialogue.pending'),suspensions=wires.filter(w=>w.type==='dialogue.suspended');if(pendings.length>1||suspensions.length>1||pendings.length&&suspensions.length)throw Error('Invalid pending session state');
  const refinements=wires.filter(w=>w.type==='dialogue.refinement').sort((a,b)=>a.order-b.order)
   .map(({binding,selection,order},index)=>{
    if(order!==index+1)throw Error('Invalid input refinement order');
    return {binding,selection};
   });
  if(refinements.length>bounds.maxCandidates||refinements.length&&pendings[0]?.kind!=='observed-choice'&&!suspensions.length)
   throw Error('Unexpected input refinements');
  function validateRefinements(saved,observations,projection){
   let current=projection?.effective??saved.original;
   const activeCatalog=projection?.catalog??catalog;
   for(const {binding,selection} of refinements){
    const offered=observedClarification(current,observations,activeCatalog,bounds.maxCandidates);
    const selected=offered?.binding===binding&&offered.options.find(option=>option.id===selection);
    if(!selected)throw Error('Unverified input refinement in restored dialogue');
    current=bindObservedChoice(current,binding,selected.value);
   }
   if(current!==saved.effective)throw Error('Restored input refinements changed the request');
  }
  const projectedTurns=nextTurns.map(turn=>{
   const active=[...pendings,...suspensions].find(saved=>saved.turn===turn.order);
   const projected=regenerate(turn,active&&{context:active.context,executionConstraints:restoreConstraints(active)});
   if(projected&&!active&&turn.effective!==projected.effective)
    throw Error('Recorded projected request changed the generated task');
   return projected;
  });
  function validateRestoredRelation(saved,projection){
   if(projection){
    if(saved.effective!==projection.effective)throw Error('Restored projected request changed the generated task');
   }else validateInterpretationRelation(saved.original,saved.effective,{catalog,metadata});
  }
  let nextPending=null,nextSuspended=null;
  if(pendings.length){
   const p=pendings[0];
   if(!['choice','value','observed-choice'].includes(p.kind)||!Number.isSafeInteger(p.turn)||p.turn<1||p.turn>rows.length||!Number.isSafeInteger(p.revision)||p.revision<0||p.revision>root.revision||!Number.isSafeInteger(p.attempt)||p.attempt<1||!/^[A-Za-z_][A-Za-z0-9_.-]*$/u.test(p.question))throw Error('Invalid pending question');
   if(p.original!==rows[p.turn-1].original||p.effective!==rows[p.turn-1].effective)throw Error('Pending question differs from its recorded request');
   const observations=nextTurns[p.turn-1].observations,projection=projectedTurns[p.turn-1],activeCatalog=projection?.catalog??catalog;
   if(p.kind==='observed-choice')validateRefinements(p,observations,projection);
   else validateRestoredRelation(p,projection);
   const controlsFor=text=>[...compileControls('@check semantic-goal.task concept="check" agent=assistant\n',text).values].sort(([a],[b])=>a.localeCompare(b));
   if(p.revision===root.revision&&stableKey(controlsFor(p.context))!==stableKey(controlsFor(contexts[0].preferences)))throw Error('Pending context changed persistent operational preferences');
   const pendingFacts=parseNativeFacts(p.domain,{catalog});if(pendingFacts.entries.length>bounds.maxMemoryFacts)throw Error('Pending evidence exceeds the memory budget');
   const choices=wires.filter(w=>w.type==='dialogue.choice').sort((a,b)=>a.order-b.order);
   if(choices.length>bounds.maxCandidates||choices.some((c,index)=>c.order!==index+1)||p.kind==='choice'&&!choices.length||p.kind!=='choice'&&choices.length)throw Error('Invalid pending choices');
   const candidates=choices.map(c=>{
    try{compileRequest(c.circuit,catalog);}catch(error){if(error.status!=='needs_input'||error.goalIssue?.kind!=='missing_role')throw error;}const relation=validateInterpretationRelation(p.effective,c.circuit,{catalog,metadata});
    const probe=probeInterpretation({catalogText,preparedCatalog,requestText:c.circuit,contextText:p.context,domainContextText:p.domain,clock,availability:invoke.availability});
    return {circuit:c.circuit,cnl:renderGoalCnl(c.circuit,{catalog,metadata}),equivalent:relation.equivalent,probe:probe.status};
   });
   let question,clarification;
   if(p.kind==='observed-choice'){
    clarification=observedClarification(p.effective,observations,activeCatalog,bounds.maxCandidates);
    if(!clarification)throw Error('Cannot reconstruct observed source choices');
    question={...observedChoiceQuestion(clarification),choices:clarification.options.map(({id,label},index)=>({id,label,number:index+1}))};
   }else if(p.kind==='value'&&p.inputPath!==undefined){
    question=findInputClarification(p.effective,{catalog:activeCatalog,metadata});
    if(!question||question.wire!==p.wire||question.role!==p.role||question.datatype!==p.datatype||question.inputPath!==p.inputPath)throw Error('Invalid structured input question');
   }else if(p.kind==='value'){
    const source=parseSop(p.effective).wires.find(w=>w.id.$ref===p.wire),slot=metadata.slots.find(s=>s.concept===source?.concept&&s.role===p.role);
    if(source?.type!=='semantic-goal.task'||Object.hasOwn(source,p.role)&&unresolvedTaskArgument(p.effective)?.role!==p.role||!slot||p.datatype!==slot.datatype)throw Error('Invalid typed value question');
    question=missingQuestion(p.effective,{failure:{wire:p.wire,role:p.role}},activeCatalog);if(!question)throw Error('Cannot reconstruct typed question');
   }else question={kind:'choice',cnl:questionCnl(candidates),circuit:choiceCircuit(candidates)};
   nextPending={executionConstraints:restoreConstraints(p),original:p.original,effective:p.effective,turn:p.turn,attempt:p.attempt,context:p.context,domain:p.domain,revision:p.revision,candidates,clarification,refinements,question:{...question,id:p.question,revision:p.revision,choices:question.choices??candidates.map((c,i)=>({number:i+1,...c}))}};
  }
  if(suspensions.length){
   const {id,type,...saved}=suspensions[0];
   const turn=nextTurns[saved.turn-1];
   if(!Number.isSafeInteger(saved.turn)||!turn||saved.original!==turn.original||saved.effective!==turn.effective)
    throw Error('Invalid suspended turn');
   const projection=projectedTurns[saved.turn-1];
   if(refinements.length)validateRefinements(saved,turn.observations,projection);
   else validateRestoredRelation(saved,projection);
   nextSuspended={...saved,refinements,executionConstraints:restoreConstraints(saved)};
   for(const key of Object.keys(constraintKeys))delete nextSuspended[key];
  }
  const nextUsage=new Map();for(const u of wires.filter(w=>w.type==='dialogue.execution')){const target=rows.find(w=>w.id.$ref===u.turn.$ref);if(!target||nextUsage.has(u.execution)||!Number.isSafeInteger(u.steps)||u.steps<0||!Number.isFinite(u.spentCost)||u.spentCost<0)throw Error('Invalid execution accounting');nextUsage.set(u.execution,{turn:target.order,steps:u.steps,spentCost:u.spentCost});}
  for(const t of nextTurns){const values=[...nextUsage.values()].filter(v=>v.turn===t.order);if(t.steps!==values.reduce((sum,v)=>sum+v.steps,0)||t.spentCost!==values.reduce((sum,v)=>sum+v.spentCost,0))throw Error('Inconsistent turn accounting');}
  state=fresh;preferences=new Map(prefs.prefs.map(p=>[p.key,p.text]));revision=root.revision;sequence=root.sequence;turns.push(...nextTurns);for(const [key,value] of nextUsage)usage.set(key,value);remembers.push(...wires.filter(w=>w.type==='dialogue.remember').sort((a,b)=>a.order-b.order).map(({revision,semantic,domain})=>({revision,semantic,domain})));pending=nextPending;suspended=nextSuspended;
  return {revision,turns:turns.length,pendingQuestion:pending?.question.id??null};
 }
 if(contextText||domainContextText)remember({contextText,domainContextText});
 return {submit,reply,cancel,remember,resume,exportText,restoreText,get revision(){return revision;},get history(){return clone(turns);},get context(){return {contextText:preferenceText(),domainContextText:memoryText()};},get pendingQuestion(){return pending?clone(pending.question):null;},get suspendedExecution(){return suspended?clone(suspended):null;}};
}
