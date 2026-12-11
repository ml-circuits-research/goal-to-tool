import assert from 'node:assert/strict';
import test from 'node:test';
import {loadCatalog} from '../lib/contracts.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {planNext} from '../lib/planner.mjs';
import {planPartialFrontier} from '../lib/partial-frontier.mjs';

const source=`
@result fact.spec concept="approval" mode="derived"
@result_name fact.slot fact=$result role="name" datatype="string" required=true
@result_key fact.key fact=$result role="name" order=1
@certificate fact.spec concept="certificate" mode="receipt"
@certificate_name fact.slot fact=$certificate role="name" datatype="string" required=true
@inventory fact.spec concept="archive-label" mode="receipt"
@inventory_name fact.slot fact=$inventory role="name" datatype="string" required=true
@read tool.spec name="archive.inspect" handler="inspect" kind="read" cost=1 retries=0 idempotent=true
@name tool.param tool=$read name="name" datatype="string" variable=?name required=true
@available kb.pattern concept="archive-label" name=?name
@effect tool.provide tool=$read pattern=$available
@success tool.outcome tool=$read name="ok" action="continue" applied="none"
@receipt tool.observe outcome=$success pattern=$available required=true
@rule rule.spec name="approval-check"
@needs_cert kb.pattern concept="certificate" name=?name
@rule_cert rule.when rule=$rule order=1 pattern=$needs_cert
@rule_label rule.when rule=$rule order=2 pattern=$available
@rule_guard rule.guard rule=$rule order=1 operator="ne" left=?name right="forbidden"
@answer kb.pattern concept="approval" name=?name
@rule_answer rule.then rule=$rule pattern=$answer
`;

function attempt(name,{denied=false,disabled=false,stop=false}={}){
    const catalog=loadCatalog(source);
    const state=createBeliefState(catalog,denied?[{concept:'certificate',name,polarity:'negative'}]:[]);
    const goal={concept:'approval',name,polarity:'positive'};
    const disabledTools=new Set(disabled?['read']:[]), excluded=new Set();
    const blocked=planNext({catalog,state,goal,disabled:disabledTools,excluded});
    assert.equal(blocked.status,'blocked');
    return planPartialFrontier({catalog,state,goal,blocked,purpose:'task',disabled:disabledTools,excluded,
        limits:{maxDepth:10,maxExpansions:100,maxSolutions:8},frontierLimits:{maxExpansions:100},
        shouldStop:()=>stop,remainingCost:3});
}

test('the same planner acquires independently scoped requirements and respects rule guards and explicit false premises',()=>{
    const plan=attempt('eligible');
    assert.equal(plan.plan.first.tool.name,'archive.inspect');
    assert.deepEqual(plan.plan.first.args,{name:'eligible'});
    assert.equal(plan.discovery.obligation.concept,'approval');
    assert.equal(plan.discovery.demand.concept,'archive-label');
    assert.equal(attempt('forbidden'),null);
    assert.equal(attempt('eligible',{denied:true}),null);
    assert.equal(attempt('eligible',{disabled:true}),null);
    assert.equal(attempt('eligible',{stop:true}),null);
});

test('an anchored free output does not make the observed scope unknown',()=>{
    const catalog=loadCatalog(source+`
@receipt_decision fact.spec concept="decision-record" mode="receipt"
@decision_name fact.slot fact=$receipt_decision role="name" datatype="string" required=true
@decision_value fact.slot fact=$receipt_decision role="value" datatype="string" required=true
@decide tool.spec name="archive.decide" handler="decide" kind="pure" cost=1 retries=0 idempotent=true
@decide_name tool.param tool=$decide name="name" datatype="string" variable=?name required=true
@decide_value tool.output tool=$decide name="value" datatype="string" variable=?value
@decide_cert tool.need tool=$decide order=1 pattern=$needs_cert
@decide_label tool.need tool=$decide order=2 pattern=$available
@decision kb.pattern concept="decision-record" name=?name value=?value
@decide_provide tool.provide tool=$decide pattern=$decision
@decide_ok tool.outcome tool=$decide name="ok" action="continue" applied="none"
@decide_observation tool.observe outcome=$decide_ok pattern=$decision required=true
`);
    const state=createBeliefState(catalog);
    const probe=goal=>planPartialFrontier({catalog,state,goal,blocked:planNext({catalog,state,goal}),
        purpose:'task',disabled:new Set(),excluded:new Set(),limits:{maxDepth:10,maxExpansions:100,maxSolutions:8},
        frontierLimits:{maxExpansions:100},shouldStop:()=>false,remainingCost:3});
    const goal={concept:'decision-record',name:'eligible',polarity:'positive',value:{$var:'answer'}};
    const plan=probe(goal);
    assert.equal(plan?.plan.first.tool.name,'archive.inspect');
    assert.deepEqual(plan.plan.first.args,{name:'eligible'});
    assert.deepEqual(plan.discovery.obligation,goal);
    assert.equal(probe({...goal,name:{$var:'unresolved'}}),null);
    assert.equal(probe({...goal,name:{$ref:'unresolved'}}),null);
});
