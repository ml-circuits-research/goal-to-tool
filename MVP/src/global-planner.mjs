/** Bounded uniform-cost search over explicitly modeled, finite state transitions. */
import {createBeliefState} from './state.mjs';
import {saturate} from './inference.mjs';
import {assessTool} from './policy.mjs';
import {actionKey} from './planner.mjs';
import {matchesDatatype,normalizeFact,validateFact} from './contracts.mjs';
import {isData,isVar,isRef,isGround,subst,matchRecord,stableKey} from './terms.mjs';

const matches=(pattern,fact)=>matchRecord(pattern,fact,new Map());
function sameIdentity(left,right,definition){return definition.keys.every(role=>Object.hasOwn(left,role)&&Object.hasOwn(right,role)&&stableKey(left[role])===stableKey(right[role]));}
/** Conservative auto-mode gate: no relevant mutating provider has an omitted model. */
export function globalModelCoverage(catalog,goals){
 const concepts=new Set((goals??[]).map(goal=>goal.concept)),relevant=new Set();let changed=true;
 const add=concept=>{if(!concepts.has(concept)){concepts.add(concept);changed=true;}};
 while(changed){
  changed=false;
  for(const rule of catalog.rules??[])if(concepts.has(rule.head.concept))for(const need of rule.needs)add(need.concept);
  for(const tool of catalog.tools){
   const model=catalog.transitions?.get(tool.id);
   if(!tool.provides.some(effect=>concepts.has(effect.concept))&&!model?.add.some(effect=>concepts.has(effect.concept)))continue;
   relevant.add(tool.id);for(const need of tool.needs)add(need.concept);
  }
 }
 const missing=[...relevant].filter(id=>catalog.toolById.get(id).kind==='write'&&!catalog.transitions?.has(id));
 const modeled=[...relevant].filter(id=>catalog.transitions?.has(id));
 return {supported:modeled.length>0&&!missing.length,missing,modeled,concepts:[...concepts]};
}
export const supportsGlobalGoals=(catalog,goals)=>globalModelCoverage(catalog,goals).supported;

/** Only contradictions entailed by the declared functional state identity are detected here. */
export function conflictingGoals(goals,catalog){
 for(let i=0;i<goals.length;i++)for(let j=i+1;j<goals.length;j++){
  const a=goals[i],b=goals[j],definition=catalog.facts.get(a.concept);
  if(a.concept!==b.concept||definition?.mode!=='state'||!sameIdentity(a,b,definition))continue;
  for(const role of Object.keys(a))if(Object.hasOwn(b,role)&&stableKey(a[role])!==stableKey(b[role]))return {first:i,second:j,concept:a.concept,role};
 }
 return null;
}
function constants(value,values){
 if(value===undefined||isVar(value)||isRef(value))return;
 if(isData(value)||value===null||typeof value!=='object'){values.set(stableKey(value),value);return;}
 if(Array.isArray(value)){for(const item of value)constants(item,values);return;}
 for(const [key,item]of Object.entries(value))if(!['concept','polarity','id','type'].includes(key))constants(item,values);
}
class SearchBudget extends Error{}
class HypotheticalFailure extends Error{constructor(status,message){super(message);this.status=status;}}
export function planGlobal({catalog,state,goals,disabled=new Set(),excluded=new Set(),purpose='task',limits={}}){
 const bounds={maxStates:2000,maxDepth:30,maxGroundings:50000,...limits};
 for(const [key,value]of Object.entries(bounds))if(!['maxStates','maxDepth','maxGroundings'].includes(key)||!Number.isSafeInteger(value)||value<1)throw Error('Invalid global planning budget '+key);
 if(!Array.isArray(goals)||!goals.length||goals.some(goal=>!isGround(goal)))return {status:'not_applicable',detail:'Global planning requires ground conjunctive goals',nodes:[],complete:false};
 goals=goals.map(normalizeFact);for(const goal of goals)validateFact(goal,catalog,{partial:true});
 const conflict=conflictingGoals(goals,catalog);if(conflict)return {status:'inconsistent_goal',detail:'Conflicting values for '+conflict.concept+'.'+conflict.role,conflict,nodes:[],complete:true};
 const met=world=>goals.every(goal=>world.candidates(goal).some(record=>matches(goal,record.fact)));
 if(met(state))return {status:'satisfied',nodes:[],complete:true,cost:0,expansions:0,groundings:0};
 const models=catalog.transitions??new Map(),tools=catalog.tools.filter(tool=>models.has(tool.id)&&!disabled.has(tool.id));
 if(!tools.length)return {status:'not_applicable',detail:'No complete transition models',nodes:[],complete:false,expansions:0,groundings:0};
 const domain=new Map();constants(goals,domain);constants(state.active().map(record=>record.fact),domain);
 for(const tool of tools){const model=models.get(tool.id);constants([...tool.needs,...model.add,...model.remove],domain);for(const parameter of tool.params)if(Object.hasOwn(parameter,'default'))constants(parameter.default,domain);}
 const values=[...domain.values()];let expansions=0,groundings=0,depthCut=false,sequence=0;
 const snapshot=state.exportSnapshot(),initial={snapshot,cost:0,path:[],sequence:sequence++},queue=[initial],best=new Map([[state.fingerprint(),0]]);
 const result=(status,detail='')=>({status,detail,nodes:[],complete:status==='blocked',expansions,groundings,visited:best.size});
 const spend=()=>{if(++groundings>bounds.maxGroundings)throw new SearchBudget('Global grounding budget exhausted');};
 function* actions(tool,world){
  function* parameters(index,env,support){
   if(index===tool.params.length){
    const args={};for(const parameter of tool.params){const value=subst({$var:parameter.variable},env);if(isVar(value)){if(parameter.required)return;continue;}if(isRef(value)||!isGround(value)||!matchesDatatype(value,parameter.datatype,catalog.types))return;args[parameter.name]=value;}
    spend();yield {tool,args,bindings:env,support};return;
   }
   const parameter=tool.params[index],value=subst({$var:parameter.variable},env);
   if(!isVar(value)){yield* parameters(index+1,env,support);return;}
   if(!parameter.required&&Object.hasOwn(parameter,'default')){const next=new Map(env);next.set(parameter.variable,parameter.default);yield* parameters(index+1,next,support);return;}
   if(!parameter.required){yield* parameters(index+1,env,support);return;}
   for(const candidate of values)if(matchesDatatype(candidate,parameter.datatype,catalog.types)){spend();const next=new Map(env);next.set(parameter.variable,candidate);yield* parameters(index+1,next,support);}
  }
  function* needs(index,env,support){
   if(index===tool.needs.length){yield* parameters(0,env,support);return;}
   const wanted=subst(tool.needs[index],env);
   for(const record of world.candidates(wanted)){spend();const next=new Map(env);if(matchRecord(wanted,record.fact,next))yield* needs(index+1,next,[...support,record.id]);}
  }
  yield* needs(0,new Map(),[]);
 }
 function build(node){
  const nodes=node.path.map((step,index)=>({id:'call_'+(index+1),tool:step.tool,args:step.args,depends:index?['call_'+index]:[],support:index===0?step.support:[],outputs:step.tool.outputs.map(port=>({id:'call_'+(index+1)+'_output_'+port.name,name:port.name,datatype:port.datatype})),cost:step.cost,policies:step.policies}));
  const proof={kind:'conjunction',wanted:goals[0],children:[...goals.map(wanted=>({kind:'requirement',wanted,children:[]})),...node.path.map((step,index)=>({kind:'tool',provider:step.tool.id,call:nodes[index].id,wanted:step.add[0]??goals[0],cost:step.cost,policies:step.policies,children:index===0?step.support.map(id=>({kind:'fact',wanted:(state.getRecord?state.getRecord(id):state.history().find(record=>record.id===id)).fact,fact:id,children:[]})):[]}))]};
  return {status:'planned',nodes,first:nodes[0],proof,cost:node.cost,complete:true,expansions,groundings,visited:best.size,mode:'global'};
 }
 try{
  while(queue.length){
   queue.sort((a,b)=>a.cost-b.cost||a.path.length-b.path.length||a.sequence-b.sequence);const current=queue.shift();
   const world=createBeliefState(catalog,[],{snapshot:current.snapshot,clock:()=>0}),key=world.fingerprint();
   if(current.cost>best.get(key))continue;
   if(met(world))return build(current);
   if(current.path.length>=bounds.maxDepth){depthCut=true;continue;}
   if(++expansions>bounds.maxStates)throw new SearchBudget('Global state expansion budget exhausted');
   for(const tool of tools)for(const action of actions(tool,world)){
    // Retry exclusions describe the actual current execution frontier, not every future revisit.
    if(current.path.length===0&&excluded.has(actionKey(tool,action.args)))continue;
    const policy=assessTool(tool,action.args,world,catalog,purpose);if(!policy.allowed)continue;
    const model=models.get(tool.id),add=model.add.map(effect=>subst(effect,action.bindings)),remove=model.remove.map(effect=>subst(effect,action.bindings));
    if([...add,...remove].some(effect=>!isGround(effect)))continue;
    const next=createBeliefState(catalog,[],{snapshot:current.snapshot,clock:()=>0});
    next.integrate(add,{invalidate:remove,source:'planning',observedAt:0});
    const inferred=saturate(catalog,next,{maxRounds:64,maxMatches:50000,maxDerived:10000});if(inferred.status==='budget')throw new SearchBudget('Hypothetical inference did not finish: '+inferred.detail);if(inferred.status!=='ok')throw new HypotheticalFailure(inferred.status,inferred.detail);
    const nextKey=next.fingerprint(),cost=current.cost+policy.cost;
    if(best.has(nextKey)&&best.get(nextKey)<=cost)continue;
    best.set(nextKey,cost);
    queue.push({snapshot:next.exportSnapshot(),cost,path:[...current.path,{...action,add,remove,cost:policy.cost,policies:policy.reasons}],sequence:sequence++});
   }
  }
  return result(depthCut?'budget':'blocked',depthCut?'Global depth budget exhausted':'No modeled path satisfies the conjunction in the finite grounded state space');
 }catch(error){if(error instanceof SearchBudget)return result('budget',error.message);if(error instanceof HypotheticalFailure)return result(error.status,error.message);throw error;}
}
