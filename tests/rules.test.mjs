import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog} from '../lib/contracts.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {saturate} from '../lib/inference.mjs';
import {guardsHold} from '../knowledge/knowledge.mjs';

const FACTS=`
@score fact.spec concept="score" mode="state"
@score_theme fact.slot fact=$score role="theme" datatype="text" required=true
@score_quantity fact.slot fact=$score role="quantity" datatype="integer" required=true
@score_key fact.key fact=$score role="theme" order=1
@membership fact.spec concept="membership" mode="state"
@membership_theme fact.slot fact=$membership role="theme" datatype="text" required=true
@membership_topic fact.slot fact=$membership role="topic" datatype="text" required=true
@membership_key_1 fact.key fact=$membership role="theme" order=1
@membership_key_2 fact.key fact=$membership role="topic" order=2
@blocked fact.spec concept="blocked" mode="state"
@blocked_theme fact.slot fact=$blocked role="theme" datatype="text" required=true
@blocked_key fact.key fact=$blocked role="theme" order=1
@eligible fact.spec concept="eligible" mode="derived"
@eligible_theme fact.slot fact=$eligible role="theme" datatype="text" required=true
@eligible_topic fact.slot fact=$eligible role="topic" datatype="text" required=true
@eligible_key_1 fact.key fact=$eligible role="theme" order=1
@eligible_key_2 fact.key fact=$eligible role="topic" order=2
@approved fact.spec concept="approved" mode="derived"
@approved_theme fact.slot fact=$approved role="theme" datatype="text" required=true
@approved_key fact.key fact=$approved role="theme" order=1
@decision fact.spec concept="decision" mode="derived"
@decision_theme fact.slot fact=$decision role="theme" datatype="text" required=true
@decision_property fact.slot fact=$decision role="property" datatype="text" required=true
@decision_key fact.key fact=$decision role="theme" order=1
`;
const ELIGIBILITY=`
@eligibility rule.spec name="score-qualified-membership"
@r_member rule.when rule=$eligibility order=1 pattern=$p_member
@r_score rule.when rule=$eligibility order=2 pattern=$p_score
@r_minimum rule.guard rule=$eligibility order=1 operator="ge" left=?score right=10
@r_eligible rule.then rule=$eligibility pattern=$p_eligible
@p_member sg.pattern concept="membership" theme=?person topic=?group
@p_score sg.pattern concept="score" theme=?person quantity=?score
@p_eligible sg.pattern concept="eligible" theme=?person topic=?group
`;
const APPROVAL=`
@approval rule.spec name="explicitly-unblocked-staff"
@r_eligible_staff rule.when rule=$approval order=1 pattern=$p_staff
@r_unblocked rule.when rule=$approval order=2 pattern=$p_unblocked
@r_approved rule.then rule=$approval pattern=$p_approved
@p_staff sg.pattern concept="eligible" theme=?person topic="staff"
@p_unblocked sg.pattern concept="blocked" theme=?person polarity="negative"
@p_approved sg.pattern concept="approved" theme=?person
`;
const CATALOG=FACTS+ELIGIBILITY+APPROVAL;
const person=(theme,score)=>[{concept:'membership',theme,topic:'staff'},{concept:'score',theme,quantity:score}];
const confirmed=(state,concept)=>state.active().filter(record=>record.fact.concept===concept);

test('safe rules join confirmed facts, apply numeric guards and expose grounded proof provenance',()=>{
 const catalog=loadCatalog(CATALOG),state=createBeliefState(catalog,[...person('alice',12),...person('bob',7),{concept:'blocked',theme:'alice',polarity:'negative'}]);
 const run=saturate(catalog,state);
 assert.equal(run.status,'ok',run.detail);assert.equal(run.added.length,2);assert.equal(run.rounds,3);
 assert.deepEqual(confirmed(state,'eligible').map(record=>record.fact.theme),['alice']);
 assert.deepEqual(confirmed(state,'approved').map(record=>record.fact.theme),['alice']);
 const eligibility=run.derivations.find(proof=>proof.rule==='eligibility'),approval=run.derivations.find(proof=>proof.rule==='approval');
 assert.ok(eligibility&&approval);assert.equal(eligibility.conclusion.topic,'staff');assert.equal(eligibility.support.length,2);
 const eligibleId=confirmed(state,'eligible')[0].id;assert.ok(approval.support.includes(eligibleId));
 assert.deepEqual(confirmed(state,'eligible')[0].support,eligibility.support);
});

test('missing negative evidence stays unknown, while explicit negative facts enable the rule',()=>{
 const catalog=loadCatalog(CATALOG),state=createBeliefState(catalog,person('alice',12));
 assert.equal(saturate(catalog,state).status,'ok');assert.equal(confirmed(state,'approved').length,0);assert.equal(confirmed(state,'blocked').length,0);
 state.integrate([{concept:'blocked',theme:'alice',polarity:'negative'}]);
 assert.equal(saturate(catalog,state).status,'ok');assert.equal(confirmed(state,'approved').length,1);
 state.integrate([{concept:'blocked',theme:'alice',polarity:'positive'}]);
 assert.equal(confirmed(state,'approved').length,0);assert.equal(saturate(catalog,state).status,'ok');assert.equal(confirmed(state,'approved').length,0);
});

test('one atomic inference round retains independent supports for different conclusions',()=>{
 const catalog=loadCatalog(FACTS+ELIGIBILITY),state=createBeliefState(catalog,[...person('alice',12),...person('bob',14)]);
 const run=saturate(catalog,state);assert.equal(run.status,'ok');assert.equal(run.added.length,2);
 const a=confirmed(state,'eligible').find(record=>record.fact.theme==='alice'),b=confirmed(state,'eligible').find(record=>record.fact.theme==='bob');
 assert.equal(a.support.length,2);assert.equal(b.support.length,2);assert.ok(a.support.every(id=>!b.support.includes(id)));
 state.integrate([{concept:'score',theme:'alice',quantity:2}]);
 assert.deepEqual(confirmed(state,'eligible').map(record=>record.fact.theme),['bob']);
 assert.equal(saturate(catalog,state).status,'ok');assert.deepEqual(confirmed(state,'eligible').map(record=>record.fact.theme),['bob']);
});

test('replacement invalidates an inferred chain transitively and re-saturation does not invent its former conclusion',()=>{
 const catalog=loadCatalog(CATALOG),state=createBeliefState(catalog,[...person('alice',12),{concept:'blocked',theme:'alice',polarity:'negative'}]);
 assert.equal(saturate(catalog,state).status,'ok');assert.equal(confirmed(state,'approved').length,1);
 state.integrate([{concept:'score',theme:'alice',quantity:1}]);
 assert.equal(confirmed(state,'eligible').length,0);assert.equal(confirmed(state,'approved').length,0);
 const run=saturate(catalog,state);assert.equal(run.status,'ok');assert.equal(run.added.length,0);
});

test('conflicting functional conclusions abort their whole inference round',()=>{
 const conflicts=`
@allow rule.spec name="allow"
@allow_when rule.when rule=$allow order=1 pattern=$p_score
@allow_then rule.then rule=$allow pattern=$p_allow
@p_allow sg.pattern concept="decision" theme=?person property="allow"
@deny rule.spec name="deny"
@deny_when rule.when rule=$deny order=1 pattern=$p_score
@deny_then rule.then rule=$deny pattern=$p_deny
@p_deny sg.pattern concept="decision" theme=?person property="deny"
`;
 const catalog=loadCatalog(FACTS+ELIGIBILITY+conflicts),state=createBeliefState(catalog,person('alice',12)),before=state.history(),revision=state.revision;
 const run=saturate(catalog,state);assert.equal(run.status,'invalid_knowledge');assert.match(run.detail,/Conflicting derived identity/);
 assert.equal(run.added.length,0);assert.equal(state.revision,revision);assert.deepEqual(state.history(),before);
});

test('inference budgets do not install an arbitrary prefix of a partially explored round',()=>{
 const catalog=loadCatalog(FACTS+ELIGIBILITY);
 for(const limits of [{maxMatches:1},{maxDerived:1}]){
  const state=createBeliefState(catalog,[...person('alice',12),...person('bob',14)]),before=state.history();
  const run=saturate(catalog,state,limits);assert.equal(run.status,'budget');assert.equal(run.added.length,0);assert.deepEqual(state.history(),before);
 }
 const state=createBeliefState(catalog,person('alice',12)),run=saturate(catalog,state,{maxRounds:1});
 assert.equal(run.status,'budget');assert.equal(run.rounds,1);assert.equal(run.added.length,1);assert.equal(confirmed(state,'eligible').length,1);
 assert.equal(saturate(catalog,state).status,'ok');
});

test('a recursive rule cycle without seed facts proves nothing and a seeded cycle reaches a fixed point',()=>{
 const cycle=`
@forward rule.spec name="forward"
@forward_when rule.when rule=$forward order=1 pattern=$p_approved
@forward_then rule.then rule=$forward pattern=$p_yes
@backward rule.spec name="backward"
@backward_when rule.when rule=$backward order=1 pattern=$p_yes
@backward_then rule.then rule=$backward pattern=$p_approved
@p_approved sg.pattern concept="approved" theme=?person
@p_yes sg.pattern concept="decision" theme=?person property="yes"
`;
 const catalog=loadCatalog(FACTS+cycle),empty=createBeliefState(catalog);
 const none=saturate(catalog,empty);assert.equal(none.status,'ok');assert.equal(none.added.length,0);
 const seeded=createBeliefState(catalog,[{concept:'approved',theme:'alice'}]),run=saturate(catalog,seeded);
 assert.equal(run.status,'ok');assert.equal(run.added.length,1);assert.equal(confirmed(seeded,'decision')[0].fact.property,'yes');
});

test('unsafe heads, unbound guard variables, absent bodies, missing owners and variable metadata are rejected',()=>{
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY.replace('concept="eligible" theme=?person topic=?group','concept="eligible" theme=?unknown topic=?group')),/unbound.*unknown/);
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY.replace('left=?score','left=?unknown')),/unbound.*unknown/);
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY.replace('@p_eligible sg.pattern concept="eligible" theme=?person topic=?group','@p_eligible sg.pattern concept="score" theme=?person quantity=?score')),/mode derived/);
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY.replace('concept="eligible" theme=?person topic=?group','concept="eligible" theme=?person')),/missing (?:required role|identity) topic/);
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY.replace(/^@r_member rule.when.*\n/m,'').replace(/^@r_score rule.when.*\n/m,'')),/at least one/);
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY+'\n@orphan rule.when rule=$missing order=1 pattern=$p_score\n'),/Rule owner/);
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY.replace('name="score-qualified-membership"','name=?unbound')),/metadata/);
 assert.throws(()=>loadCatalog(FACTS+ELIGIBILITY.replace('left=?score','left=$p_score')),/wire references/);
});

test('guards compare exact values, avoid numeric coercion and treat speculative values explicitly',()=>{
 const variable=name=>({$var:name}),numeric=[{operator:'ge',left:variable('score'),right:10}];
 assert.equal(guardsHold(numeric,new Map([['score',12]])),true);assert.equal(guardsHold(numeric,new Map([['score','12']])),false);
 assert.equal(guardsHold(numeric,new Map()),false);assert.equal(guardsHold(numeric,new Map(),{optimistic:true}),true);
 const membership=[{operator:'member',left:variable('item'),right:variable('items')}];
 assert.equal(guardsHold(membership,new Map([['item','a'],['items',{$data:['a','b']}]])),true);
 assert.equal(guardsHold(membership,new Map([['item',{$data:{id:1}}],['items',{$data:[{id:1},{id:2}]}]])),true);
 assert.equal(guardsHold(membership,new Map([['item','a'],['items','abc']])),false);
 assert.equal(guardsHold([{operator:'eq',left:variable('a'),right:variable('b')}],new Map([['a',1],['b','1']])),false);
});
