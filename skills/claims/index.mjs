// Local conversational claims. Preserve the user's circuit and its provenance.
// A claim is evidence of what the speaker reported, including disagreements.
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {reportedContentKey} from './reported-content.mjs';
import {createGivenIndex} from './context.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';

const noMatch = Object.freeze({status:'unmatched'});
const simple = value => typeof value === 'string' || Number.isSafeInteger(value);
const inert = new Set(['info','profile','query','task']);

// Resolve local wire IDs into comparable role trees. Reject cycles and unbound
// fragments. Sort object keys for equality across independently numbered turns.
function reading(circuit) {
  if(typeof circuit !== 'string' || circuit.length>8192 || !checkSemanticGoal(circuit).ok)return null;
  const {wires}=parseSop(circuit);
  if(wires.length>16)return null;
  const byId=new Map(wires.map(w=>[w.id.$ref,w])), seen=new Set();
  function visit(w,path) {
    if(!w || path.has(w.id.$ref) || !inert.has(w.type.split('.')[1]))throw Error('Unsupported claim shape');
    seen.add(w.id.$ref);
    const terms={};
    for(const key of Object.keys(w).sort()){
      if(['id','type'].includes(key))continue;
      if(['given','inferred','depends','modality','polarity','condition'].includes(key))throw Error('Qualified claim');
      const resolve=v=>v?.$ref?visit(byId.get(v.$ref),new Set([...path,w.id.$ref])):v;
      terms[key]=Array.isArray(w[key])?w[key].map(resolve):resolve(w[key]);
    }
    return terms;
  }
  try{
    const tree=visit(wires[0],new Set());
    return seen.size===wires.length?{kind:wires[0].type.split('.')[1],tree}:null;
  }catch{return null}
}
const stable=x=>JSON.stringify(x);
function statementText(text) {
  return typeof text === 'string' && text.trim().length > 0 &&
    !text.trimEnd().endsWith('?') &&
    !/^(?:who|whom|whose|what|where|when|which|why|how)\b/iu.test(text.trimStart());
}
function completeStatement(sop, text, syntax) {
  if (!statementText(text)) return false;
  if (!syntax?.length || /[.!]$/u.test(text.trim()) || /^remember\b/iu.test(text.trim())) return true;
  if (syntax.length !== 1) return false;
  let wires;
  try { ({wires}=parseSop(syntax[0])); } catch { return false; }
  const clauses=wires.filter(w=>w.type==='syntax.clause');
  // Unpunctuated noun phrases can contain a relative clause. Store self reports
  // or a complete independent declaration before treating one as a statement.
  if (checkSemanticGoal(sop).wires[0]?.type === 'semantic-goal.profile') return true;
  return clauses.length === 1 && clauses[0].form === 'declarative' && clauses[0].subject &&
    !/\b(?:as|by|for|from|of|to|with)\s*$/iu.test(text);
}
function projections(circuit){
  const read=reading(circuit);
  if(!read)return null;
  let {tree,kind}=read;
  if(kind==='task' && tree.concept==='remember' && tree.agent==='assistant' &&
      Object.keys(tree).length===3 && tree.theme && typeof tree.theme==='object' && !Array.isArray(tree.theme)){
    tree=tree.theme;kind='info';
  }
  if(!['profile','info'].includes(kind) || !tree.concept || /"asked"/u.test(stable(tree)))return null;
  const rows=[];
  // A scalar slot can be asked for while all other roles stay the same.
  for(const [role,value] of Object.entries(tree)){
    if(['concept','tense','agent','possessor'].includes(role) || !simple(value))continue;
    rows.push({key:stable({...tree,[role]:'asked'}),value});
  }
  // Copula and predicate readings can both describe an attribute of an entity.
  const keys=Object.keys(tree);
  if(keys.every(k=>['concept','theme','tense'].includes(k)) && (!tree.tense || tree.tense==='present')){
    const parts=Array.isArray(tree.theme)?tree.theme:[tree.theme];
    const entities=parts.filter(x=>x && typeof x==='object');
    const values=parts.filter(simple);
    if(entities.length===1){
      const value=tree.concept==='be'?values.length===1?values[0]:undefined:parts.length===1?tree.concept:undefined;
      if(value!==undefined)rows.push({key:stable(entities[0]),value});
    }
  }
  return rows.length?rows:null;
}

export function createClaimMemory(){
  const records=new Map(),operations=new Map(),given=createGivenIndex();
  return {
    has:key=>records.has(key),resolveGivens:given.resolve,
    lookup:key=>structuredClone(records.get(key)??[]),
    record(circuit,text,operationId){
      const prior=operations.get(operationId);
      if(prior){
        if(prior.circuit!==circuit || prior.text!==text)throw Error('Operation identity reused with different data');
        return prior.id;
      }
      const rows=projections(circuit);
      if(!rows || !operationId || !statementText(text) || text.length>4000 || operations.size>=256)throw Error('This statement exceeds the local claim profile');
      const id='statement_'+(operations.size+1);
      for(const {key,value} of rows){
        const list=records.get(key)??[];
        list.push({id,value,source:'user',text});records.set(key,list);
      }
      given.record(circuit,id);
      operations.set(operationId,{id,circuit,text});
      return id;
    }
  };
}
export function createClaimGrounder({memory}){
  return (sop,{text,syntax}={})=>{
    const claim=projections(sop);
    const read=reading(sop);
    if(claim && completeStatement(sop,text,syntax))return {status:'grounded',skill:'record-user-statement',tool:'claims.record',
      requestText:cognitiveRequest('claims.record',{circuit:sop,text})};
    if(read?.kind==='query' && (memory.has(stable(read.tree)) || reportedContentKey(read.tree,memory.has) || read.tree.possessor==='user')){
      return {status:'grounded',skill:'recall-user-statement',tool:'claims.lookup',requestText:cognitiveRequest('claims.lookup',{circuit:sop})};
    }
    return noMatch;
  };
}
export const claimTools=[
  {name:'claims.record',family:'session-claims',kind:'write',idempotent:true,
    description:'Retain a user-reported statement with its source in this chat.',inputFields:[field('circuit','string'),field('text','string')],
    async run({circuit,text},{claimMemory,operationId}){
      if(!claimMemory)return result({},'The session has no claim store.',{status:'invalid'});
      if(!statementText(text))return result({},'A question cannot establish a reported statement.',{status:'invalid'});
      const id=claimMemory.record(circuit,text,operationId);
      return result({id,source:'user'},'I’ll remember that for this session.',{epistemic:'observed',evidence:[{id,source:'user'}]});
    }},
  {name:'claims.lookup',family:'session-claims',kind:'read',description:'Find previous user statements that match a semantic role query.',
    inputFields:[field('circuit','string')],async run({circuit},{claimMemory}){
      const q=reading(circuit);
      if(q?.kind!=='query' || !claimMemory)return result({},'A semantic query and a session store are required.',{status:'invalid'});
      const direct = stable(q.tree);
      const key = claimMemory.has(direct) ? direct : reportedContentKey(q.tree,claimMemory.has) ?? direct;
      const rows=claimMemory.lookup(key),values=[...new Set(rows.map(r=>r.value))];
      if(!values.length)return result({},'You haven’t told me that yet.',{status:'not-found',epistemic:'summary'});
      const summary=values.length===1?'You told me: '+values[0]+'.':'You have given different answers: '+values.join(', ')+'.';
      return result({values},summary,{epistemic:'observed',evidence:rows});
    }}
];
