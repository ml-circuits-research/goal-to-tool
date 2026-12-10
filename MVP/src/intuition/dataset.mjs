/** Synthetic, proof-labelled tasks. The verifier is independent of neural features. */
import {parseSop,serializeCircuit,validateWires} from '../sop.mjs';
const ref=name=>({$ref:name});
const many=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([name,type])=>[name,{type:type.replace(/\?$/,''),required:!type.endsWith('?')}]))});
export const datasetSchemas={
 'intuition.source':shape({name:'string',version:'string',origin:'string',license:'string',artifact:'string',checksum:'string',transform:'string',verification:'string',status:'string'}),
 'intuition.problem':shape({name:'string',group:'string',split:'string',family:'string',seed:'number',concept:'string',target:'string',start:'string?',known:'term?',maxCost:'number?'}),
 'intuition.candidate':shape({problem:'ref',name:'string',concept:'string',atom:'string?',head:'string?',body:'term?',from:'string?',to:'string?',cost:'number?',offset:'number?',polarity:'string?'}),
 'intuition.label':shape({problem:'ref',candidate:'ref',relevance:'number',basis:'string',verifier:'string'}),
};
export function random(seed){let x=seed>>>0;return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
const shuffle=(array,rng)=>{for(let i=array.length-1;i>0;i--){const at=Math.floor(rng()*(i+1));[array[i],array[at]]=[array[at],array[i]];}return array;};
export function solveCandidates(goal,candidates,{maxOperations=100000}={}){
 if(!Number.isSafeInteger(maxOperations)||maxOperations<0||!goal||typeof goal.target!=='string'||!Array.isArray(candidates)||candidates.length>10000)throw TypeError('Invalid bounded verification input');
 if(Object.keys(goal).some(key=>!['concept','target','start','known','maxCost','entities','requestedConcept'].includes(key)))return {solved:false,complete:false,support:[],operations:0,value:null,verifier:'unsupported-goal-fields'};
 if(goal.maxCost!==undefined&&(!Number.isFinite(goal.maxCost)||goal.maxCost<0))throw TypeError('Invalid requested cost bound');
 const seen=new Set();for(const c of candidates){if(!c||typeof c.id!=='string'||seen.has(c.id)||typeof c.concept!=='string'||!c.roles||typeof c.roles!=='object')throw TypeError('Invalid verification candidate');seen.add(c.id);const r=c.roles;if(r.polarity!==undefined&&!['positive','negative'].includes(r.polarity))throw TypeError('Invalid candidate polarity');if(c.concept==='assertion'&&typeof r.atom!=='string'||c.concept==='rule'&&(typeof r.head!=='string'||!Array.isArray(r.body)||r.body.some(x=>typeof x!=='string'))||['edge','bound'].includes(c.concept)&&(typeof r.from!=='string'||typeof r.to!=='string'))throw TypeError('Incomplete premise');}
 let operations=0;const tick=()=>{if(++operations>maxOperations)throw Error('budget');};
 try{
 if(goal.concept==='prove'){
  const proofs=new Map();for(const c of candidates)if(c.concept==='assertion'&&c.roles.polarity!=='negative')proofs.set(c.roles.atom,new Set([c.id]));
  let changed=true;while(changed){changed=false;for(const c of candidates){if(c.concept!=='rule'||c.roles.polarity==='negative')continue;tick();const body=many(c.roles.body);if(body.every(atom=>proofs.has(atom))){const proof=new Set([c.id,...body.flatMap(atom=>[...proofs.get(atom)])]),old=proofs.get(c.roles.head);if(!old||proof.size<old.size){proofs.set(c.roles.head,proof);changed=true;}}}}
  return {solved:proofs.has(goal.target),complete:true,support:proofs.has(goal.target)?[...proofs.get(goal.target)].sort():[],operations,value:proofs.has(goal.target),verifier:'finite-positive-horn-v1'};
 }
 if(['route','bound'].includes(goal.concept)){
  if(typeof goal.start!=='string')throw TypeError('A path request needs a start');
  const edges=candidates.filter(c=>c.concept===(goal.concept==='route'?'edge':'bound')&&c.roles.polarity!=='negative'),distance=new Map([[goal.start,0]]),proofs=new Map([[goal.start,[]]]),remaining=new Set([goal.start]);
  for(const e of edges){const cost=e.roles.cost??e.roles.offset;if(typeof cost!=='number'||!Number.isFinite(cost)||cost<0)throw TypeError('Verifier accepts nonnegative finite edge weights only');remaining.add(e.roles.from);remaining.add(e.roles.to);}
  while(remaining.size){let at=null,smallest=Infinity;for(const node of remaining)if((distance.get(node)??Infinity)<smallest){at=node;smallest=distance.get(node);}if(at===null)break;remaining.delete(at);if(at===goal.target)break;for(const edge of edges){tick();if(edge.roles.from!==at)continue;const cost=smallest+(edge.roles.cost??edge.roles.offset);if(cost<(distance.get(edge.roles.to)??Infinity)){distance.set(edge.roles.to,cost);proofs.set(edge.roles.to,[...proofs.get(at),edge.id]);}}}
  const value=distance.get(goal.target),solved=value!==undefined&&(goal.maxCost===undefined||value<=goal.maxCost);
  return {solved,complete:true,support:solved?proofs.get(goal.target):[],operations,value:value??null,verifier:'nonnegative-path-v1'};
 }
 return {solved:false,complete:false,support:[],operations,value:null,verifier:'unsupported'};
 }catch(error){if(error.message!=='budget')throw error;return {solved:false,complete:false,support:[],operations,value:null,verifier:'budget'};}
}
export function verifySupport(episode,supportIds){
 if(!Array.isArray(supportIds)||new Set(supportIds).size!==supportIds.length)throw TypeError('Support IDs must be a unique array');const byId=new Map(episode.candidates.map(c=>[c.id,c]));if(supportIds.some(id=>!byId.has(id)))throw TypeError('Unknown support candidate');
 const result=solveCandidates(episode.goal,supportIds.map(id=>byId.get(id)));return {...result,support:result.solved?result.support:[]};
}
export function generateProblem({seed=1,split='train',family='horn-chain',index=0}={}){
 const rng=random(seed),prefix=split+'_'+family.replaceAll('-','_')+'_'+index,atom=n=>prefix+'_v'+n,candidates=[];let serial=0;
 const add=(concept,roles)=>{const c={id:prefix+'_c'+(++serial),concept,roles};candidates.push(c);return c;};
 const depth=split==='train'?3+Math.floor(rng()*2):split==='validation'?5:6;
 let goal;
 if(family.startsWith('horn')){
  const known=[];for(let i=0;i<7;i++){add('assertion',{atom:atom(i),polarity:'positive'});known.push(atom(i));}
  let previous=atom(0);for(let i=0;i<depth;i++){const body=[previous];if(family.includes('fork')||family.includes('diamond'))body.push(atom(1+i%5));const head=atom(20+i);add('rule',{head,body,polarity:'positive'});previous=head;}
  goal={concept:'prove',target:previous,known};
  for(let i=0;i<10;i++)add('rule',{head:previous,body:[atom(100+i),...(i%2?[atom(i%7)]:[])],polarity:'positive'});
  add('assertion',{atom:previous,polarity:'negative'});
  for(let i=0;i<26;i++)add('rule',{head:atom(150+i),body:[i%3?atom(180+i):atom(i%7)],polarity:'positive'});
  // A backward-looking decoy shares target ancestors but requires an unsupported atom.
  for(let i=0;i<depth;i++)add('rule',{head:atom(20+i),body:[atom(300+i)],polarity:'positive'});
 }else{
  const concept=family.startsWith('bound')?'bound':'edge',weight=concept==='bound'?'offset':'cost';let total=0;
  for(let i=0;i<depth;i++){const cost=1+Math.floor(rng()*3);total+=cost;add(concept,{from:atom(i),to:atom(i+1),[weight]:cost});}
  goal={concept:concept==='bound'?'bound':'route',start:atom(0),target:atom(depth),maxCost:total};
  // Close lexical negatives: source/target adjacency alone cannot identify the route.
  for(let i=0;i<12;i++){add(concept,{from:atom(0),to:atom(30+i),[weight]:1});add(concept,{from:atom(60+i),to:atom(depth),[weight]:1});}
  for(let i=0;i<depth;i++){add(concept,{from:atom(i),to:atom(100+i),[weight]:1});if(family.includes('detour')||family.includes('diamond')||family.includes('branch'))add(concept,{from:atom(100+i),to:atom(i+1),[weight]:total+2});}
  for(let i=0;i<12;i++)add(concept,{from:atom(150+i),to:atom(151+i),[weight]:1});
 }
 shuffle(candidates,rng);const oracle=solveCandidates(goal,candidates);if(!oracle.solved||!oracle.complete)throw Error('Generator must emit a verified solvable task');
 const support=new Set(oracle.support),labels=candidates.map(c=>({candidate:c.id,relevance:support.has(c.id)?1:0,basis:support.has(c.id)?'verified-proof-support':'unused-in-this-verified-proof'}));
 return {id:prefix,group:prefix,split,family,seed,goal,candidates,labels,oracle};
}
export function generateDataset(){const out=[],sets=[{split:'train',families:['horn-chain','horn-fork','graph-chain','graph-detour','bound-chain','bound-fork'],count:60,seed:1000},{split:'validation',families:['horn-diamond','graph-branch','bound-detour'],count:30,seed:50000},{split:'test',families:['horn-deep-fork','graph-diamond','bound-long'],count:40,seed:90000}];for(const set of sets)for(const [familyIndex,family]of set.families.entries())for(let index=0;index<set.count;index++)out.push(generateProblem({seed:set.seed+familyIndex*1000+index,split:set.split,family,index}));return out;}
export function datasetToSop(episodes){const rows=[];for(const e of episodes){const problem=ref(e.id);rows.push({id:problem,type:'intuition.problem',name:e.id,group:e.group,split:e.split,family:e.family,seed:e.seed,...e.goal});const byId=new Map();for(const c of e.candidates){const id=ref(c.id);byId.set(c.id,id);rows.push({id,type:'intuition.candidate',problem,name:c.id,concept:c.concept,...c.roles});}for(const [index,label]of (e.labels??[]).entries())rows.push({id:ref(e.id+'_label_'+index),type:'intuition.label',problem,candidate:byId.get(label.candidate),relevance:label.relevance,basis:label.basis,verifier:label.verifier??e.oracle?.verifier??'host-verified'});}const errors=validateWires(rows,datasetSchemas);if(errors.length)throw Error(errors.join('; '));return serializeCircuit(rows);}
export function datasetFromSop(text){const rows=parseSop(text).wires,errors=validateWires(rows,datasetSchemas);if(errors.length)throw TypeError(errors.join('; '));const episodes=new Map(),candidateOwner=new Map();for(const w of rows.filter(w=>w.type==='intuition.problem')){if(!['train','validation','test','unassigned'].includes(w.split))throw TypeError('Invalid dataset split');const goal=Object.fromEntries(Object.entries(w).filter(([key])=>['concept','target','start','known','maxCost'].includes(key)).map(([key,value])=>[key,key==='known'?many(value):value]));episodes.set(w.id.$ref,{id:w.name,group:w.group,split:w.split,family:w.family,seed:w.seed,goal,candidates:[],labels:[]});}
 for(const w of rows.filter(w=>w.type==='intuition.candidate')){const e=episodes.get(w.problem.$ref);if(!e||e.candidates.some(c=>c.id===w.name))throw TypeError('Unknown owner or duplicate candidate name');const roles={};for(const key of ['atom','head','body','from','to','cost','offset','polarity'])if(w[key]!==undefined)roles[key]=key==='body'?many(w[key]):w[key];e.candidates.push({id:w.name,concept:w.concept,roles});candidateOwner.set(w.id.$ref,{episode:e,candidate:w.name});}
 for(const w of rows.filter(w=>w.type==='intuition.label')){const e=episodes.get(w.problem.$ref),owner=candidateOwner.get(w.candidate.$ref);if(!e||owner?.episode!==e||![0,1].includes(w.relevance)||e.labels.some(l=>l.candidate===owner.candidate))throw TypeError('Invalid label ownership');e.labels.push({candidate:owner.candidate,relevance:w.relevance,basis:w.basis,verifier:w.verifier});}return [...episodes.values()];}
