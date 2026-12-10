import test from 'node:test';import assert from 'node:assert/strict';
import {premiseFact,hornCandidateFromFact,hornInputFromCandidates,hornProofSupportIds} from '../knowledge/relevance-horn.mjs';
import {reasoningToolByName} from '../tools/default/reasoning.mjs';
const goal={concept:'prove',target:'warm',known:['sensor','warm']};
test('canonical import preserves negative premises and indexing hints never become evidence',()=>{
 const negative={id:'n1',concept:'assertion',roles:{atom:'warm',polarity:'negative'}},restored=hornCandidateFromFact({fact:premiseFact(negative,'case')});assert.deepEqual(restored,negative);
 const input=hornInputFromCandidates(goal,[restored]);assert.deepEqual(input.facts,['~warm']);
 const normalized=reasoningToolByName.get('logic.horn.normalize').run(input),closure=reasoningToolByName.get('logic.horn.forward').run(input,{evidence:{normalized:normalized.value}});
 assert.equal(closure.value.entailed,false);assert.ok(!closure.value.closure.includes('warm'));
 assert.deepEqual(hornInputFromCandidates(goal,[]).facts,[]);
});
test('proof support must include actual assertion candidates as well as rule candidates',()=>{
 const candidates=[{id:'f',concept:'assertion',roles:{atom:'sensor',polarity:'positive'}},{id:'r',concept:'rule',roles:{body:['sensor'],head:'warm',polarity:'positive'}}];
 const proof=[{literal:'sensor',rule:'',parents:[]},{literal:'warm',rule:'r',parents:['sensor']}];assert.deepEqual(hornProofSupportIds(proof,candidates),['f','r']);assert.throws(()=>hornProofSupportIds(proof,candidates.slice(1)),/unavailable assertion/);
 assert.throws(()=>hornInputFromCandidates(goal,[{id:'r',concept:'rule',roles:{body:['sensor'],head:'warm',polarity:'negative'}}]),/negation of an implication/);
});
