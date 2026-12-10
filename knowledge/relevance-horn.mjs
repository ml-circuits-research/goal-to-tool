/** Explicit canonical mapping from stored premises to rank candidates and ground Horn inputs. */
import {unboxData} from '../lib/terms.mjs';
export const hornPremiseSchemaText=`
@premise fact.spec concept="premise" mode="state"
@premise_id fact.slot fact=$premise role="identity" datatype="string" required=true
@premise_problem fact.slot fact=$premise role="problem" datatype="string" required=true
@premise_kind fact.slot fact=$premise role="kind" datatype="string" required=true
@premise_head fact.slot fact=$premise role="head" datatype="string" required=true
@premise_body fact.slot fact=$premise role="body" datatype="Strings" required=true
@premise_sign fact.slot fact=$premise role="sign" datatype="string" required=true
@premise_key fact.key fact=$premise role="identity" order=1
`;
export function premiseFact(candidate,problem){
 if(!['assertion','rule'].includes(candidate?.concept)||!['positive','negative'].includes(candidate.roles.polarity??'positive'))throw TypeError('Expected a signed ground Horn premise');
 return {concept:'premise',identity:candidate.id,problem,kind:candidate.concept,head:candidate.roles.head??candidate.roles.atom,body:candidate.roles.body??[],sign:candidate.roles.polarity??'positive'};
}
export function hornCandidateFromFact({fact}){
 if(fact?.concept!=='premise')return null;
 if(!['assertion','rule'].includes(fact.kind)||!['positive','negative'].includes(fact.sign))throw TypeError('Unknown stored premise semantics');
 return {id:fact.identity,concept:fact.kind,roles:{...(fact.kind==='rule'?{head:fact.head,body:unboxData(fact.body)}:{atom:fact.head}),polarity:fact.sign}};
}
const literal=(atom,polarity)=>polarity==='negative'?(atom.startsWith('~')?atom.slice(1):'~'+atom):atom;
export function hornInputFromCandidates(goal,candidates){
 if(goal?.concept!=='prove'||typeof goal.target!=='string')throw TypeError('A Horn proof goal is required');
 const facts=[],rules=[];
 for(const candidate of candidates){
  if(candidate.concept==='assertion')facts.push(literal(candidate.roles.atom,candidate.roles.polarity));
  else if(candidate.concept==='rule'){
   if(candidate.roles.polarity==='negative')throw TypeError('The negation of an implication is outside this Horn adapter');
   rules.push({id:candidate.id,when:candidate.roles.body,then:candidate.roles.head});
  }else throw TypeError('Unsupported candidate in Horn adapter');
 }
 // goal.known is an indexing hint. Only actually supplied assertion candidates
 // establish premises; otherwise relevance selection could fabricate evidence.
 return {facts:[...new Set(facts)],rules,query:goal.target};
}
export function hornProofSupportIds(proof,candidates){
 const ids=new Set();
 for(const step of proof){
  if(step.rule){if(!candidates.some(c=>c.id===step.rule&&c.concept==='rule'))throw Error('Proof refers to an unavailable rule');ids.add(step.rule);}
  else{const fact=candidates.find(c=>c.concept==='assertion'&&literal(c.roles.atom,c.roles.polarity)===step.literal);if(!fact)throw Error('Proof refers to an unavailable assertion');ids.add(fact.id);}
 }
 return [...ids];
}
