/** Compile ordinary tool descriptions into the same public SOP contracts/bindings used by v6. */
import {serializeCircuit} from '../../lib/sop.mjs';
import {loadCatalog,schemasText} from '../../lib/contracts.mjs';
import {createBoundInvoker,inspectToolBindings} from '../tool-bindings.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {parseObservation} from '../../lib/observations.mjs';
import {data,stableKey,unboxData} from '../../lib/terms.mjs';

const ref=id=>({$ref:id}),variable=name=>({$var:name}),safe=name=>name.replaceAll(/[^A-Za-z0-9_]/g,'_');
const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([key,type])=>[key,{type:type.replace(/\?$/,''),required:!type.endsWith('?')}]))});
export const defaultToolSchemas={
 'default.capability':shape({name:'string',family:'string',kind:'string',description:'string',semantics:'string',limits:'string',prerequisites:'number',inputType:'string'}),
 'default.dependency':shape({tool:'string',provider:'string',as:'string',allowPartial:'boolean'}),
 'default.verification':shape({name:'string',status:'string',calls:'number',expected:'string',detail:'string'}),
 'default.summary':shape({tools:'number',passed:'number',failed:'number',calls:'number'}),
 'thinking.session':shape({format:'number',name:'string',sequence:'number',dialogue:'string',workspace:'string',jobs:'ref',lastJob:'string?'}),
 'thinking.slice':shape({task:'string',order:'number',status:'string',goalEstablished:'boolean',elapsedMs:'number',calls:'number',detail:'string'}),
};

export function buildToolCatalog(definitions){
 if(!Array.isArray(definitions)||!definitions.length)throw Error('Tool definitions must be a nonempty list');
 const names=new Map(),ids=new Set();for(const def of definitions){if(!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(def.name)||names.has(def.name)||ids.has(safe(def.name))||typeof def.run!=='function')throw Error('Invalid or duplicate tool '+def.name);names.set(def.name,def);ids.add(safe(def.name));}
 const rows=[],bindings=[],interpretation=[],knowledge=[],manifest=[];
 const row=(id,type,fields={})=>rows.push({id:ref(id),type,...fields});
 const bind=(id,type,fields={})=>bindings.push({id:ref(id),type,...fields});
 row('record','type.spec',{name:'Record',kind:'record',closed:false});
 for(const [name,item]of [['Records','Record'],['Strings','string'],['Numbers','number'],['Integers','integer']])row(safe(name),'type.spec',{name,kind:'list',item,minimum:0,maximum:100000});
 for(const [name,values]of [['CognitionStatus',['ok','partial','invalid','not-found']],['EpistemicStatus',['entailed','hypothesis','candidate','observed','summary']]]){row(safe(name),'type.spec',{name,kind:'scalar',base:'string'});values.forEach((value,index)=>row(safe(name)+'_'+index,'type.enum',{of:ref(safe(name)),value}));}
 row('result','fact.spec',{concept:'cognition-result',mode:'receipt'});
 const outputFields={status:'CognitionStatus',complete:'boolean',usable:'boolean',epistemic:'EpistemicStatus',value:'Record',evidence:'Records',summary:'string'};
 for(const [role,datatype]of Object.entries({tool:'string',input:'Record',...outputFields}))row('result_'+role,'fact.slot',{fact:ref('result'),role,datatype,required:true});
 for(const [semantic,field]of [['name','tool'],['topic','input'],['theme','value'],['property','status'],['manner','summary']])row('result_query_'+semantic,'query.role',{concept:'cognition-result',semantic,field});
 row('result_binding','query.binding',{concept:'cognition-result',role:'value'});
 row('capability','fact.spec',{concept:'cognitive-capability',mode:'state'});
 for(const [role,datatype]of Object.entries({name:'string',family:'string',kind:'string',description:'string',semantics:'string',limits:'string',prerequisites:'integer'}))row('capability_'+role,'fact.slot',{fact:ref('capability'),role,datatype,required:true});
 row('capability_key','fact.key',{fact:ref('capability'),role:'name',order:1});
 for(const [semantic,field]of [['name','name'],['topic','family'],['property','kind'],['theme','description']])row('capability_query_'+semantic,'query.role',{concept:'cognitive-capability',semantic,field});
 row('capability_binding','query.binding',{concept:'cognitive-capability',role:'name'});
 row('workspace_version','fact.spec',{concept:'conversation-revision',mode:'state'});
 row('workspace_version_scope','fact.slot',{fact:ref('workspace_version'),role:'scope',datatype:'string',required:true});
 row('workspace_version_number','fact.slot',{fact:ref('workspace_version'),role:'revision',datatype:'integer',required:true});
 row('workspace_version_key','fact.key',{fact:ref('workspace_version'),role:'scope',order:1});
 interpretation.push({id:ref('workspace_version_memory'),type:'dialogue.memory',concept:'conversation-revision',scope:'session'});
 const declaredEffects=new Map();
 for(const def of definitions)for(const effect of def.observedFacts??[]){
  const previous=declaredEffects.get(effect.concept);
  const signature=JSON.stringify({fields:effect.fields,mode:effect.mode,keys:effect.keys,memory:effect.memory});
  if(previous&&previous!==signature)throw Error('Conflicting tool effect schema '+effect.concept);
  if(previous)continue;
  declaredEffects.set(effect.concept,signature);
  const id='effect_'+safe(effect.concept);
  row(id,'fact.spec',{concept:effect.concept,mode:effect.mode??'receipt'});
  if(effect.memory)interpretation.push({id:ref(id+'_memory'),type:'dialogue.memory',concept:effect.concept,scope:effect.memory});
  for(const [role,datatype]of Object.entries(effect.fields))row(id+'_'+safe(role),'fact.slot',{
   fact:ref(id),role,datatype:datatype.replace(/\?$/u,''),required:!datatype.endsWith('?')});
  for(const [order,role]of (effect.keys??[]).entries())row(id+'_key_'+order,'fact.key',{fact:ref(id),role,order:order+1});
 }
 for(const [at,def]of definitions.entries()){
  const id='tool_'+safe(def.name),inputType='Input_'+safe(def.name),kind=def.kind??'pure',deps=def.dependencies??[];
  const parameterOnly=def.parameterOnly===true;
  if(!['pure','read','write'].includes(kind)||!Array.isArray(def.inputFields))throw Error('Invalid contract '+def.name);
  if(parameterOnly&&(def.resultMode!=='sop'||!def.nativeParameters||def.inputFields.length||
     !def.parameters?.length||def.parameters.some(port=>port.required===false)||deps.length||def.prerequisites?.length||def.observedFacts?.some(effect=>effect.inputRole)))
   throw Error('Parameter-only tools require separate typed ports and SOP effects '+def.name);
  row(id+'_input_type','type.spec',{name:inputType,kind:'record',closed:false});
  for(const field of parameterOnly?def.parameters:def.inputFields)row(id+'_field_'+safe(field.name),'type.field',{of:ref(id+'_input_type'),name:field.name,datatype:field.datatype,required:field.required!==false,...(field.description?{description:field.description}:{})});
  row(id,'tool.spec',{name:def.name,handler:def.name,kind,cost:def.cost??1,retries:0,idempotent:kind!=='write'||def.idempotent!==false,description:def.description});
  if(!parameterOnly)row(id+'_input','tool.param',{tool:ref(id),name:'input',variable:variable('input'),datatype:inputType,required:true});
  const inputParameters=new Set(['input',...(parameterOnly?Object.keys(outputFields):[])]);
  for(const parameter of def.parameters??[]){
   if(!/^[A-Za-z][A-Za-z0-9_]*$/u.test(parameter.name)||inputParameters.has(parameter.name))throw Error('Invalid contract parameter '+def.name);
   inputParameters.add(parameter.name);
   row(id+'_parameter_'+parameter.name,'tool.param',{tool:ref(id),name:parameter.name,variable:variable(parameter.name),
    datatype:parameter.datatype,required:true});
  }
  for(const [index,dep]of deps.entries()){
   if(!names.has(dep.tool)||typeof dep.as!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(dep.as))throw Error('Undeclared dependency '+def.name+' -> '+dep.tool);
   const port='evidence_'+dep.as,pattern=id+'_need_pattern_'+index;
   row(id+'_'+port,'tool.param',{tool:ref(id),name:port,variable:variable(port),datatype:'Record',required:true});
   row(pattern,'kb.pattern',{concept:'cognition-result',tool:dep.tool,input:variable('input'),usable:true,...(!dep.allowPartial?{complete:true,status:'ok'}:{}),value:variable(port)});
   row(id+'_need_'+index,'tool.need',{tool:ref(id),order:index+1,pattern:ref(pattern)});
   manifest.push({id:ref('dependency_'+at+'_'+index),type:'default.dependency',tool:def.name,provider:dep.tool,as:dep.as,allowPartial:dep.allowPartial===true});
  }
  const typedNeeds=def.prerequisites??[];
  for(const [index,need]of typedNeeds.entries()){
   const roles=Object.entries(need.parameters??{});
   if(!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(need.as)||typeof need.concept!=='string'||
      typeof need.inputRole!=='string'||typeof need.valueRole!=='string'||need.inputRole===need.valueRole||
      roles.some(([role,parameter])=>role===need.inputRole||role===need.valueRole||!inputParameters.has(parameter)))
    throw Error('Invalid typed prerequisite '+def.name);
   const port='evidence_'+need.as, pattern=id+'_typed_need_'+index;
   row(id+'_'+port,'tool.param',{tool:ref(id),name:port,variable:variable(port),datatype:'Record',required:true});
   row(pattern,'kb.pattern',{concept:need.concept,
    ...Object.fromEntries(roles.map(([role,name])=>[role,variable(name)])),
    [need.inputRole]:variable('input'),[need.valueRole]:variable(port)});
   row(pattern+'_uses','tool.need',{tool:ref(id),order:deps.length+index+1,pattern:ref(pattern)});
  }
  const parameterNeeds=def.parameterNeeds??[];
  if(parameterNeeds.length&&!def.nativeParameters)throw Error('Native parameter requirements need typed ports '+def.name);
  for(const [index,need] of parameterNeeds.entries()){
   const roles=Object.entries(need.parameters??{});
   const constants=Object.entries(need.constants??{});
   if(typeof need.concept!=='string'||!need.concept||!roles.length||roles.some(([role,name])=>
     !inputParameters.has(name)||role==='concept'||role==='polarity'||Object.hasOwn(need.constants??{},role))||
     constants.some(([role,value])=>['id','type','concept','polarity'].includes(role)||
       !['string','number','boolean'].includes(typeof value)))
    throw Error('Invalid native parameter requirement '+def.name);
   const pattern=id+'_parameter_need_'+index;
   row(pattern,'kb.pattern',{concept:need.concept,...need.constants,...Object.fromEntries(roles.map(([role,name])=>[role,variable(name)]))});
   row(pattern+'_uses','tool.need',{tool:ref(id),order:deps.length+typedNeeds.length+index+1,pattern:ref(pattern)});
  }
  const direct=def.resultMode==='sop';
  const workspaceTool=def.family.startsWith('conversation-');
  if(workspaceTool&&kind==='read'){
   row(id+'_revision_local','tool.local',{tool:ref(id),variable:variable('workspace_revision'),datatype:'integer'});
   row(id+'_revision_need_pattern','kb.pattern',{concept:'conversation-revision',scope:'main',revision:variable('workspace_revision')});
   row(id+'_revision_need','tool.need',{tool:ref(id),order:deps.length+typedNeeds.length+parameterNeeds.length+1,pattern:ref(id+'_revision_need_pattern')});
  }
  if(workspaceTool&&kind==='write')row(id+'_revision_output','tool.output',{tool:ref(id),name:'workspaceRevision',variable:variable('workspace_revision'),datatype:'integer'});
  for(const [field,datatype]of Object.entries(outputFields))if(!['status','complete','usable'].includes(field))row(id+'_output_'+field,'tool.output',{tool:ref(id),name:field,variable:variable(field),datatype});
  const nativeOutputs=new Set();
  for(const output of def.outputs??[]){
   if(Object.hasOwn(outputFields,output.name)||!/^[A-Za-z][A-Za-z0-9_]*$/u.test(output.name)||inputParameters.has(output.name)||nativeOutputs.has(output.name))
    throw Error('Invalid native output port '+def.name);
   nativeOutputs.add(output.name);
   row(id+'_native_output_'+output.name,'tool.output',{tool:ref(id),name:output.name,
    variable:variable(output.name),datatype:output.datatype});
  }
  if(parameterOnly)row(id+'_output_input','tool.output',{tool:ref(id),name:'input',variable:variable('input'),datatype:inputType});
  const observationBase={concept:'cognition-result',tool:def.name,input:variable('input'),epistemic:variable('epistemic'),value:variable('value'),evidence:variable('evidence'),summary:variable('summary')};
  for(const status of ['ok','partial','invalid','not-found']){
   const tag=safe(status),usable=['ok','partial'].includes(status),complete=status==='ok',pattern=id+'_result_'+tag,outcome=id+'_outcome_'+tag;
   row(pattern,'kb.pattern',{...observationBase,status,complete,usable});
   if(status==='ok'&&!parameterOnly)row(id+'_provide','tool.provide',{tool:ref(id),pattern:ref(pattern)});
   // Partial facts remain inspectable and may feed an explicit progress renderer.
   // They do not satisfy a complete-result goal.
   row(outcome,'tool.outcome',{tool:ref(id),name:status,action:usable||status==='not-found'&&def.continueOnMiss===true&&kind==='read'?'continue':'stop',applied:kind==='write'&&status==='ok'?'yes':'none'});
   row(id+'_observe_'+tag,'tool.observe',{outcome:ref(outcome),pattern:ref(pattern),required:true});
   for(const [index,effect]of (def.observedFacts??[]).entries()){
    if(!direct||!(effect.outcomes??['ok']).includes(status))continue;
    const observed=id+'_effect_'+tag+'_'+index;
    if(parameterOnly&&Object.values(effect.parameters??{}).some(name=>!def.parameters.some(port=>port.name===name)))
     throw Error('An effect refers to an undeclared native input '+def.name);
    if(Object.values(effect.outputs??{}).some(name=>!nativeOutputs.has(name)))
     throw Error('An effect refers to an undeclared native output '+def.name);
    row(observed,'kb.pattern',{concept:effect.concept,...effect.constants,...Object.fromEntries(
     Object.entries({...effect.parameters,...effect.outputs}).map(([role,name])=>[role,variable(name)])),
     ...(effect.inputRole&&{[effect.inputRole]:variable('input')})});
    row(observed+'_observe','tool.observe',{outcome:ref(outcome),pattern:ref(observed),required:effect.required===true});
    if(status==='ok'&&effect.provide!==false)row(observed+'_provide','tool.provide',{tool:ref(id),pattern:ref(observed)});
   }
   if(workspaceTool&&kind==='write'&&status==='ok'){
    row(id+'_revision_result','kb.pattern',{concept:'conversation-revision',scope:'main',revision:variable('workspace_revision')});
    row(id+'_observe_revision','tool.observe',{outcome:ref(outcome),pattern:ref(id+'_revision_result'),required:true});
    for(const observed of definitions.filter(d=>(d.kind??'pure')==='read'&&d.family.startsWith('conversation-'))){
     const suffix=safe(observed.name);row(id+'_stale_'+suffix,'kb.pattern',{concept:'cognition-result',tool:observed.name});
     row(id+'_invalidate_'+suffix,'tool.invalidate',{outcome:ref(outcome),pattern:ref(id+'_stale_'+suffix)});
    }
   }
  }
  if(!parameterOnly){
   row(id+'_intent','goal.intent',{concept:def.name,description:def.description});
   row(id+'_wanted','kb.pattern',{concept:'cognition-result',tool:def.name,input:variable('theme'),status:'ok',complete:true});
   row(id+'_want','goal.want',{intent:ref(id+'_intent'),order:1,pattern:ref(id+'_wanted')});
  }
  const binding='binding_'+safe(def.name);
  bind(binding,'binding.spec',{tool:def.name,target:def.name,transport:'function',result:direct?'sop':'project',description:'Native input and confirmed prerequisite values are passed to the registered implementation.'});
  bind(binding+'_args','binding.arg',{binding:ref(binding),order:1,source:'arguments'});
  bind(binding+'_operation','binding.arg',{binding:ref(binding),order:2,source:'operation'});
  bind(binding+'_signal','binding.arg',{binding:ref(binding),order:3,source:'signal'});
  if(!direct)for(const status of ['ok','partial','invalid','not-found']){
   const outcome=binding+'_'+safe(status),fact=outcome+'_fact';
   bind(outcome,'binding.outcome',{binding:ref(binding),name:status,source:'return',path:'/status',equals:status});
   bind(fact,'binding.fact',{outcome:ref(outcome),concept:'cognition-result'});
   bind(fact+'_tool','binding.field',{fact:ref(fact),role:'tool',source:'literal',value:def.name});
   bind(fact+'_input','binding.field',{fact:ref(fact),role:'input',source:'argument',name:'input'});
   for(const field of Object.keys(outputFields))bind(fact+'_'+field,'binding.field',{fact:ref(fact),role:field,source:'result',path:'/'+field});
   if(workspaceTool&&kind==='write'&&status==='ok'){
    bind(fact+'_revision','binding.fact',{outcome:ref(outcome),concept:'conversation-revision'});
    bind(fact+'_revision_scope','binding.field',{fact:ref(fact+'_revision'),role:'scope',source:'literal',value:'main'});
    bind(fact+'_revision_value','binding.field',{fact:ref(fact+'_revision'),role:'revision',source:'result',path:'/value/revision'});
   }
  }
  if(!parameterOnly)interpretation.push({id:ref(id+'_cnl'),type:'cnl.intent',concept:def.name,verb:def.cnl??def.name.replaceAll(/[.-]/g,' ')},{id:ref(id+'_cnl_input'),type:'cnl.role',concept:def.name,role:'theme',label:'problem'},{id:ref(id+'_slot'),type:'interpretation.slot',concept:def.name,role:'theme',datatype:inputType,label:'structured problem data'});
  const fact={name:def.name,family:def.family,kind,description:def.description,semantics:String(def.semantics??def.description),limits:String(def.limits??'Finite input; bounded computation.'),prerequisites:deps.length+typedNeeds.length+parameterNeeds.length};
  knowledge.push({id:ref('capability_'+at),type:'kb.fact',concept:'cognitive-capability',...fact});
  for(const [index,premise]of (def.catalogFacts??[]).entries()){
   if(typeof premise.concept!=='string'||!def.observedFacts?.some(effect=>effect.concept===premise.concept&&effect.outcomes?.length===0&&effect.provide===false)||
      Object.entries(premise).some(([role,value])=>['id','type'].includes(role)||!['string','number','boolean'].includes(typeof value)))
    throw Error('Invalid static tool capability fact '+def.name);
   knowledge.push({id:ref(id+'_static_fact_'+index),type:'kb.fact',...premise});
  }
  manifest.push({id:ref('definition_'+at),type:'default.capability',...fact,inputType});
 }
 const catalogText=serializeCircuit(rows),bindingText=serializeCircuit(bindings);
 return {catalogText,bindingText,interpretationText:serializeCircuit(interpretation),knowledgeText:serializeCircuit(knowledge),manifestText:serializeCircuit(manifest),schemaText:schemasText(defaultToolSchemas,'default_schema_')};
}

export function registerToolDefinitions(definitions,{compiled=buildToolCatalog(definitions),context={},onCall}={}){
 const catalog=loadCatalog(compiled.catalogText),functions=Object.create(null),calls=[];
 const unavailable=new Map(definitions.filter(def=>typeof def.unavailableReason==='string').map(def=>[def.name,def.unavailableReason]));
 for(const def of definitions.filter(def=>!unavailable.has(def.name)))functions[def.name]=async(params,operationId,signal)=>{
  const evidence=Object.fromEntries([...(def.dependencies??[]),...(def.prerequisites??[])].map(dep=>[dep.as,structuredClone(params['evidence_'+dep.as])]));
  const input=def.parameterOnly===true?Object.fromEntries(def.parameters.map(({name})=>[name,params[name]])):params.input;
  const call={tool:def.name,input:structuredClone(input),operationId};calls.push(call);if(onCall)await onCall(structuredClone(call));
  const result=await def.run(structuredClone(input),{...context,evidence,operationId,signal,catalog,toolName:def.name,...(def.nativeParameters===true&&{parameters:structuredClone(params)})});
  if(def.resultMode==='sop'){
   if(def.parameterOnly===true){
    const observation=parseObservation(result,{tool:def.name,operation:operationId,catalog});
    const receipts=observation.facts.filter(fact=>fact.concept==='cognition-result');
    if(receipts.length!==1||receipts[0].tool!==def.name||stableKey(unboxData(receipts[0].input))!==stableKey(input))
     throw Error('The tool receipt does not match its declared argument values');
   }
   return result;
  }
  if(!result||!['ok','partial','invalid','not-found'].includes(result.status)||result.complete!==(result.status==='ok')||!['entailed','hypothesis','candidate','observed','summary'].includes(result.epistemic)||!result.value||typeof result.value!=='object'||Array.isArray(result.value)||!Array.isArray(result.evidence)||typeof result.summary!=='string')throw Error('Tool '+def.name+' returned an invalid reasoning envelope');
  return {...result,usable:['ok','partial'].includes(result.status)};
 };
 const invoke=createBoundInvoker({catalog,bindingText:compiled.bindingText,functions,unavailableReasons:unavailable});
 return {catalog,invoke,calls,inspection:inspectToolBindings({catalog,bindingText:compiled.bindingText,functions}),...compiled,domainContextText:compiled.knowledgeText+workspaceRevisionText(context.workspace)};
}

export function workspaceRevisionText(workspace){return workspace?serializeCircuit([{id:ref('conversation_version'),type:'kb.fact',concept:'conversation-revision',scope:'main',revision:workspace.revision}]):'';}

export function cognitiveRequest(tool,input,{preferences=[]}={}){
 const writer=createValueWriter('problem'),root={id:ref('task'),type:'semantic-goal.task',concept:tool,agent:'assistant',theme:writer.lower('theme',input)},extra=[];
 for(const [index,p]of preferences.entries()){const id='preference_'+index,wire={id:ref(id),type:'semantic-goal.preference',concept:p.concept,property:p.property,...(typeof p.value==='number'&&Number.isSafeInteger(p.value)?{quantity:p.value}:{theme:writer.lower('theme',p.value)}),...(p.unit?{unit:p.unit}:{})};extra.push(wire);}
 if(extra.length)root.given=extra.map(w=>w.id);
 return emitSemantic([root,...writer.wires,...extra]);
}

export function cognitiveResult(run,tool){
 const fact=(run.facts??[]).findLast(f=>f.concept==='cognition-result'&&f.tool===tool);
 return fact?Object.fromEntries(Object.entries(fact).map(([key,value])=>[key,unboxData(value)])):null;
}
