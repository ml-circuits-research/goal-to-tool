/** Bounded, declared repairs of semantic-goal circuits. Never invokes a tool. */
import {parseSop, serializeCircuit, validateWires} from './sop.mjs';
import {checkSemanticGoal, semanticGoalSchema} from './semantic-goal.mjs';
import {emitSemantic, createValueWriter, decodeValueReference} from './values.mjs';
import {loadCatalog, prepareCatalog, instantiatePreparedCatalog, matchesDatatype} from './contracts.mjs';
import {compileRequest, nextObjective} from './goals.mjs';
import {compileControls, applyControlPolicies} from './controls.mjs';
import {createBeliefState} from './state.mjs';
import {createFreshnessView} from './freshness.mjs';
import {parseContextDetailed} from './observations.mjs';
import {parseNativeFacts,projectSemanticInfo} from './native-facts.mjs';
export {projectSemanticInfo} from './native-facts.mjs';
import {saturate} from './inference.mjs';
import {planNext} from './planner.mjs';
import {createCoverageLedger,createQueryGuard} from './search.mjs';
import {applyToolAvailability} from './policy.mjs';
import {isRef, isVar, isData, stableKey, matchRecord, unboxData} from './terms.mjs';
import {validateInputRepair} from './input-clarification.mjs';

const shape = fields => ({open:false,fields:Object.fromEntries(Object.entries(fields).map(([name,type])=>[name,{type:type.replace(/\?$/,''),required:!type.endsWith('?')}]))});
export const interpretationSchemas = {
  'interpretation.alias':shape({kind:'string',from:'string',to:'string',equivalent:'boolean',reason:'string?'}),
  'interpretation.slot':shape({concept:'string',role:'string',fromConcept:'string?',fromRole:'string?',datatype:'string?',label:'string?'}),
  'dialogue.memory':shape({concept:'string',scope:'string'}),
  'cnl.intent':shape({concept:'string',verb:'string'}),
  'cnl.role':shape({concept:'string',role:'string',label:'string'}),
  'cnl.concept':shape({concept:'string',label:'string'}),
};
export const interpretationReportSchemas = {
  'interpretation.report':shape({complete:'boolean',examined:'number',probes:'number',candidates:'number',reason:'string'}),
  'interpretation.candidate':shape({order:'number',equivalent:'boolean',cost:'number',probe:'string',cnl:'string',circuit:'string'}),
  'interpretation.edit':shape({candidate:'ref',order:'number',kind:'string',wire:'string',role:'string',before:'string',after:'string',equivalent:'boolean',reason:'string'}),
};
const ref=id=>({$ref:id});
const own=(v,k)=>Object.hasOwn(v,k);
const many=v=>v===undefined?[]:Array.isArray(v)?v:[v];
const token=value=>typeof value==='string'&&value.length>0&&!/\s/u.test(value);
function display(value,depth=0){
  value=unboxData(value);
  if(isRef(value))return '$'+value.$ref;if(isVar(value))return '?'+value.$var;
  if(typeof value==='string')return JSON.stringify(value);
  if(value===null||typeof value!=='object')return String(value);
  if(depth>=5)return 'a structured value (see the SOP circuit)';
  if(Array.isArray(value))return 'list('+value.slice(0,12).map(x=>display(x,depth+1)).join(', ')+(value.length>12?', ...':'')+')';
  const entries=Object.entries(value);return 'record('+entries.slice(0,12).map(([k,v])=>JSON.stringify(k)+' = '+display(v,depth+1)).join(', ')+(entries.length>12?', ...':'')+')';
}
const roleLabel=(metadata,concept,role)=>metadata.roles.get(concept+'|'+role)??role.replaceAll('-',' ');

export function loadInterpretation(text='',catalog){
  const wires=parseSop(text).wires,errors=validateWires(wires,interpretationSchemas);
  if(errors.length)throw Error(errors.join('; '));
  const aliases=[],slots=[],memory=new Map(),intents=new Map(),roles=new Map(),concepts=new Map(),seen=new Set();
  for(const w of wires){
    if(Object.values(w).some(Array.isArray))throw Error('Repeated interpretation metadata fields');
    if(w.type==='interpretation.alias'){
      if(!['task','query'].includes(w.kind)||!token(w.from)||!token(w.to)||w.from===w.to)throw Error('Invalid interpretation alias');
      const target=w.kind==='task'?catalog.intents:catalog.facts;
      if(!target.has(w.to))throw Error('Alias target has no declared semantics: '+w.to);
      const key=w.kind+'|'+w.from+'|'+w.to;if(seen.has(key))throw Error('Duplicate interpretation alias');seen.add(key);
      aliases.push({id:w.id.$ref,kind:w.kind,from:w.from,to:w.to,equivalent:w.equivalent,reason:w.reason??'Declared '+(w.equivalent?'equivalent name':'alternative interpretation')});
    }else if(w.type==='interpretation.slot'){
      const intent=catalog.intents.get(w.concept),spec=catalog.facts.get(w.fromConcept)?.slots[w.fromRole],hasJoin=w.fromConcept!==undefined||w.fromRole!==undefined;
      if(!intent||!semanticGoalSchema.order.includes(w.role)||!variables(intent.wants).has(w.role)||hasJoin&&!spec||!hasJoin&&!catalog.types.has(w.datatype))throw Error('Slot suggestion must declare a task argument and either a fact-role join or a known datatype');
      if(w.datatype!==undefined&&spec&&w.datatype!==spec.datatype)throw Error('Slot datatype must equal the joined fact role datatype');
      const key=w.concept+'|'+w.role;if(seen.has(key))throw Error('Duplicate interpretation slot');seen.add(key);
      slots.push({concept:w.concept,role:w.role,fromConcept:w.fromConcept,fromRole:w.fromRole,label:w.label??w.role,datatype:spec?.datatype??w.datatype});
    }else if(w.type==='dialogue.memory'){
      const fact=catalog.facts.get(w.concept);
      if(!fact||!['session','turn'].includes(w.scope)||memory.has(w.concept))throw Error('Invalid or duplicate dialogue memory declaration');
      if(w.scope==='session'&&fact.mode!=='state')throw Error('Only observed state facts can be reused across turns; receipts and inferred facts remain turn-local');
      memory.set(w.concept,w.scope);
    }else{
      const map=w.type==='cnl.intent'?intents:w.type==='cnl.role'?roles:concepts,key=w.type==='cnl.role'?w.concept+'|'+w.role:w.concept;
      if(map.has(key)||(!catalog.intents.has(w.concept)&&!catalog.facts.has(w.concept)))throw Error('Invalid or duplicate CNL declaration');
      const value=w.verb??w.label;if(typeof value!=='string'||!value.trim()||/[\r\n]/u.test(value))throw Error('CNL labels must be one nonempty line');
      if(w.type==='cnl.intent'&&!catalog.intents.has(w.concept))throw Error('A CNL intent must name a declared intent');
      if(w.type==='cnl.role'&&!semanticGoalSchema.order.includes(w.role))throw Error('A CNL role must be a semantic-goal role');
      map.set(key,value);
    }
  }
  return {aliases,slots,memory,intents,roles,concepts};
}
function variables(value,out=new Set()){
  if(isData(value))return out;
  if(isVar(value))out.add(value.$var);
  else if(value&&typeof value==='object')Object.values(value).forEach(x=>variables(x,out));
  return out;
}

/** Render a deterministic CNL statement from roles, dependencies and preferences. */
export function renderGoalCnl(requestText,{catalog,metadata=loadInterpretation('',catalog)}={}){
  const checked=checkSemanticGoal(requestText);if(!checked.ok)throw Error('CNL requires a valid semantic-goal circuit');
  const wires=parseSop(requestText).wires,byId=new Map(wires.map(w=>[w.id.$ref,w])),lexical=new Map(checked.wires.map(w=>[w.id,w])),seen=new Set();
  function renderValue(value,owner,key){
    if(Array.isArray(value))return value.map(v=>renderValue(v,owner,key)).join(' and ');
    if(!isRef(value)){
      const raw=lexical.get(owner.id.$ref)?.slots.find(s=>s.key===key&&stableKey(s.value)===stableKey(value));
      if(value==='asked'&&raw?.kind==='atom')return 'the requested value';
      return display(value);
    }
    const decoded=decodeValueReference(value,byId);
    if(decoded.handled)return display(unboxData(decoded.value));
    const w=byId.get(value.$ref);
    if(!w)return '$'+value.$ref;
    if(seen.has(value.$ref))return 'the same '+(metadata.concepts.get(w.concept)??w.concept);
    seen.add(value.$ref);
    if(w.type==='semantic-goal.query'){
      const fields=Object.entries(w).filter(([k])=>!['id','type','concept','given','depends'].includes(k));
      const clauses=fields.map(([key,v])=>roleLabel(metadata,w.concept,key)+' '+renderValue(v,w,key));
      return 'the '+(metadata.concepts.get(w.concept)??w.concept)+(clauses.length?' with '+clauses.join(', '):'');
    }
    if(w.type==='semantic-goal.info')return (metadata.concepts.get(w.concept)??w.concept)+' '+Object.entries(w).filter(([k])=>!['id','type','concept'].includes(k)).map(([k,v])=>roleLabel(metadata,w.concept,k)+' '+renderValue(v,w,k)).join(', ');
    return renderTask(w);
  }
  function renderTask(w){
    const action=metadata.intents.get(w.concept)??w.concept.replaceAll('-',' ');
    const roles=Object.entries(w).filter(([k])=>!['id','type','concept','agent','given','depends'].includes(k));
    let text=action+(roles.length?' with '+roles.map(([k,v])=>roleLabel(metadata,w.concept,k)+' '+renderValue(v,w,k)).join(', '):'');
    const deps=many(w.depends).map(d=>byId.get(d.$ref)).filter(Boolean);
    if(deps.length)text+=' after '+deps.map(d=>d.type==='semantic-goal.task'?renderTask(d):renderValue(d.id,w,'depends')).join(' and ');
    return text;
  }
  let output='Please '+renderTask(wires[0])+'.';
  const prefs=wires.filter(w=>w.type==='semantic-goal.preference');
  if(prefs.length)output+=' Keep '+prefs.map(w=>w.concept+'.'+w.property+' = '+display(w.quantity??w.theme)+(w.unit?' '+w.unit:'')+(w.topic?' for '+display(w.topic):'')).join('; ')+'.';
  return output;
}

export function prepareInterpretationState({catalog,contextText='',domainContextText='',clock=()=>Date.now()}){
  const semantic=parseContextDetailed(contextText),native=parseNativeFacts(domainContextText,{catalog}),entries=[...semantic.entries.map(e=>({...e,fact:projectSemanticInfo(e.fact,catalog)})),...native.entries];
  const state=createBeliefState(catalog,[],{clock});
  state.integrate(entries.map(e=>e.fact),{metadataByFact:new Map(entries.map(e=>[stableKey(e.fact),{observedAt:e.observedAt,source:e.source}]))});
  return state;
}
function addGivenFacts(request,state,catalog){
  const ids=new Set();
  function include(value){for(const item of many(value))if(isRef(item)&&!ids.has(item.$ref)){const wire=request.byId.get(item.$ref);if(!wire||!['semantic-goal.info','semantic-goal.attachment'].includes(wire.type))return;ids.add(item.$ref);Object.entries(wire).filter(([k])=>k!=='id').forEach(([,v])=>include(v));}}
  for(const value of many(request.root.given))if(request.byId.get(value?.$ref)?.type==='semantic-goal.info')include(value);
  if(ids.size){const parsed=parseContextDetailed(emitSemantic(request.wires.filter(w=>ids.has(w.id.$ref)),{sourceText:request.text}));const entries=parsed.entries.map(e=>({...e,fact:projectSemanticInfo(e.fact,catalog)}));state.integrate(entries.map(e=>e.fact),{metadataByFact:new Map(entries.map(e=>[stableKey(e.fact),{source:e.source,observedAt:e.observedAt}]))});}
}

/** An observation-free probe. A planned result concerns the next obligation only. */
export function probeInterpretation({catalogText,preparedCatalog,requestText,contextText='',domainContextText='',limits={},clock=()=>Date.now(),availability=[]}){
  try{
    const catalog=preparedCatalog?instantiatePreparedCatalog(preparedCatalog,catalogText):loadCatalog(catalogText),controls=compileControls(requestText,contextText);applyControlPolicies(catalog,controls);
    applyToolAvailability(catalog,availability);
    const request=compileRequest(requestText,catalog),state=prepareInterpretationState({catalog,contextText,domainContextText,clock});
    addGivenFacts(request,state,catalog);
    const view=createFreshnessView(state,controls,{clock,startedAt:clock()});
    const inferred=saturate(catalog,view,{maxRounds:Math.min(controls.get('inference.max-rounds'),limits.maxRounds??16),maxMatches:Math.min(controls.get('inference.max-matches'),limits.maxMatches??10000),maxDerived:Math.min(controls.get('inference.max-derived'),limits.maxDerived??1000)});
    if(inferred.status!=='ok')return {status:'budget',detail:inferred.detail??'Inference probe limit'};
    const objective=nextObjective(request,catalog,view,new Set(),{queryCandidates:(pattern,wire)=>state.candidates(pattern).filter(record=>view.eligible(record,pattern.concept,wire.id.$ref)),queryGuard:createQueryGuard({catalog,state:view,controls,coverage:createCoverageLedger(),clock,startedAt:clock(),retrievalSeen:new Set()})});
    if(objective.ready)return {status:'supported',objective};
    const plan=planNext({catalog,state:view,goal:objective.goal,purpose:objective.reason==='resolve_query'?'query':'task',limits:{maxDepth:Math.min(controls.get('planning.max-depth'),limits.maxDepth??12),maxExpansions:Math.min(controls.get('planning.max-expansions'),limits.maxExpansions??1500),maxSolutions:Math.min(controls.get('planning.max-solutions'),limits.maxSolutions??16)}});
    return {status:plan.status,objective,firstTool:plan.first?.tool.name??null,firstKind:plan.first?.tool.kind??null,complete:plan.complete,expansions:plan.expansions};
  }catch(error){return {status:error.status??'invalid_input',detail:error.message,issue:error.goalIssue??null};}
}

// Edit distance is only a candidate generator. It never asserts equivalence.
function distance(a,b,maximum){
  if(Math.abs(a.length-b.length)>maximum||a.length>256||b.length>256)return maximum+1;a=a.toLowerCase();b=b.toLowerCase();
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){const next=[i];let minimum=i;for(let j=1;j<=b.length;j++){next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));minimum=Math.min(minimum,next[j]);}row=next;if(minimum>maximum)return maximum+1;}
  return row[b.length];
}
function literalFor(wires,wire,role,value){
  const used=new Set(wires.map(w=>w.id.$ref));let prefix='repair_value';while([...used].some(id=>id.startsWith(prefix+'_')))prefix+='x';
  const writer=createValueWriter(prefix),lowered=writer.lower(role,value);
  wire[role]=lowered;wires.push(...writer.wires);
}
function askedRole(text,id){
  const wire=checkSemanticGoal(text).wires.find(w=>w.id===id);
  return wire?.slots.filter(s=>s.key!=='polarity'&&s.kind==='atom'&&s.value==='asked').map(s=>s.key)??[];
}
function queryChoices(wire,text,catalog,state,view){
  const asked=askedRole(text,wire.id.$ref),field=k=>catalog.queryRoles.get(wire.concept+'|'+k)??k;
  const role=asked.length===1?field(asked[0]):asked.length===0?catalog.queryBindings.get(wire.concept):null;
  if(!role||catalog.queryBindings.get(wire.concept)!==role)return [];
  const pattern={concept:wire.concept,polarity:wire.polarity==='negative'?'negative':'positive'};
  for(const [key,value] of Object.entries(wire)){
    if(['id','type','concept','polarity'].includes(key)||asked.includes(key))continue;
    if(isRef(value)||Array.isArray(value)||['given','depends'].includes(key))return [];
    pattern[field(key)]=value;
  }
  const found=new Map();
  for(const record of state.candidates(pattern))if(view.eligible(record,pattern.concept,wire.id.$ref)&&matchRecord(pattern,record.fact,new Map())&&record.fact[role]!==undefined){
    const value=record.fact[role],key=stableKey(value);if(!found.has(key))found.set(key,{value,support:record.id});
  }
  if(found.size<=1)return [];
  const semantic=asked[0]??[...catalog.queryRoles].find(([key,target])=>key.startsWith(wire.concept+'|')&&target===role)?.[0].split('|')[1]??role;
  if(!semanticGoalSchema.order.includes(semantic))return [];
  return [...found.values()].map(v=>({...v,role:semantic}));
}

// These temporary branches may still contain a misspelled role. Their unknown
// values are copied from the lexical input verbatim, never guessed or dropped.
function emitRepairBranch(wires,sourceText,rename){
  const checked=checkSemanticGoal(sourceText,{mode:'context'});
  const renamedSource=rename?checked.wires.map(w=>'@'+w.id+' '+w.type+w.slots.map(s=>' '+(w.id===rename.wire&&s.key===rename.from?rename.to:s.key)+'='+s.raw).join('')).join('\n')+'\n':sourceText;
  const lexical=new Map(checkSemanticGoal(renamedSource,{mode:'context'}).wires.map(w=>[w.id,w.slots]));
  return wires.map(w=>{
    const known=Object.fromEntries(Object.entries(w).filter(([key])=>['id','type'].includes(key)||semanticGoalSchema.order.includes(key)));
    let line=emitSemantic([known],{sourceText:renamedSource}).trimEnd();
    for(const key of Object.keys(w).filter(key=>!['id','type'].includes(key)&&!semanticGoalSchema.order.includes(key))){
      const slots=lexical.get(w.id.$ref)?.filter(s=>s.key===key);if(!slots?.length)throw Error('Unknown role has no original lexical value');
      line+=slots.map(s=>' '+key+'='+s.raw).join('');
    }
    return line;
  }).join('\n')+'\n';
}
const structuralRepairCodes=new Set(['key-order','unknown-key','linking-word-key']);
const roleCanBeProposed=(before,to,intent)=>!semanticGoalSchema.order.includes(before)&&semanticGoalSchema.order.includes(to)&&!['concept','agent','polarity','given','depends'].includes(to)&&variables(intent?.wants).has(to)&&distance(before,to,2)<=2;

export function proposeInterpretations({catalogText,preparedCatalog:providedCatalog,interpretationText='',requestText,contextText='',domainContextText='',limits={},clock=()=>Date.now(),availability=[]}){
  // One parse/validation per search; every probe gets isolated mutable policies.
  const preparedCatalog=providedCatalog??prepareCatalog(catalogText),catalog=instantiatePreparedCatalog(preparedCatalog,catalogText),metadata=loadInterpretation(interpretationText,catalog),bounds={maxCandidates:8,maxEdits:2,maxProbes:16,maxBranches:128,maxVocabulary:2000,...limits};
  for(const [key,value] of Object.entries(bounds))if(!['maxCandidates','maxEdits','maxProbes','maxBranches','maxVocabulary'].includes(key)||!Number.isSafeInteger(value)||value<1||value>10000)throw Error('Invalid interpretation budget '+key);
  const originalCheck=checkSemanticGoal(requestText),orderOnly=!originalCheck.ok&&originalCheck.findings.length>0&&originalCheck.findings.every(f=>f.code==='key-order');
  let initial,state,initialText=requestText;
  try{
    if(!originalCheck.ok&&originalCheck.findings.some(f=>!structuralRepairCodes.has(f.code)))throw Error('No declared structural repair: '+originalCheck.findings.map(f=>f.code).join('; '));
    initial=parseSop(requestText).wires;if(orderOnly)initialText=emitSemantic(initial,{sourceText:requestText});
    state=prepareInterpretationState({catalog,contextText,domainContextText,clock});
    // Validate preferences immediately when possible. Invalid structural branches
    // are never probed; their complete repaired circuit revalidates every policy.
    if(checkSemanticGoal(initialText).ok)compileControls(initialText,contextText);
    const byId=new Map(initial.map(w=>[w.id.$ref,w]));if(initial[0])addGivenFacts({wires:initial,root:initial[0],byId,text:initialText},state,catalog);
  }catch(error){return {candidates:[],complete:true,examined:0,probes:0,reason:error.message,text:report([],true,0,0,error.message)};}
  if(!initial.length||initial[0].type!=='semantic-goal.task')return {candidates:[],complete:true,examined:0,probes:0,reason:'Expected one task circuit',text:report([],true,0,0,'Expected one task circuit')};
  const orderEdit={kind:'role-order',wire:initial[0].id.$ref,role:'order',before:'Original role order',after:'Canonical schema order',equivalent:true,reason:'All role values, references and lexical kinds are preserved; only their order changes'};
  const agenda=[{wires:initial,text:initialText,edits:orderOnly?[orderEdit]:[],cost:orderOnly?1:0}],seen=new Set([stableKey(initial)]),candidates=[];
  let examined=0,probes=0,vocabulary=0,complete=true;
  function enqueue(branch,wires,edit,cost,rename){
    if(agenda.length+examined>=bounds.maxBranches){complete=false;return;}
    const key=stableKey(wires);if(seen.has(key))return;
    let text;try{text=emitRepairBranch(wires,branch.text,rename);}catch{return;}
    seen.add(key);agenda.push({wires,text,edits:[...branch.edits,edit],cost:branch.cost+cost});
  }
  function add(branch,wireId,role,value,kind,equivalent,reason,cost=1){
    const wires=structuredClone(branch.wires),wire=wires.find(w=>w.id.$ref===wireId),before=wire[role];
    if(stableKey(before)===stableKey(value))return;
    if(role==='concept'||role==='agent')wire[role]=value;else literalFor(wires,wire,role,value);
    enqueue(branch,wires,{kind,wire:wireId,role,before:display(before),after:display(value),equivalent,reason},cost);
  }
  function renameRole(branch,wireId,from,to){
    const wires=structuredClone(branch.wires),wire=wires.find(w=>w.id.$ref===wireId);if(own(wire,to))return;
    wire[to]=wire[from];delete wire[from];
    enqueue(branch,wires,{kind:'role-spelling-candidate',wire:wireId,role:to,before:from,after:to,equivalent:false,reason:'An unknown role resembles a declared task argument; confirm the role while preserving its exact value'},4+distance(from,to,2),{wire:wireId,from,to});
  }
  while(agenda.length){
    agenda.sort((a,b)=>a.cost-b.cost||a.edits.length-b.edits.length||a.text.localeCompare(b.text));
    const branch=agenda.shift();examined++;
    let view=null;
    if(checkSemanticGoal(branch.text).ok){
      try{
        const controls=compileControls(branch.text,contextText);view=createFreshnessView(state,controls,{clock,startedAt:clock()});
        if(branch.edits.length){
          if(probes>=bounds.maxProbes){complete=false;break;}
          const probe=probeInterpretation({catalogText,preparedCatalog,requestText:branch.text,contextText,domainContextText,clock,availability});probes++;
          // A recognizable corrected task can still need a value. Keep it so the
          // user may confirm the meaning before the next typed slot question.
          const missingSlot=probe.status==='needs_input'&&probe.issue?.kind==='missing_role';
          if(missingSlot||!['invalid_input','no_capability','needs_input'].includes(probe.status)){
            candidates.push({...branch,equivalent:branch.edits.every(e=>e.equivalent),probe,cnl:renderGoalCnl(branch.text,{catalog,metadata})});
            if(candidates.length>=bounds.maxCandidates){complete=false;break;}
          }
        }
      }catch{}
    }
    if(branch.edits.length>=bounds.maxEdits)continue;
    for(const wire of branch.wires){
      const kind=wire.type==='semantic-goal.task'?'task':wire.type==='semantic-goal.query'?'query':null;if(!kind)continue;
      const table=kind==='task'?catalog.intents:catalog.facts;
      for(const alias of metadata.aliases)if(alias.kind===kind&&alias.from===wire.concept)add(branch,wire.id.$ref,'concept',alias.to,'declared-alias',alias.equivalent,alias.reason,alias.equivalent?1:3);
      if(typeof wire.concept==='string'&&!table.has(wire.concept)){
        for(const name of table.keys()){if(vocabulary++>=bounds.maxVocabulary){complete=false;break;}const edits=distance(wire.concept,name,2);if(wire.concept!==name&&edits<=2)add(branch,wire.id.$ref,'concept',name,'spelling-candidate',false,'Name resembles a declared '+kind+' concept; similarity is not equivalence',4+edits);}
      }
      if(kind==='task'&&table.has(wire.concept)){
        const intent=table.get(wire.concept);
        for(const from of Object.keys(wire).filter(key=>!['id','type'].includes(key)&&!semanticGoalSchema.order.includes(key)))for(const to of variables(intent.wants))if(!own(wire,to)&&roleCanBeProposed(from,to,intent))renameRole(branch,wire.id.$ref,from,to);
        if(wire.agent===undefined)add(branch,wire.id.$ref,'agent','assistant','missing-agent',false,'Confirm that this task is addressed to the assistant',2);
        if(view)for(const slot of metadata.slots.filter(s=>s.fromConcept&&s.concept===wire.concept&&!own(wire,s.role))){
          const pattern={concept:slot.fromConcept,polarity:'positive'},values=new Map();
          for(const record of view.candidates(pattern))if(matchRecord(pattern,record.fact,new Map())){
            const value=record.fact[slot.fromRole];if(value!==undefined&&matchesDatatype(value,slot.datatype,catalog.types))values.set(stableKey(value),{value,id:record.id});
          }
          for(const item of values.values())add(branch,wire.id.$ref,slot.role,item.value,'context-slot',false,'Use '+slot.label+' from confirmed '+slot.fromConcept+' evidence '+item.id,3);
        }
      }
      if(kind==='query'&&table.has(wire.concept)&&view)for(const item of queryChoices(wire,branch.text,catalog,state,view))add(branch,wire.id.$ref,item.role,item.value,'query-choice',false,'Constrain the original query to a value supported by '+item.support,2);
    }
  }
  candidates.sort((a,b)=>Number(!['planned','supported'].includes(a.probe.status))-Number(!['planned','supported'].includes(b.probe.status))||a.cost-b.cost||a.text.localeCompare(b.text));
  const reason=candidates.length?'Declared or bounded nearby interpretations':'No validated nearby interpretation under the current declarations';
  return {candidates,complete,examined,probes,reason,text:report(candidates,complete,examined,probes,reason)};
}

/** Validate the structural relation again when loading a stored proposal. */
export function validateInterpretationRelation(originalText,candidateText,{catalog,metadata}){
  const originalCheck=checkSemanticGoal(originalText),candidateCheck=checkSemanticGoal(candidateText);
  const acceptable=check=>check.ok||check.findings.length>0&&check.findings.every(f=>structuralRepairCodes.has(f.code));
  if(!acceptable(originalCheck)||!acceptable(candidateCheck))throw Error('Stored interpretation requires valid semantic-goal circuits or accounted role-name/order repairs');
  const originals=parseSop(originalText).wires,candidates=parseSop(candidateText).wires,byId=new Map(candidates.map(w=>[w.id.$ref,w]));
  const lex=(check,id,key)=>check.wires.find(w=>w.id===id)?.slots.filter(s=>s.key===key).map(s=>({kind:s.kind,value:s.value}));
  // The unmodified effective input can still be awaiting a structural choice.
  if(stableKey(originalCheck.wires.map(w=>({id:w.id,type:w.type,slots:w.slots})))===stableKey(candidateCheck.wires.map(w=>({id:w.id,type:w.type,slots:w.slots}))))return {equivalent:true};
  if(!candidateCheck.ok&&candidateCheck.findings.some(f=>f.code!=='key-order'))throw Error('A stored proposed repair must account for every structural error');
  let equivalent=true;
  function conceptChange(before,after,kind){
    const visited=new Set([before+'|true']),agenda=[{value:before,equivalent:true}];
    while(agenda.length&&visited.size<=1000){const node=agenda.shift();for(const alias of metadata.aliases.filter(a=>a.kind===kind&&a.from===node.value)){const eq=alias.equivalent&&node.equivalent;if(alias.to===after)return {allowed:true,equivalent:eq};const key=alias.to+'|'+eq;if(!visited.has(key)){visited.add(key);agenda.push({value:alias.to,equivalent:eq});}}}
    const table=kind==='task'?catalog.intents:catalog.facts;
    return {allowed:!table.has(before)&&table.has(after)&&distance(before,after,2)<=2,equivalent:false};
  }
  const valueChanges=new Set(),oldCarriers=new Set(),newCarriers=new Set(),roleRenames=new Map();
  function literal(value,wires){
    const used=new Set();if(!isRef(value))return {handled:true,value:unboxData(value),used};
    try{const result=decodeValueReference(value,wires,{used});return {...result,value:unboxData(result.value),used};}catch{return {handled:false,used};}
  }
  function allowValue(before,after,key){
    const old=literal(before?.[key],originals),next=literal(after[key],candidates);
    if(!next.handled)return false;
    valueChanges.add(after.id.$ref+'|'+key);for(const id of old.used)oldCarriers.add(id);for(const id of next.used)newCarriers.add(id);return true;
  }
  for(const before of originals){
    const after=byId.get(before.id.$ref);if(!after||before.type!==after.type)continue;
    if(before.type==='semantic-goal.task'){
      const intent=catalog.intents.get(after.concept),used=variables(intent?.wants),renamed=new Map();
      for(const from of Object.keys(before).filter(k=>!['id','type'].includes(k)&&!semanticGoalSchema.order.includes(k))){
        const options=[...used].filter(to=>!own(before,to)&&own(after,to)&&!renamed.has(to)&&roleCanBeProposed(from,to,intent)&&stableKey(lex(originalCheck,before.id.$ref,from))===stableKey(lex(candidateCheck,after.id.$ref,to)));
        if(!own(after,from)&&options.length===1){renamed.set(options[0],from);roleRenames.set(before.id.$ref+'|'+from,options[0]);}
      }
      for(const key of used){
        if(!own(before,key)||!own(after,key)||stableKey(lex(originalCheck,before.id.$ref,key))===stableKey(lex(candidateCheck,after.id.$ref,key)))continue;
        const prior=lex(originalCheck,before.id.$ref,key),isHole=prior?.length===1&&prior[0].kind==='atom'&&prior[0].value==='asked';
        const slot=metadata.slots.find(s=>s.concept===after.concept&&s.role===key),old=literal(before[key],originals),next=literal(after[key],candidates);
        if(slot&&next.handled&&((isHole&&validateInputRepair(undefined,next.value,slot.datatype,catalog.types))||old.handled&&validateInputRepair(old.value,next.value,slot.datatype,catalog.types)))allowValue(before,after,key);
      }
    }
    for(const key of Object.keys(after).filter(k=>!own(before,k))){
      if(before.type==='semantic-goal.task'&&variables(catalog.intents.get(after.concept)?.wants).has(key)||before.type==='semantic-goal.query'&&catalog.queryBindings.get(after.concept)===(catalog.queryRoles.get(after.concept+'|'+key)??key))allowValue(undefined,after,key);
    }
    for(const key of Object.keys(before)){
      const prior=lex(originalCheck,before.id.$ref,key);
      if(before.type==='semantic-goal.query'&&prior?.length===1&&prior[0].kind==='atom'&&prior[0].value==='asked'&&catalog.queryBindings.get(after.concept)===(catalog.queryRoles.get(after.concept+'|'+key)??key)&&stableKey(prior)!==stableKey(lex(candidateCheck,after.id.$ref,key)))allowValue(before,after,key);
    }
  }
  // A carrier shared by an unchanged argument remains protected. Replacing one
  // literal input cannot erase or rewrite data used by another original role.
  const protectedCarriers=new Set(),oldById=new Map(originals.map(w=>[w.id.$ref,w]));
  function protect(value){for(const item of many(value))if(isRef(item)&&oldCarriers.has(item.$ref)&&!protectedCarriers.has(item.$ref)){protectedCarriers.add(item.$ref);const row=oldById.get(item.$ref);if(row)for(const [key,v]of Object.entries(row))if(key!=='id')protect(v);}}
  for(const row of originals)if(!oldCarriers.has(row.id.$ref))for(const [key,value]of Object.entries(row))if(key!=='id'&&!valueChanges.has(row.id.$ref+'|'+key))protect(value);
  for(const before of originals){
    if(oldCarriers.has(before.id.$ref)&&!protectedCarriers.has(before.id.$ref))continue;
    const after=byId.get(before.id.$ref);if(!after||before.type!==after.type)throw Error('A stored repair removed or changed an original wire kind');
    for(const key of Object.keys(before).filter(k=>!['id','type'].includes(k))){
      if(stableKey(lex(originalCheck,before.id.$ref,key))===stableKey(lex(candidateCheck,after.id.$ref,key)))continue;
      if(roleRenames.has(before.id.$ref+'|'+key)){equivalent=false;continue;}
      if(valueChanges.has(before.id.$ref+'|'+key)){equivalent=false;continue;}
      if(key==='concept'&&['semantic-goal.task','semantic-goal.query'].includes(before.type)){const allowed=conceptChange(before.concept,after.concept,before.type.endsWith('.task')?'task':'query');if(allowed.allowed){equivalent&&=allowed.equivalent;continue;}}
      throw Error('A stored repair changed an existing constraint or value: @'+before.id.$ref+'.'+key);
    }
    for(const key of Object.keys(after).filter(k=>!own(before,k))){
      if(before.type==='semantic-goal.task'&&key==='agent'&&after[key]==='assistant'||valueChanges.has(before.id.$ref+'|'+key)||[...roleRenames].some(([from,to])=>from.startsWith(before.id.$ref+'|')&&to===key)){equivalent=false;continue;}
      throw Error('A stored repair added an undeclared interpretation role: @'+before.id.$ref+'.'+key);
    }
  }
  for(const after of candidates)if(!oldById.has(after.id.$ref)&&!newCarriers.has(after.id.$ref))throw Error('A stored repair added a wire outside a confirmed literal value');
  return {equivalent};
}

function report(candidates,complete,examined,probes,reason){
  const rows=[{id:ref('interpretation'),type:'interpretation.report',complete,examined,probes,candidates:candidates.length,reason}];
  candidates.forEach((c,index)=>{const id='candidate_'+(index+1);rows.push({id:ref(id),type:'interpretation.candidate',order:index+1,equivalent:c.equivalent,cost:c.cost,probe:c.probe.status,cnl:c.cnl,circuit:c.text});c.edits.forEach((edit,at)=>rows.push({id:ref(id+'_edit_'+(at+1)),type:'interpretation.edit',candidate:ref(id),order:at+1,...edit}));});
  return serializeCircuit(rows);
}
