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
const labels={solved:'Scop îndeplinit',blocked:'Nu există o continuare eligibilă',budget:'Buget epuizat',needs_input:'Este necesară dezambiguizarea',no_capability:'Nu există o capacitate declarată pentru cerere',invalid_observation:'Observație respinsă',needs_observation:'Efect neconfirmat; este necesară observarea',tool_stopped:'Oprire declarată de rezultatul toolului',invalid_input:'Intrare invalidă',invalid_plan:'Plan invalid',tool_error:'Eroare de tool',inconsistent_goal:'Condițiile scopului se contrazic',needs_model:'Este necesar un model al efectelor',needs_coverage:'Lipsește dovada exhaustivității',not_found:'Sursa complet verificată nu conține rezultatul',needs_store:'Este necesară o sursă externă configurată',needs_persistence:'Este necesar un jurnal durabil configurat',needs_checkpoint:'Lipsește checkpointul cerut',persistence_conflict:'Conflict cu execuția salvată',persistence_error:'Eroare de persistență',paused:'Execuție suspendată conform preferinței',invalid_knowledge:'Cunoaștere incompatibilă'};
const states={supported:'Susținut de fapte',bound:'Valoare fixată pentru task',missing:'Lipsește',unbound:'Valori încă nelegate',unexamined:'Neevaluat',completed:'Încheiat',ambiguous:'Ambiguu'};
const reasons={achieve_task:'Obținerea rezultatului cerut',resolve_query:'Rezolvarea unei valori necunoscute',reconcile:'Verificarea rezultatului unei operații anterioare',complete_query:'Închiderea căutării în sursa declarată',retrieve_query:'Recuperarea informației din sursa externă',resume_call:'Reluarea unei operații întrerupte'};
const ref=id=>({$ref:id});
const filesystemWorld=snapshot=>serializeCircuit([...snapshot.directories.map((path,i)=>({id:ref('directory_'+i),type:'simulation.directory',path})),...snapshot.files.map((file,i)=>({id:ref('file_'+i),type:'simulation.file',...file}))]);
const domains=[
 {id:'deployment',label:'Scopuri conjunctive și replanificare globală',catalog:'../examples/global/catalog.sop',manifest:'../examples/global/scenarios.sop',fixtures:'../examples/global/',create:createDeploymentSimulation,world:deploymentWorldCircuit,stateLabel:'Starea efectivă a API-ului și bazei de date',load:scenario=>Promise.all([scenario.request,'context.sop','state.sop',scenario.events].map(file=>read('../examples/global/'+file)))},
 {id:'knowledge',label:'Prospețime și căutare exhaustivă',catalog:'../examples/knowledge/catalog.sop',manifest:'../examples/knowledge/scenarios.sop',fixtures:'../examples/knowledge/',create:createKnowledgeSimulation,clock:()=>KNOWLEDGE_TIME,world:snapshot=>emitSemantic(snapshot.items.map((fact,index)=>({id:ref('item_'+index),type:'semantic-goal.info',...fact}))),stateLabel:'Conținutul efectiv al sursei de inventar',load:scenario=>Promise.all([scenario.request,'context.sop','state.sop',scenario.events].map(file=>read('../examples/knowledge/'+file))),timeHint:'Ceasul scenariului: 2026-12-09T06:00:00Z'},
 {id:'workspace',label:'Resurse API și eligibilitate',catalog:'../examples/workspace/catalog.sop',manifest:'../examples/workspace/scenarios.sop',fixtures:'../examples/workspace/',create:createWorkspaceSimulation,world:workspaceWorldCircuit,stateLabel:'Starea efectivă a resurselor și conturilor'},
 {id:'files',label:'Fișiere și comenzi',catalog:'../catalog/tools.sop',manifest:'../examples/scenarios.sop',fixtures:'../examples/',create:createSimulation,world:filesystemWorld,stateLabel:'Starea efectivă a fișierelor virtuale'},
];
let cases=[],serial=0,loading=0;
async function read(relative){const response=await fetch(new URL(relative,import.meta.url));if(!response.ok)throw Error('Nu pot încărca '+relative+' ('+response.status+')');return response.text();}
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
function valueLabel(value){if(isData(value))return 'Valoare structurată — vezi SOP';if(isVar(value))return '?'+value.$var;if(isRef(value))return '$'+value.$ref;if(value===null)return 'null';return value===''?'Șir gol':String(value);}
function proofTree(node,assessment,domain){
 const list=element('ul',undefined,'proof-tree'),item=element('li');
 const selected=node.kind==='tool'&&node.call===assessment.selectedCall;
 if(selected)item.className='selected';
 const provider=domain.providers.get(node.provider),name=provider?.name??node.provider;
 const label=node.kind==='fact'?'Fapt confirmat · '+node.fact:node.kind==='rule'?'Regulă · '+name:node.kind==='conjunction'?'Toate condițiile trebuie îndeplinite împreună':node.kind==='requirement'?'Condiție a scopului':'Tool · '+name;
 item.append(element('strong',label));
 if(selected)item.append(document.createTextNode(' '),badge('Selectat pentru apel','supported'));
 const details=[];
 if(node.provider)details.push((node.kind==='tool'?'contract @':'regulă @')+node.provider);
 if(node.call)details.push('apel p'+assessment.iteration+'_'+node.call);
 if(node.cost!==undefined)details.push('cost '+node.cost);
 if(node.policies?.length)details.push('politici '+node.policies.map(id=>'@'+id).join(', '));
 if(details.length)item.append(element('p',details.join(' · '),'hint'));
 if(node.wanted)section(item,node.kind==='requirement'?'Condiția cerută':node.kind==='conjunction'?'Prima condiție a conjuncției':'Faptul justificat de acest furnizor',patternText(node.wanted));
 for(const child of node.children??[])item.append(proofTree(child,assessment,domain));
 list.append(item);return list;
}
function renderAssessments(result,domain){
 for(const assessment of result.assessments??[]){
  const objective=assessment.objective??{},article=element('article',undefined,'assessment');
  article.append(element('h3','Evaluarea '+(assessment.iteration+1)+' · revizia cunoașterii '+assessment.beliefRevision));
  const selection=result.plans.find(plan=>plan.iteration===assessment.iteration);
  const summary=element('p',undefined,'hint');
  if(objective.ready)summary.append(badge('Scopul este susținut','supported'));
  else if(assessment.status==='reconciling')summary.append(badge('Reconciliere'));
  if(objective.reason)summary.append(document.createTextNode((reasons[objective.reason]??objective.reason)+'. '));
  summary.append(document.createTextNode(selection?'Apel selectat: '+selection.selected+'.':'Fără apel selectat.'));article.append(summary);
  const traces=objective.trace??[];
  if(traces.length){
   const scroll=element('div',undefined,'table-scroll'),table=element('table'),head=element('thead'),header=element('tr'),body=element('tbody');
   for(const name of ['Fir / obligație','Rol','Concept','Stare','Fapte suport'])header.append(element('th',name));head.append(header);table.append(head);
   for(const row of traces){
    const tr=element('tr'),identity=element('td'),role=element('td'),state=element('td');
    identity.append(element('code',(row.kind==='want'?'':'@')+row.source));
    if(row.parent)identity.append(element('small','din @'+row.parent+(row.relation?' · '+row.relation:'')));
    role.textContent=row.kind==='task'?(row.parent?'Subtask':'Task principal'):row.kind==='query'?'Query':'Rezultat cerut';
    state.append(badge(states[row.state]??row.state,row.state));
    if(row.candidates!==undefined)state.append(element('small',count(row.candidates,'valoare distinctă','valori distincte')));
    if(Object.hasOwn(row,'value'))state.append(element('small','Valoare: '+valueLabel(row.value)));
    tr.append(identity,role,element('td',row.concept),state,element('td',[...new Set(row.support??[])].join(', ')||'—'));body.append(tr);
   }
   table.append(body);scroll.append(table);article.append(scroll);
   const patterns=traces.filter(row=>row.pattern);
   if(patterns.length)section(article,'Condițiile evaluate, în SOP Lang',patterns.map((row,index)=>'# '+row.source+' · '+(states[row.state]??row.state)+'\n'+patternText(row.pattern,'condition_'+(index+1))).join('\n'));
  }else article.append(element('p',assessment.status==='reconciling'?'Bucla verifică efectul apelului anterior înainte de a continua taskul.':'Nu există obligații evaluate în această etapă.','hint'));
  if(assessment.proof){article.append(element('h4','Dovada continuării alese'));article.append(proofTree(assessment.proof,assessment,domain));}
  ui.assessments.append(article);
 }
 if(!result.assessments?.length)ui.assessments.append(element('p','Execuția s-a oprit înainte de evaluarea obligațiilor.','hint'));
 ui.progress.textContent=result.progressText??'';
}
async function loadScenario(){
 const token=++loading,selected=cases.find(c=>c.key===ui.scenario.value);if(!selected)return;
 ui.run.disabled=true;clear();status('Se încarcă scenariul.');
 try{
  const [request,context,state,events]=await (selected.domain.load?selected.domain.load(selected):Promise.all(['request','context','state','events'].map(name=>read(selected.domain.fixtures+selected.folder+'/'+name+'.sop'))));
  if(token!==loading)return;ui.request.value=request;ui.context.value=context;ui.state.value=state;ui.events.value=events;ui.stateLabel.textContent=selected.domain.stateLabel;
  status('Pregătit pentru execuție.');ui.stats.textContent=selected.domain.label+' · buget: '+selected.maxSteps+' apeluri · rezultatul datelor originale: '+selected.expected+'.'+(selected.domain.timeHint?' '+selected.domain.timeHint:'');ui.run.disabled=false;
 }catch(error){if(token===loading)status(error.message,'error');}
}
async function execute(){
 const selected=cases.find(c=>c.key===ui.scenario.value);if(!selected)return;
 ui.run.disabled=true;ui.scenario.disabled=true;clear();status('Bucla rulează.');
 try{
  const domain=selected.domain,simulation=domain.create({stateText:ui.state.value,eventsText:ui.events.value}),executionId='browser_'+(++serial);
  const result=await runAgent({catalogText:domain.catalogText,requestText:ui.request.value,contextText:ui.context.value,invoke:simulation.invoke,executionId,...(domain.clock?{clock:domain.clock}:{}),limits:{maxSteps:selected.maxSteps},onEvent:event=>{ui.trace.textContent+=serializeWire(event)+'\n';if(event.kind==='invoked')status('Apel '+event.operation+': '+event.tool);}});
  status((labels[result.status]??result.status)+(result.detail?' — '+result.detail:''),result.status==='solved'?'solved':['invalid_input','invalid_observation','invalid_plan','no_capability'].includes(result.status)?'error':'');
  ui.stats.textContent=[count(result.steps,'apel','apeluri'),count(result.plans.length,'circuit','circuite'),count(result.observations.length,'observație','observații'),count(simulation.effects.length,'efect','efecte')+' în simulator',count(result.assessments.length,'evaluare','evaluări')].join(' · ');
  ui.trace.textContent=result.traceText;ui.preferences.textContent=result.controlsText||'Nu există preferințe explicite; se aplică valorile implicite și limitele gazdei.';ui.belief.textContent=result.stateText;ui.finalState.textContent=domain.world(simulation.snapshot());
  ui.effects.textContent=simulation.effects.length?simulation.effects.map((e,i)=>(i+1)+'. '+(e.handler??e.tool)+' · '+e.operation).join('\n'):'Niciun efect.';
  renderAssessments(result,domain);
  for(const plan of result.plans){
   const article=element('article',undefined,'iteration');article.append(element('h3','Iterația '+(plan.iteration+1)+' · apel selectat: '+plan.selected));
   section(article,'Circuitul compilat',plan.text);
   const call=result.calls.find(c=>c.iteration===plan.iteration),observation=call&&result.observations.find(o=>o.operation===call.operation);
   if(call?.argv.length)section(article,'Argumentele comenzii, în ordine',call.argv.map((token,i)=>(i+1)+'. '+token).join('\n'));
   section(article,'Rezultatul toolului în semantic-goal',observation?.text??'Apelul nu a furnizat un rezultat validat.');ui.iterations.append(article);
  }
  if(!result.plans.length)ui.iterations.append(element('p',result.status==='solved'?'Contextul satisface deja scopul. Nu a fost necesar niciun apel.':'Execuția s-a oprit înainte de primul apel.'));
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
 for(const domain of domains){const group=document.createElement('optgroup');group.label=domain.label+' · '+domain.cases.length+' scenarii';for(const scenario of domain.cases){const option=element('option',scenario.folder.slice(0,2)+' · '+scenario.title);option.value=scenario.key;group.append(option);}ui.scenario.append(group);}
 ui.scenario.value=cases[0].key;ui.scenario.disabled=false;await loadScenario();
}catch(error){status(error.message,'error');}
