/** Bounded reasoning controls. Scores guide work; only checked witnesses prove results. */
import {stableKey} from '../../lib/terms.mjs';
import {PriorityQueue} from '../../lib/priority-queue.mjs';

const copy=value=>structuredClone(value);
const field=(name,datatype,required=true)=>({name,datatype,required});
const answer=(value,summary,{status='ok',complete=true,epistemic='candidate',evidence=[]}={})=>({status,complete,epistemic,value,evidence,summary});
const invalid=message=>answer({reason:message},'The input is invalid: '+message,{status:'invalid',complete:false});
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const cap=(n,fallback,max=100000)=>Number.isSafeInteger(n??fallback)&&(n??fallback)>0&&(n??fallback)<=max?n??fallback:null;
const equal=(a,b)=>stableKey(a)===stableKey(b);
const matches=(pattern,fact)=>record(pattern)&&record(fact)&&Object.entries(pattern).every(([key,value])=>Object.hasOwn(fact,key)&&equal(value,fact[key]));
const entropy=weights=>{const total=weights.reduce((s,x)=>s+x,0);return total?weights.reduce((s,x)=>x?s-x/total*Math.log2(x/total):s,0):0;};
const define=(name,family,description,inputFields,run,sample,extra={})=>({name,family,description,inputFields,run,sample:{input:sample},kind:'pure',semantics:description,limits:'Finite input, explicit work caps; heuristic scores are not truth or completeness certificates.',...extra});

export function goalGap(input){
 if(!Array.isArray(input.goals)||!Array.isArray(input.facts)||input.goals.length>10000||input.facts.length>10000)return invalid('goals and facts must be bounded record lists');
 const supported=[],missing=[];
 for(const [index,goal]of input.goals.entries()){if(!record(goal))return invalid('each goal must be a record');const support=input.facts.findIndex(f=>matches(goal,f));(support<0?missing:supported).push({index,goal,...(support>=0?{support}:{})});}
 return answer({supported,missing,missingCount:missing.length},missing.length+' of '+input.goals.length+' requested patterns lack a match in the supplied evidence.',{epistemic:'observed',evidence:supported.map(x=>({goal:x.index,fact:x.support}))});
}

export function backwardRelevance(input){
 const limit=cap(input.maxNodes,1000,100000);
 if(typeof input.goal!=='string'||!Array.isArray(input.rules)||!Array.isArray(input.facts)||!limit||input.rules.length>100000||input.facts.length>100000)return invalid('a goal, bounded Horn rules, facts and positive maxNodes are required');
 const byHead=new Map();
 for(const [index,rule]of input.rules.entries()){if(!record(rule)||typeof rule.head!=='string'||!Array.isArray(rule.body)||rule.body.some(x=>typeof x!=='string'))return invalid('each Horn rule needs head and string body');const rows=byHead.get(rule.head)??[];rows.push({...rule,id:rule.id??'rule_'+index});byHead.set(rule.head,rows);}
 const pending=[input.goal],seen=new Set(),ruleIds=new Set();let examined=0;
 while(pending.length&&examined<limit){const atom=pending.pop();if(seen.has(atom))continue;seen.add(atom);examined++;for(const rule of byHead.get(atom)??[]){ruleIds.add(rule.id);for(const parent of rule.body)if(!seen.has(parent))pending.push(parent);}}
 const facts=input.facts.filter(x=>seen.has(x)),complete=!pending.length;
 return answer({atoms:[...seen].sort(),facts,rules:[...ruleIds].sort(),frontier:pending,examined},'The backward slice contains '+facts.length+' supplied facts and '+ruleIds.size+' rules.'+(complete?'':' The slice budget was reached.'),{status:complete?'ok':'partial',complete,epistemic:'candidate'});
}

export function rankObligations(input){
 if(!Array.isArray(input.obligations)||input.obligations.length>10000)return invalid('obligations must be a bounded list');
 const ranked=[];
 for(const [at,item]of input.obligations.entries()){
  if(!record(item)||typeof item.id!=='string'||!finite(item.cost)||item.cost<=0||!finite(item.expectedGain)||item.expectedGain<0)return invalid('each obligation needs id, positive cost and nonnegative expectedGain');
  const blockers=item.blockers??0,risk=item.risk??0;
  if(!finite(blockers)||blockers<0||!finite(risk)||risk<0)return invalid('blockers and risk must be nonnegative');
  ranked.push({...copy(item),score:item.expectedGain/(item.cost*(1+blockers+risk)),order:at});
 }
 ranked.sort((a,b)=>b.score-a.score||a.order-b.order);
 return answer({ranked,criterion:'expectedGain / (cost * (1 + blockers + risk))'},'The obligations are ordered by the declared gain, cost, blockers and risk.');
}

export function informationGain(input){
 if(!Array.isArray(input.hypotheses)||!Array.isArray(input.questions)||input.hypotheses.length>10000||input.questions.length>1000)return invalid('bounded hypotheses and questions are required');
 const weights=new Map();for(const h of input.hypotheses){if(!record(h)||typeof h.id!=='string'||weights.has(h.id)||!finite(h.weight)||h.weight<0)return invalid('hypotheses need distinct IDs and nonnegative weights');weights.set(h.id,h.weight);}
 const total=[...weights.values()].reduce((a,b)=>a+b,0);if(!finite(total)||total<=0)return invalid('the hypotheses need finite positive total weight');
 const before=entropy([...weights.values()]),ranked=[],questionIds=new Set();
 for(const q of input.questions){
  if(!record(q)||typeof q.id!=='string'||questionIds.has(q.id)||!Array.isArray(q.answers))return invalid('each question needs a distinct id and answer partitions');
  questionIds.add(q.id);
  const seen=new Set();let after=0;
  for(const partition of q.answers){if(!record(partition)||!Array.isArray(partition.ids)||new Set(partition.ids).size!==partition.ids.length||partition.ids.some(id=>!weights.has(id)||seen.has(id)))return invalid('answer partitions must be disjoint known IDs');partition.ids.forEach(id=>seen.add(id));const w=partition.ids.map(id=>weights.get(id));after+=w.reduce((a,b)=>a+b,0)/total*entropy(w);}
  if(seen.size!==weights.size)return invalid('answer partitions must cover all hypotheses');
  const cost=q.cost??1;if(!finite(cost)||cost<=0)return invalid('question cost must be positive');
  const gainBits=before-after,score=gainBits/cost;if(!finite(gainBits)||!finite(score))return invalid('information gain and gain per cost must remain finite');
  ranked.push({id:q.id,gainBits,cost,score});
 }
 ranked.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 return answer({beforeBits:before,ranked},ranked.length?'The highest expected information gain per cost is question '+ranked[0].id+'.':'No question was supplied.',{epistemic:'entailed'});
}

function graphModel(input){
 if(!Array.isArray(input.nodes)||input.nodes.length>10000||new Set(input.nodes).size!==input.nodes.length||input.nodes.some(x=>typeof x!=='string')||!Array.isArray(input.edges)||input.edges.length>100000)throw Error('bounded distinct string nodes and edges are required');
 const nodes=new Set(input.nodes),adj=new Map(input.nodes.map(n=>[n,[]])),edgeMap=new Map(),edgeRows=new Map();
 if(!nodes.has(input.start)||!nodes.has(input.goal))throw Error('start and goal must be declared nodes');
 for(const edge of input.edges){const cost=edge.cost??1;if(!nodes.has(edge.from)||!nodes.has(edge.to)||!finite(cost)||cost<0)throw Error('each edge needs declared endpoints and a nonnegative finite cost');const key=stableKey([edge.from,edge.to]),prior=edgeRows.get(key);if(prior)prior.cost=Math.min(cost,prior.cost);else{const row={to:edge.to,cost};edgeRows.set(key,row);adj.get(edge.from).push(row);}edgeMap.set(key,edgeRows.get(key).cost);}
 const signature=stableKey([input.nodes,input.edges,input.start,input.goal]);return {nodes,adj,edgeMap,signature};
}

function validPath(path,model,start,end){
 if(!Array.isArray(path)||!path.length||path[0]!==start||path.at(-1)!==end||path.length>10001)return null;
 let cost=0;for(let i=1;i<path.length;i++){const edge=model.edgeMap.get(stableKey([path[i-1],path[i]]));if(edge===undefined)return null;cost+=edge;}
 return Number.isFinite(cost)?cost:null;
}

/** Resumable best-first witness search. A returned path is checked independently.
 * Serialized frontiers belong to trusted application storage. A frontier is not
 * a certificate of optimality or global absence of paths.
 */
export function frontierStep(input,context={}){
 try{
  const model=graphModel(input),limit=cap(input.expansions,32,100000),maxFrontier=cap(input.maxFrontier,10000,100000);
  if(!limit||!maxFrontier)return invalid('expansions and maxFrontier must be positive bounded integers');
  const timeMs=input.timeMs??1000,weight=input.weight??1,heuristic=input.heuristic??{};
  if(!finite(timeMs)||timeMs<0||!finite(weight)||weight<0||!record(heuristic)||Object.values(heuristic).some(x=>!finite(x)||x<0))return invalid('time, weight and heuristic estimates must be finite and nonnegative');
  const now=context.monotonicClock??(()=>globalThis.performance?.now()??Date.now()),started=now();
  const prior=input.frontier;let sequence=0,totalExpanded=0,discarded=0;const best=new Map(),queue=new PriorityQueue((a,b)=>(a.cost+weight*(heuristic[a.node]??0))-(b.cost+weight*(heuristic[b.node]??0))||a.order-b.order);
  if(prior!==undefined){
   if(!record(prior)||prior.format!==1||prior.signature!==model.signature||!Array.isArray(prior.open)||!Array.isArray(prior.best)||prior.open.length>maxFrontier||prior.best.length>model.nodes.size||!Number.isSafeInteger(prior.expanded)||prior.expanded<0)return invalid('the frontier does not match this problem or its budget');
   totalExpanded=prior.expanded;discarded=prior.discarded??0;if(!Number.isSafeInteger(discarded)||discarded<0)return invalid('invalid discarded frontier count');
   for(const row of prior.best){if(!model.nodes.has(row.node)||!finite(row.cost)||row.cost<0)return invalid('invalid retained best cost');best.set(row.node,row.cost);}
   for(const row of prior.open){const cost=validPath(row.path,model,input.start,row.node);if(cost===null||cost!==row.cost)return invalid('a retained frontier path is not a valid witness');queue.push({node:row.node,cost,path:[...row.path],order:sequence++});}
  }else{best.set(input.start,0);queue.push({node:input.start,cost:0,path:[input.start],order:sequence++});}
  let expanded=0,found=null,stopped='work-budget';
  while(queue.size&&expanded<limit){
   if(now()-started>=timeMs){stopped='time-budget';break;}
   const current=queue.pop();if(current.cost>(best.get(current.node)??Infinity))continue;
   if(current.node===input.goal){found=current;break;}
   expanded++;totalExpanded++;
   for(const edge of model.adj.get(current.node)){
    const cost=current.cost+edge.cost;if(!Number.isFinite(cost))return invalid('path cost overflows finite arithmetic');
    if(cost>=(best.get(edge.to)??Infinity))continue;
    if(queue.size>=maxFrontier){discarded++;continue;}
    best.set(edge.to,cost);queue.push({node:edge.to,cost,path:[...current.path,edge.to],order:sequence++});
   }
  }
  const open=[];while(queue.size)open.push(queue.pop());
  const frontier={format:1,signature:model.signature,open:open.map(({node,cost,path})=>({node,cost,path})),best:[...best].map(([node,cost])=>({node,cost})),expanded:totalExpanded,discarded};
  if(found){const checked=validPath(found.path,model,input.start,input.goal);if(checked!==found.cost)throw Error('Path certificate failed');return answer({solved:true,path:found.path,cost:found.cost,expanded,totalExpanded,frontier,optimal:false,exhaustive:false},'A checked path reaches '+input.goal+' with cost '+found.cost+'.',{epistemic:'entailed',evidence:found.path.slice(1).map((node,i)=>({from:found.path[i],to:node}))});}
  const canContinue=open.length>0;
  return answer({solved:false,path:[],expanded,totalExpanded,frontier,canContinue,reason:canContinue?stopped:'frontier-exhausted',optimal:false,exhaustive:false},'Expanded '+expanded+' '+(expanded===1?'state':'states')+' in this slice; '+open.length+' frontier '+(open.length===1?'state remains':'states remain')+'. The goal has not been established.',{status:canContinue?'partial':'not-found',complete:false,epistemic:'observed'});
 }catch(error){return invalid(error.message);}
}

export function assessProgress(input){
 if(!record(input.before)||!record(input.after))return invalid('before and after counters are required');
 const keys=['proved','eliminated','expanded','retrieved','unresolved'],delta={};
 for(const key of keys){const a=input.before[key]??0,b=input.after[key]??0;if(!Number.isSafeInteger(a)||a<0||!Number.isSafeInteger(b)||b<0)return invalid('progress counters must be nonnegative integers');delta[key]=b-a;}
 const useful=delta.proved>0||delta.eliminated>0||delta.expanded>0||delta.retrieved>0||delta.unresolved<0;
 return answer({delta,useful,goalEstablished:input.goalEstablished===true},useful?'The recorded work changed at least one progress measure.':'No measured progress occurred in this slice.',{epistemic:'observed'});
}

export function chooseStrategy(input,context={}){
 const strategies=input.strategies??context.strategyKnowledge;
 if(!Array.isArray(strategies)||strategies.length>1000)return invalid('strategies must come from a bounded declared strategy table');
 const available=input.budget??Infinity;if(available!==Infinity&&(!finite(available)||available<0))return invalid('budget must be nonnegative');
 const ranked=[];
 for(const item of strategies){if(typeof item.name!=='string'||!finite(item.cost)||item.cost<=0||!finite(item.expectedGain)||item.expectedGain<0)return invalid('each strategy needs name, cost and expectedGain');if(item.cost>available||item.enabled===false)continue;const applicability=item.for===undefined||item.for===input.problemType;if(!applicability)continue;ranked.push({name:item.name,score:item.expectedGain/item.cost,cost:item.cost,reason:item.reason??'declared gain per cost'});}
 ranked.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
 return answer({ranked,selected:ranked[0]?.name??null},ranked.length?'Try '+ranked[0].name+' under the declared cost model.':'No declared strategy fits the current budget.',{status:ranked.length?'ok':'not-found',complete:ranked.length>0});
}

function normalizeRankedPool(output,candidates,limit){
 if(!record(output)||!Array.isArray(output.candidates)||output.candidates.length>limit||
    !Number.isSafeInteger(output.examined)||output.examined<output.candidates.length||output.examined>candidates.length||
    typeof output.modelId!=='string'||!output.modelId.trim()||output.modelId.length>256)throw TypeError('Invalid premise ranker result');
 const available=new Map();
 for(const candidate of candidates){
  const key=stableKey(candidate),entries=available.get(key)??[];
  if(!available.has(key))available.set(key,entries);
  entries.push(candidate);
 }
 const ranked=output.candidates.map((entry,index)=>{
  if(!record(entry)||!record(entry.candidate)||!finite(entry.score))throw TypeError('Each proposed premise requires a finite score');
  const originals=available.get(stableKey(entry.candidate));
  if(!originals?.length)throw TypeError('The ranker proposed a premise outside the supplied pool');
  return {candidate:originals.pop(),score:entry.score,rank:index+1};
 });
 return {candidates:ranked,examined:output.examined,modelId:output.modelId};
}

async function intuition(input,context){
 const ranker=context.intuitionRanker;
 if(!ranker&&!context.intuitionModel)return invalid('a validated intuition model must be supplied by the host');
 if(!record(input.goal)||!Array.isArray(input.candidates)||input.candidates.length>10000)return invalid('a goal and at most 10000 candidates are required');
 const limit=cap(input.limit,16,10000);if(!limit)return invalid('limit must be positive');
 let ranked;
 if(ranker){
  if(typeof ranker!=='function')return invalid('the host must supply a callable premise ranker');
  const {goal,candidates}=input;
  if(!candidates.every(record))return invalid('each premise candidate must be a record');
  try{
   context.signal?.throwIfAborted();
   const output=await ranker({...copy({goal,candidates}),limit,signal:context.signal});
   context.signal?.throwIfAborted();
   ranked=normalizeRankedPool(output,candidates,limit);
  }catch(error){
   if(context.signal?.aborted)throw error;
   return invalid(error instanceof Error?error.message:'Premise ranking failed');
  }
 }else{
  const {rankCandidates}=await import('../../lib/intuition/index.mjs');
  ranked=rankCandidates({goal:input.goal,candidates:input.candidates,model:context.intuitionModel,limit});
 }
 return answer({ranked:ranked.candidates,examined:ranked.examined,modelId:ranked.modelId,retrievalComplete:false},'Ranked '+ranked.examined+' retrieved candidates; '+ranked.candidates.length+' are proposed for symbolic checking.',{epistemic:'candidate'});
}

async function feedback(input,context){
 if(!context.feedbackRecorder)return invalid('the host must supply a verified feedback recorder');
 if(typeof context.operationId!=='string')return invalid('an operation identity is required');
 const saved=await context.feedbackRecorder(input,{operationId:context.operationId});
 return answer(record(saved)?saved:{recorded:true},'The feedback event was recorded for offline preparation.',{epistemic:'observed'});
}

function renderProgress(input,context){
 const work=context.evidence?.search;if(!record(work)||typeof work.solved!=='boolean')return invalid('a search observation is required');
 const summary=work.solved?'A checked path is '+work.path.join(' → ')+', with cost '+work.cost+'.':'The goal is not established. I expanded '+work.totalExpanded+' '+(work.totalExpanded===1?'state':'states')+' and retained '+work.frontier.open.length+' frontier '+(work.frontier.open.length===1?'state':'states')+'. '+(work.canContinue?'Reply: Continue.':'Please change the problem or supply another route.');
 return answer({text:summary,goalEstablished:work.solved,continuationAvailable:!work.solved&&work.canContinue===true,work:copy(work)},summary,{epistemic:'summary'});
}

const graphSample={nodes:['a','b','c','d'],edges:[{from:'a',to:'b',cost:1},{from:'b',to:'c',cost:1},{from:'c',to:'d',cost:1}],start:'a',goal:'d',expansions:1};
export const guidanceTools=[
 define('guidance.goal-gap','metareasoning','Compare requested patterns with supplied evidence and retain exact witness indices.',[field('goals','Records'),field('facts','Records')],goalGap,{goals:[{concept:'ready',name:'a'},{concept:'ready',name:'b'}],facts:[{concept:'ready',name:'a'}]}),
 define('guidance.backward-relevance','retrieval','Compute a bounded backward Horn dependency slice; select candidate premises, not proved consequences.',[field('goal','string'),field('facts','Strings'),field('rules','Records'),field('maxNodes','integer',false)],backwardRelevance,{goal:'z',facts:['a','noise'],rules:[{id:'r',head:'z',body:['a']}]}),
 define('guidance.rank-obligations','metareasoning','Order subgoals by an explicit expected gain/cost heuristic with blockers and risk.',[field('obligations','Records')],rankObligations,{obligations:[{id:'inspect',cost:1,expectedGain:2},{id:'expand',cost:5,expectedGain:1}]}),
 define('guidance.information-gain','metareasoning','Calculate entropy reduction of complete disjoint answer partitions of weighted hypotheses.',[field('hypotheses','Records'),field('questions','Records')],informationGain,{hypotheses:[{id:'h1',weight:1},{id:'h2',weight:1}],questions:[{id:'check-a',answers:[{value:'yes',ids:['h1']},{value:'no',ids:['h2']}]}]}),
 define('guidance.frontier-step','search','Perform a bounded best-first search slice and retain its frontier. Independently validate any returned path.',[field('nodes','Strings'),field('edges','Records'),field('start','string'),field('goal','string'),field('frontier','Record',false),field('expansions','integer',false),field('maxFrontier','integer',false),field('heuristic','Record',false),field('weight','number',false),field('timeMs','number',false)],frontierStep,{...graphSample,expansions:10}),
 define('guidance.progress-assess','metareasoning','Compare explicit progress counters without equating a heuristic improvement with task completion.',[field('before','Record'),field('after','Record'),field('goalEstablished','boolean',false)],assessProgress,{before:{expanded:0,unresolved:2},after:{expanded:3,unresolved:1}}),
 define('guidance.choose-strategy','metareasoning','Select an applicable declared strategy under a cost budget; report the heuristic used.',[field('problemType','string'),field('strategies','Records',false),field('budget','number',false)],chooseStrategy,{problemType:'proof',budget:5,strategies:[{name:'deduce',for:'proof',cost:2,expectedGain:4},{name:'ask',for:'proof',cost:8,expectedGain:4}]}),
 define('intuition-relevance','retrieval','Rerank a bounded candidate pool with the trained CPU neural model; return suggestions for formal checking.',[field('goal','Record'),field('candidates','Records'),field('limit','integer',false)],intuition,{goal:{concept:'route',start:'a',target:'c',entities:['a','c']},candidates:[{id:'e1',concept:'edge',roles:{from:'a',to:'b',cost:1}},{id:'e2',concept:'edge',roles:{from:'b',to:'c',cost:1}},{id:'n1',concept:'color',roles:{entity:'a',value:'red'}}],limit:2}),
 define('intuition.feedback-record','learning','Record an explicitly verified or unknown feedback event for offline training preparation.',[field('event','Record')],feedback,{event:{kind:'begin',episode:{id:'sample_episode',group:'sample',goal:{concept:'prove',target:'warm',known:[]},candidates:[{id:'f1',concept:'assertion',roles:{atom:'sensor'}},{id:'r1',concept:'rule',roles:{body:['sensor'],head:'warm'}}]}}},{kind:'write'}),
 define('answer.progress-cnl','communication','Render a search observation as an English answer or an explicit intermediate contribution.',[field('nodes','Strings'),field('edges','Records'),field('start','string'),field('goal','string'),field('expansions','integer',false),field('frontier','Record',false)],renderProgress,graphSample,{dependencies:[{tool:'guidance.frontier-step',as:'search',allowPartial:true}]}),
];
