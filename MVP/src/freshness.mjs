/** A live eligibility view: age is evidence metadata, never a domain predicate guessed by the planner. */
import {stableKey} from './terms.mjs';
export function createFreshnessView(state,controls,{clock=()=>Date.now(),startedAt=clock()}={}){
 function fromSource(record,source,seen=new Set()){
  if(!record||seen.has(record.id))return false;seen.add(record.id);
  if(record.mode==='derived'&&record.support.length)return record.support.every(id=>fromSource(state.getRecord(id),source,new Set(seen)));
  return record.source===source;
 }
 function eligible(record,concept=record?.fact?.concept,query,seen=new Set()){
  if(!record?.active||seen.has(record.id))return false;seen.add(record.id);
  const now=clock(),age=controls.get('knowledge.max-age',concept,query),after=controls.get('knowledge.observed-after',concept,query),current=controls.get('knowledge.freshness',concept,query)==='current-run',source=controls.get('knowledge.source',concept,query),time=record.observedAt;
  if(time!==null&&time>now)return false;
  if((age!==null||after!==null||current)&&(time===null||age!==null&&now-time>age||after!==null&&time<after||current&&time<startedAt))return false;
  if(record.mode==='derived'&&record.support.length){
   for(const id of record.support){const support=state.getRecord(id);if(!support?.active||record.source==='inference'&&!eligible(support,support.fact.concept,undefined,new Set(seen)))return false;}
   if(source!==null&&!fromSource(record,source))return false;
  }else if(source!==null&&record.source!==source)return false;
  return true;
 }
 const active=()=>state.active().filter(record=>eligible(record));
 const candidates=pattern=>state.candidates(pattern).filter(record=>eligible(record,pattern?.concept??record.fact.concept));
 const snapshot=()=>{const value=state.exportSnapshot();for(const record of value.records)if(record.active&&!eligible(record))record.active=false;return value;};
 return {...state,get revision(){return state.revision;},active,candidates,eligible,
  findExact:fact=>{const record=state.findExact(fact);return eligible(record)?record:null;},
  getByIdentity:fact=>{const record=state.getByIdentity(fact);return eligible(record)?record:null;},
  exportSnapshot:snapshot,snapshot,
  changesSince:revision=>{const delta=state.changesSince(revision);return {...delta,added:delta.added.filter(record=>eligible(record)),updated:delta.updated.filter(record=>eligible(record))};},
  fingerprint:()=>stableKey(active().map(record=>stableKey(record.fact)).sort()),
  evidenceFingerprint:()=>stableKey(active().map(record=>[record.id,record.observedAt,record.source])),
 };
}
