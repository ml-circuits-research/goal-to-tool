import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCatalog} from '../lib/contracts.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {parseContext} from '../lib/observations.mjs';
import {compileRequest,nextObjective} from '../lib/goals.mjs';
import {planGlobal,conflictingGoals,supportsGlobalGoals,globalModelCoverage} from '../lib/global-planner.mjs';
import {runGlobalExample} from '../examples/global/run.mjs';
import {validateProgress} from '../lib/progress.mjs';
const read=name=>readFile(new URL('../examples/global/'+name,import.meta.url),'utf8');
const text=await read('catalog.sop'),context=await read('context.sop'),requestText=await read('request.sop');
const catalog=loadCatalog(text),initial=()=>createBeliefState(catalog,parseContext(context));
const goals=[{concept:'service',theme:'api',property:'running'},{concept:'database',theme:'db',property:'migrated'}];

test('nextObjective retains every grounded want, including already-supported conjuncts',()=>{
 const request=compileRequest(requestText,catalog),world=initial(),objective=nextObjective(request,catalog,world);
 assert.equal(objective.ready,false);assert.equal(objective.goals.length,2);assert.equal(objective.missing.length,2);
 world.integrate([{concept:'service',theme:'api',property:'running'}]);const next=nextObjective(request,catalog,world);
 assert.equal(next.goals.length,2);assert.equal(next.missing.length,1);assert.equal(next.goal.concept,'database');
 assert.equal(next.trace.find(row=>row.source==='task.want_1').state,'supported');
});

test('uniform-cost search jointly orders migration before service start without changing actual beliefs',()=>{
 const state=initial(),before=state.exportSnapshot(),plan=planGlobal({catalog,state,goals});
 assert.equal(plan.status,'planned',plan.detail);assert.equal(plan.cost,2);assert.equal(plan.complete,true);
 assert.deepEqual(plan.nodes.map(node=>node.tool.name),['database.migrate','service.start']);
 assert.deepEqual(plan.nodes[1].depends,['call_1']);assert.deepEqual(state.exportSnapshot(),before);
 assert.equal(plan.first.args.service,'api');assert.equal(plan.first.args.database,'db');
});

test('incompatible values of one declared state identity are rejected before searching',()=>{
 const wants=[goals[0],{concept:'service',theme:'api',property:'stopped'}];
 assert.equal(conflictingGoals(wants,catalog).role,'property');
 const result=planGlobal({catalog,state:initial(),goals:wants});assert.equal(result.status,'inconsistent_goal');assert.deepEqual(result.nodes,[]);
 assert.equal(conflictingGoals([goals[0],{concept:'service',theme:'other',property:'stopped'}],catalog),null);
});

test('a finite reversible cycle is exhausted without claiming arbitrary logical impossibility',()=>{
 const result=planGlobal({catalog,state:initial(),goals:[{concept:'service',theme:'api',property:'crashed'}]});
 assert.equal(result.status,'blocked',result.detail);assert.equal(result.complete,true);assert.ok(result.visited<=4);
 assert.match(result.detail,/modeled path/);
});

test('budget exhaustion stays distinct from a closed finite search',()=>{
 const result=planGlobal({catalog,state:initial(),goals,limits:{maxGroundings:1}});
 assert.equal(result.status,'budget');assert.equal(result.complete,false);
 assert.throws(()=>planGlobal({catalog,state:initial(),goals,limits:{maxStates:0}}),/budget/);
});

test('global hypothetical states apply logical rules and invalidate their supports',()=>{
 const result=planGlobal({catalog,state:initial(),goals:[{concept:'deployment-ready',theme:'api',instrument:'db'}]});
 assert.equal(result.status,'planned',result.detail);assert.deepEqual(result.nodes.map(node=>node.tool.name),['database.migrate','service.start']);
});

test('policies and execution exclusions apply to the real first action',()=>{
 const altered=loadCatalog(text+'\n@forbid_migration policy.forbid tool=$migrate purpose="task"\n');
 const result=planGlobal({catalog:altered,state:createBeliefState(altered,parseContext(context)),goals});
 assert.equal(result.status,'blocked');
});

test('global models cannot hide broad invalidations or bind output-only variables',()=>{
 const omit=text.replace('@migrate_delete tool.effect transition=$migrate_transition action="delete" pattern=$database_selector\n','').replace('@migrate_invalidate tool.invalidate outcome=$migrate_ok pattern=$database_selector','@migrate_invalidate tool.invalidate outcome=$migrate_ok pattern=$broad\n@broad sg.pattern concept="database"');
 assert.throws(()=>loadCatalog(omit),/omits a declared invalidation/);
 const output=text.replace('@start_add tool.effect transition=$start_transition action="add" pattern=$running','@extra_result tool.output tool=$start name="futureStatus" variable=?future datatype="string"\n@future sg.pattern concept="service" theme=?service property=?future\n@future_observed tool.observe outcome=$start_ok pattern=$future required=false\n@start_add tool.effect transition=$start_transition action="add" pattern=$future');
 assert.throws(()=>loadCatalog(output),/not outputs/);
});

test('executive uses observed results to achieve conjunction, with valid provenance',async()=>{
 const {run,simulation}=await runGlobalExample();assert.equal(run.status,'solved',run.detail);
 assert.deepEqual(run.calls.map(call=>call.tool),['database.migrate','service.start']);assert.equal(simulation.effects.length,2);
 assert.deepEqual(simulation.snapshot().services,[['api','running']]);assert.deepEqual(simulation.snapshot().databases,[['db','migrated']]);
 assert.deepEqual(validateProgress(run.progressText),[]);
});

test('explicit global request stops an inconsistent conjunction before effects',async()=>{
 const {run,simulation}=await runGlobalExample({mode:'conflict'});assert.equal(run.status,'inconsistent_goal',run.detail);assert.equal(run.steps,0);assert.equal(simulation.effects.length,0);
});


test('an unexpected observed state causes a new global sequence before the remaining effects',async()=>{
 const {run,simulation}=await runGlobalExample({mode:'changed'});assert.equal(run.status,'solved',run.detail);
 assert.deepEqual(run.calls.map(call=>call.tool),['database.migrate','service.stop','database.migrate','service.start']);
 assert.equal(simulation.effects.filter(effect=>effect.tool==='database.migrate').length,1);
 assert.deepEqual(simulation.snapshot().services,[['api','running']]);assert.deepEqual(simulation.snapshot().databases,[['db','migrated']]);
 assert.deepEqual(validateProgress(run.progressText),[]);
});


test('auto mode requires models for all relevant mutating providers',()=>{
 assert.equal(supportsGlobalGoals(catalog,goals),true);
 const partial={...catalog,transitions:new Map([...catalog.transitions].filter(([id])=>id!=='migrate'))};
 assert.equal(supportsGlobalGoals(partial,goals),false);assert.deepEqual(globalModelCoverage(partial,goals).missing,['migrate']);
 assert.equal(supportsGlobalGoals(catalog,[{concept:'unrelated',theme:'x'}]),false);
});


test('contradictory hypothetical rule consequences are knowledge errors, not exhausted search budgets',()=>{
 const state=initial();state.integrate([{concept:'database',theme:'db2',property:'migrated'}]);
 const result=planGlobal({catalog,state,goals});assert.equal(result.status,'invalid_knowledge');assert.match(result.detail,/Conflicting derived identity/);
});
