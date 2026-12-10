import {runAgent} from '../lib/engine.mjs';
import {createSimulation} from '../lib/simulation.mjs';
import {createWorkspaceSimulation,workspaceWorldCircuit} from '../lib/workspace-simulation.mjs';
import {createDeploymentSimulation,deploymentWorldCircuit} from '../lib/deployment-simulation.mjs';
import {createKnowledgeSimulation,KNOWLEDGE_TIME} from '../knowledge/knowledge-simulation.mjs';
import {parseSop,serializeCircuit,serializeWire} from '../lib/sop.mjs';
import {createValueWriter,emitSemantic} from '../lib/values.mjs';
import {isVar,isRef,isData,data} from '../lib/terms.mjs';

const $=id=>document.getElementById(id);
const ui={scenario:$('scenario'),run:$('run'),request:$('request'),context:$('context'),state:$('state'),stateLabel:$('state-label'),events:$('events'),status:$('status'),stats:$('stats'),trace:$('trace'),finalState:$('final-state'),belief:$('belief'),effects:$('effects'),iterations:$('iterations'),assessments:$('assessments'),progress:$('progress'),preferences:$('preferences')};
const labels={solved:'Goal achieved',blocked:'No eligible continuation',budget:'Budget exhausted',needs_input:'Clarification required',no_capability:'No declared capability for this request',invalid_observation:'Observation rejected',needs_observation:'An observation is required to confirm the effect',tool_stopped:'Tool result stopped execution',invalid_input:'Invalid input',invalid_plan:'Invalid plan',tool_error:'Tool error',inconsistent_goal:'Goal conditions conflict',needs_model:'An effect model is required',needs_coverage:'Coverage evidence is missing',not_found:'The complete source search found no result',needs_store:'An external source must be configured',needs_persistence:'A durable log must be configured',needs_checkpoint:'The requested checkpoint is missing',persistence_conflict:'Conflict with the saved execution',persistence_error:'Persistence error',paused:'Execution paused according to preference',invalid_knowledge:'Incompatible knowledge'};
const states={supported:'Supported by facts',bound:'Value bound to the task',missing:'Missing',unbound:'Values still unbound',unexamined:'Not evaluated',completed:'Complete',ambiguous:'Ambiguous'};
const reasons={achieve_task:'Achieve the requested result',resolve_query:'Resolve an unknown value',reconcile:'Verify the result of an earlier operation',complete_query:'Complete the search of the declared source',retrieve_query:'Retrieve information from the external source',resume_call:'Resume an interrupted operation'};
const ref=id=>({$ref:id});
const filesystemWorld=snapshot=>serializeCircuit([...snapshot.directories.map((path,i)=>({id:ref('directory_'+i),type:'simulation.directory',path})),...snapshot.files.map((file,i)=>({id:ref('file_'+i),type:'simulation.file',...file}))]);
const domains=[
 {id:'deployment',label:'Conjunctive goals and global replanning',catalog:'../examples/global/catalog.sop',manifest:'../examples/global/scenarios.sop',fixtures:'../examples/global/',create:createDeploymentSimulation,world:deploymentWorldCircuit,stateLabel:'Current API and database state',load:scenario=>Promise.all([scenario.request,'context.sop','state.sop',scenario.events].map(file=>read('../examples/global/'+file)))},
 {id:'knowledge',label:'Freshness and exhaustive search',catalog:'../examples/knowledge/catalog.sop',manifest:'../examples/knowledge/scenarios.sop',fixtures:'../examples/knowledge/',create:createKnowledgeSimulation,clock:()=>KNOWLEDGE_TIME,world:snapshot=>emitSemantic(snapshot.items.map((fact,index)=>({id:ref('item_'+index),type:'semantic-goal.info',...fact}))),stateLabel:'Current contents of the inventory source',load:scenario=>Promise.all([scenario.request,'context.sop','state.sop',scenario.events].map(file=>read('../examples/knowledge/'+file))),timeHint:'Scenario time 2026-12-09T06:00:00Z'},
 {id:'workspace',label:'API resources and eligibility',catalog:'../examples/workspace/catalog.sop',manifest:'../examples/workspace/scenarios.sop',fixtures:'../examples/workspace/',create:createWorkspaceSimulation,world:workspaceWorldCircuit,stateLabel:'Current resource and account state'},
 {id:'files',label:'Files and commands',catalog:'../catalog/tools.sop',manifest:'../examples/scenarios.sop',fixtures:'../examples/',create:createSimulation,world:filesystemWorld,stateLabel:'Current virtual filesystem state'},
];
let cases=[],serial=0,loading=0;
async function read(relative){const response=await fetch(new URL(relative,import.meta.url));if(!response.ok)throw Error('Could not load '+relative+' ('+response.status+')');return response.text();}
function status(text,state=''){ui.status.textContent=text;ui.status.dataset.state=state;}
function clear(){for(const element of [ui.trace,ui.finalState,ui.belief,ui.effects,ui.stats,ui.progress,ui.preferences])element.textContent='';ui.iterations.replaceChildren();ui.assessments.replaceChildren();}
function section(parent,title,text,open=false){const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent=title;pre.textContent=text;details.open=open;details.append(summary,pre);parent.append(details);}
function element(tag,text,className){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;}
function badge(text,state){const node=element('span',text,'badge');if(state)node.dataset.state=state;return node;}
const count=(number,singular,plural)=>number+' '+(number===1?singular:plural);
function patternText(pattern,prefix='wanted'){
 const writer=createValueWriter(prefix+'_value'),variables=new Map();
 const term=value=>{
  if(isVar(value)){if(!variables.has(value.$var))variables.set(value.$var,prefix+'_v_'+(variables.size+1));return {$var:variables.get(value.$var)};}
  if(isData(value)||value===null)return writer.write(value);
  if(Array.isArray(value))return writer.write(data(value));
  return value;
 };
 return serializeWire({id:ref(prefix),type:'agent.pattern',...Object.fromEntries(Object.entries(pattern).map(([key,value])=>[key,term(value)]))})+'\n'+emitSemantic(writer.wires);
}
function valueLabel(value){if(isData(value))return 'Structured value. See SOP.';if(isVar(value))return '?'+value.$var;if(isRef(value))return '$'+value.$ref;if(value===null)return 'null';return value===''?'Empty string':String(value);}
function proofTree(node,assessment,domain){
 const list=element('ul',undefined,'proof-tree'),item=element('li');
 const selected=node.kind==='tool'&&node.call===assessment.selectedCall;
 if(selected)item.className='selected';
 const provider=domain.providers.get(node.provider),name=provider?.name??node.provider;
 const label=node.kind==='fact'?'Confirmed fact · '+node.fact:node.kind==='rule'?'Rule · '+name:node.kind==='conjunction'?'All conditions must be met together':node.kind==='requirement'?'Goal condition':'Tool · '+name;
 item.append(element('strong',label));
 if(selected)item.append(document.createTextNode(' '),badge('Selected for execution','supported'));
 const details=[];
 if(node.provider)details.push((node.kind==='tool'?'contract @':'rule @')+node.provider);
 if(node.call)details.push('call p'+assessment.iteration+'_'+node.call);
 if(node.cost!==undefined)details.push('cost '+node.cost);
 if(node.policies?.length)details.push('policies '+node.policies.map(id=>'@'+id).join(', '));
 if(details.length)item.append(element('p',details.join(' · '),'hint'));
 if(node.wanted)section(item,node.kind==='requirement'?'Requested condition':node.kind==='conjunction'?'First condition in the conjunction':'Fact supported by this provider',patternText(node.wanted));
 for(const child of node.children??[])item.append(proofTree(child,assessment,domain));
 list.append(item);return list;
}
function renderAssessments(result,domain){
 for(const assessment of result.assessments??[]){
  const objective=assessment.objective??{},article=element('article',undefined,'assessment');
  article.append(element('h3','Assessment '+(assessment.iteration+1)+' · belief revision '+assessment.beliefRevision));
  const selection=result.plans.find(plan=>plan.iteration===assessment.iteration);
  const summary=element('p',undefined,'hint');
  if(objective.ready)summary.append(badge('Goal supported','supported'));
  else if(assessment.status==='reconciling')summary.append(badge('Reconciliation'));
  if(objective.reason)summary.append(document.createTextNode((reasons[objective.reason]??objective.reason)+'. '));
  summary.append(document.createTextNode(selection?'Selected call '+selection.selected+'.':'No call selected.'));article.append(summary);
  const traces=objective.trace??[];
  if(traces.length){
   const scroll=element('div',undefined,'table-scroll'),table=element('table'),head=element('thead'),header=element('tr'),body=element('tbody');
   for(const name of ['Wire / obligation','Role','Concept','Status','Supporting facts'])header.append(element('th',name));head.append(header);table.append(head);
   for(const row of traces){
    const tr=element('tr'),identity=element('td'),role=element('td'),state=element('td');
    identity.append(element('code',(row.kind==='want'?'':'@')+row.source));
    if(row.parent)identity.append(element('small','from @'+row.parent+(row.relation?' · '+row.relation:'')));
    role.textContent=row.kind==='task'?(row.parent?'Subtask':'Root task'):row.kind==='query'?'Query':'Requested result';
    state.append(badge(states[row.state]??row.state,row.state));
    if(row.candidates!==undefined)state.append(element('small',count(row.candidates,'distinct value','distinct values')));
    if(Object.hasOwn(row,'value'))state.append(element('small','Value '+valueLabel(row.value)));
    tr.append(identity,role,element('td',row.concept),state,element('td',[...new Set(row.support??[])].join(', ')||'—'));body.append(tr);
   }
   table.append(body);scroll.append(table);article.append(scroll);
   const patterns=traces.filter(row=>row.pattern);
   if(patterns.length)section(article,'Evaluated conditions in SOP Lang',patterns.map((row,index)=>'# '+row.source+' · '+(states[row.state]??row.state)+'\n'+patternText(row.pattern,'condition_'+(index+1))).join('\n'));
  }else article.append(element('p',assessment.status==='reconciling'?'The loop checks the effect of the previous call before the task continues.':'This step evaluated no obligations.','hint'));
  if(assessment.proof){article.append(element('h4','Proof of the selected continuation'));article.append(proofTree(assessment.proof,assessment,domain));}
  ui.assessments.append(article);
 }
 if(!result.assessments?.length)ui.assessments.append(element('p','Execution stopped before evaluating any obligations.','hint'));
 ui.progress.textContent=result.progressText??'';
}
async function loadScenario(){
 const token=++loading,selected=cases.find(c=>c.key===ui.scenario.value);if(!selected)return;
 ui.run.disabled=true;clear();status('Loading the scenario.');
 try{
  const [request,context,state,events]=await (selected.domain.load?selected.domain.load(selected):Promise.all(['request','context','state','events'].map(name=>read(selected.domain.fixtures+selected.folder+'/'+name+'.sop'))));
  if(token!==loading)return;ui.request.value=request;ui.context.value=context;ui.state.value=state;ui.events.value=events;ui.stateLabel.textContent=selected.domain.stateLabel;
  status('Ready to run.');ui.stats.textContent=selected.domain.label+' · call budget '+selected.maxSteps+' · expected result for the original inputs '+selected.expected+'.'+(selected.domain.timeHint?' '+selected.domain.timeHint:'');ui.run.disabled=false;
 }catch(error){if(token===loading)status(error.message,'error');}
}
async function execute(){
 const selected=cases.find(c=>c.key===ui.scenario.value);if(!selected)return;
 ui.run.disabled=true;ui.scenario.disabled=true;clear();status('The loop is running.');
 try{
  const domain=selected.domain,simulation=domain.create({stateText:ui.state.value,eventsText:ui.events.value}),executionId='browser_'+(++serial);
  const result=await runAgent({catalogText:domain.catalogText,requestText:ui.request.value,contextText:ui.context.value,invoke:simulation.invoke,executionId,...(domain.clock?{clock:domain.clock}:{}),limits:{maxSteps:selected.maxSteps},onEvent:event=>{ui.trace.textContent+=serializeWire(event)+'\n';if(event.kind==='invoked')status('Call '+event.operation+': '+event.tool);}});
  status((labels[result.status]??result.status)+(result.detail?' — '+result.detail:''),result.status==='solved'?'solved':['invalid_input','invalid_observation','invalid_plan','no_capability'].includes(result.status)?'error':'');
  ui.stats.textContent=[count(result.steps,'call','calls'),count(result.plans.length,'circuit','circuits'),count(result.observations.length,'observation','observations'),count(simulation.effects.length,'effect','effects')+' in the simulator',count(result.assessments.length,'assessment','assessments')].join(' · ');
  ui.trace.textContent=result.traceText;ui.preferences.textContent=result.controlsText||'The host applies its default preferences and limits.';ui.belief.textContent=result.stateText;ui.finalState.textContent=domain.world(simulation.snapshot());
  ui.effects.textContent=simulation.effects.length?simulation.effects.map((e,i)=>(i+1)+'. '+(e.handler??e.tool)+' · '+e.operation).join('\n'):'No effects.';
  renderAssessments(result,domain);
  for(const plan of result.plans){
   const article=element('article',undefined,'iteration');article.append(element('h3','Iteration '+(plan.iteration+1)+' · selected call '+plan.selected));
   section(article,'Compiled circuit',plan.text);
   const call=result.calls.find(c=>c.iteration===plan.iteration),observation=call&&result.observations.find(o=>o.operation===call.operation);
   if(call?.argv.length)section(article,'Command arguments in order',call.argv.map((token,i)=>(i+1)+'. '+token).join('\n'));
   section(article,'Tool result in semantic-goal',observation?.text??'The call returned no validated result.');ui.iterations.append(article);
  }
  if(!result.plans.length)ui.iterations.append(element('p',result.status==='solved'?'The context already satisfies the goal.':'Execution stopped before the first call.'));
  return result;
 }catch(error){status(error.message,'error');}
 finally{ui.run.disabled=false;ui.scenario.disabled=false;}
}
ui.run.addEventListener('click',execute);ui.scenario.addEventListener('change',loadScenario);
try{
 await Promise.all(domains.map(async domain=>{
  const [catalog,manifest]=await Promise.all([read(domain.catalog),read(domain.manifest)]);domain.catalogText=catalog;
  domain.providers=new Map(parseSop(catalog).wires.filter(wire=>['tool.spec','rule.spec'].includes(wire.type)).map(wire=>[wire.id.$ref,wire]));
  domain.cases=parseSop(manifest).wires.map(scenario=>({...scenario,domain,key:domain.id+':'+scenario.folder}));
 }));
 cases=domains.flatMap(domain=>domain.cases);ui.scenario.replaceChildren();
 for(const domain of domains){const group=document.createElement('optgroup');group.label=domain.label+' · '+domain.cases.length+' scenarios';for(const scenario of domain.cases){const option=element('option',scenario.folder.slice(0,2)+' · '+scenario.title);option.value=scenario.key;group.append(option);}ui.scenario.append(group);}
 ui.scenario.value=cases[0].key;ui.scenario.disabled=false;await loadScenario();
}catch(error){status(error.message,'error');}
