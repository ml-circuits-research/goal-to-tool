/** Regression through tool contracts and safe rules, with an explicit proof tree. */
import {freshen,matchRecord,subst,walk,isVar,isRef,isGround,stableKey,variantKey} from './terms.mjs';
import {matchesDatatype} from './contracts.mjs';
import {guardsHold} from './knowledge.mjs';
import {assessTool} from './policy.mjs';
export const actionKey=(tool,args)=>stableKey([tool.id,args]);

export function planNext({catalog,state,goal,disabled=new Set(),excluded=new Set(),purpose='task',limits={}}){
 const bounds={maxDepth:18,maxExpansions:15000,maxSolutions:256,...limits};
 for(const [key,value]of Object.entries(bounds))if(!['maxDepth','maxExpansions','maxSolutions'].includes(key)||!Number.isSafeInteger(value)||value<1)throw Error('Invalid planning budget '+key);
 let serial=0,expansions=0,truncated=false;
 const providers=new Map();
 const add=(concept,provider)=>{const list=providers.get(concept)??[];list.push(provider);providers.set(concept,list);};
 for(const tool of catalog.tools)if(!disabled.has(tool.id)&&assessTool(tool,{},state,catalog,purpose).allowed)for(const promise of tool.provides)add(promise.concept,{tool,promise});
 for(const rule of catalog.rules??[])add(rule.head.concept,{rule,promise:rule.head});
 function spend(){if(++expansions>bounds.maxExpansions){truncated=true;return false;}return true;}
 function* prove(wanted,env,ancestors,depth){
  if(depth>bounds.maxDepth){truncated=true;return;}
  const current=subst(wanted,env),key=variantKey(current);
  if(ancestors.has(key))return;
  const next=new Set([...ancestors,key]);
  for(const fact of state.candidates(current)){
   if(!spend())return;
   const binding=new Map(env);if(matchRecord(current,fact.fact,binding))yield {env:binding,proof:{kind:'fact',wanted:current,fact:fact.id}};
  }
  for(const provider of providers.get(current.concept)??[]){
   if(!spend())return;
   const {tool,rule,promise}=provider;
   const instance=freshen({promise,needs:tool?.needs??rule.needs,guards:rule?.guards??[],params:(tool?.params??[]).map(p=>({...p,term:{$var:p.variable}})),outputs:(tool?.outputs??[]).map(p=>({...p,term:{$var:p.variable}}))},String(++serial));
   const binding=new Map(env);if(!matchRecord(current,instance.promise,binding))continue;
   function* needsAt(index,local,children){
    if(index===instance.needs.length){
     if(guardsHold(instance.guards,local,{optimistic:true}))yield {env:local,proof:{kind:tool?'tool':'rule',wanted:current,tool,rule,instance,children}};
     return;
    }
    for(const child of prove(instance.needs[index],local,next,depth+1))yield* needsAt(index+1,child.env,[...children,child.proof]);
   }
   yield* needsAt(0,binding,[]);
  }
 }
 const candidates=[];let solutions=0;
 for(const found of prove(goal,new Map(),new Set(),0)){
  if(++solutions>bounds.maxSolutions){truncated=true;break;}
  const nodes=[],memo=new Map(),outputBindings=new Map(),outputOwners=new Map();let bad=false;
  function lower(value){const resolved=walk(value,found.env);return isVar(resolved)?outputBindings.get(resolved.$var):subst(resolved,found.env);}
  function emit(proof){
   const wanted=subst(proof.wanted,found.env);
   if(proof.kind==='fact')return {calls:[],support:[proof.fact],explanation:{kind:'fact',wanted,fact:proof.fact,children:[]}};
   const children=proof.children.map(emit),support=[...new Set(children.flatMap(child=>child.support))];
   if(proof.kind==='rule')return {calls:[...new Set(children.flatMap(child=>child.calls))],support,explanation:{kind:'rule',wanted,provider:proof.rule.id,children:children.map(child=>child.explanation),guards:subst(proof.instance.guards,found.env)}};
   const args={};
   for(const param of proof.instance.params){
    let value=lower(param.term);if(value===undefined&&!param.required)value=param.default;
    if(value===undefined){if(param.required)bad=true;continue;}
    if(!isRef(value)&&!matchesDatatype(value,param.datatype,catalog.types)){bad=true;continue;}
    args[param.name]=value;
   }
   const key=actionKey(proof.tool,args),policy=assessTool(proof.tool,args,state,catalog,purpose);
   if(excluded.has(key)||!policy.allowed)bad=true;
   const dependencies=new Set(children.flatMap(child=>child.calls));
   for(const value of Object.values(args))if(isRef(value)){const owner=outputOwners.get(value.$ref);if(!owner)bad=true;else dependencies.add(owner);}
   let node=memo.get(key);
   if(!node){
    const id='call_'+(nodes.length+1);
    node={id,tool:proof.tool,args,depends:[...dependencies],support,outputs:proof.instance.outputs.map(port=>({id:id+'_output_'+port.name,name:port.name,datatype:port.datatype})),cost:policy.cost,policies:policy.reasons};
    nodes.push(node);memo.set(key,node);for(const output of node.outputs)outputOwners.set(output.id,node.id);
   }else{
    node.depends=[...new Set([...node.depends,...dependencies])];node.support=[...new Set([...node.support,...support])];
   }
   for(const port of proof.instance.outputs){const value=walk(port.term,found.env);if(isVar(value))outputBindings.set(value.$var,{$ref:node.outputs.find(output=>output.name===port.name).id});}
   return {calls:[node.id],support,explanation:{kind:'tool',wanted,provider:proof.tool.id,call:node.id,cost:node.cost,policies:node.policies,children:children.map(child=>child.explanation)}};
  }
  const proof=emit(found.proof).explanation;
  if(bad||!nodes.length)continue;
  const byId=new Map(nodes.map(node=>[node.id,node])),visiting=new Set(),visited=new Set();
  function acyclic(node){if(visiting.has(node.id))return false;if(visited.has(node.id))return true;visiting.add(node.id);for(const id of node.depends)if(!byId.has(id)||!acyclic(byId.get(id)))return false;visiting.delete(node.id);visited.add(node.id);return true;}
  if(!nodes.every(acyclic))continue;
  const first=nodes.find(node=>!node.depends.length&&Object.values(node.args).every(value=>!isRef(value)&&isGround(value)));
  if(!first)continue;
  candidates.push({nodes,first,proof,cost:nodes.reduce((total,node)=>total+node.cost,0)});
 }
 candidates.sort((a,b)=>a.cost-b.cost||stableKey(a.nodes.map(node=>node.tool.id)).localeCompare(stableKey(b.nodes.map(node=>node.tool.id))));
 return candidates.length?{status:'planned',...candidates[0],complete:!truncated,expansions,solutions,candidates:candidates.length}:{status:truncated?'budget':'blocked',nodes:[],complete:!truncated,expansions,solutions,candidates:0};
}
