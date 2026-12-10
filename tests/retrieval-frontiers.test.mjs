import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadCatalog} from '../lib/contracts.mjs';
import {createBeliefState} from '../lib/state.mjs';
import {relevantRetrievalPatterns,enumerateRetrievalFrontiers} from '../knowledge/retrieval-frontiers.mjs';
import {isGround,stableKey} from '../lib/terms.mjs';
const catalog=loadCatalog(await readFile(new URL('../examples/workspace/catalog.sop',import.meta.url),'utf8'));
const active={concept:'workspace',theme:'workspace-17',property:'active'};
const draft={concept:'workspace',theme:'workspace-17',property:'draft',quantity:1,possessor:'account-7'};

test('retrieval regresses through tool requirements and binds a rule premise from a known owner',()=>{
 const state=createBeliefState(catalog,[draft]),before=state.snapshot(),frontiers=relevantRetrievalPatterns({catalog,state,goal:active});
 assert.ok(frontiers.some(row=>row.pattern.concept==='subscription'&&row.pattern.theme==='account-7'&&row.pattern.property==='pro'));
 assert.ok(frontiers.every(row=>['workspace','eligible','subscription'].includes(row.pattern.concept)));assert.ok(frontiers.every(row=>isGround(row.pattern)));assert.deepEqual(state.snapshot(),before);
 assert.equal(new Set(frontiers.map(row=>stableKey(row.pattern))).size,frontiers.length);
});

test('retrieval projections expose omitted variables and never invent an unknown owner',()=>{
 const state=createBeliefState(catalog),frontiers=relevantRetrievalPatterns({catalog,state,goal:active});
 const subscription=frontiers.find(row=>row.pattern.concept==='subscription');assert.ok(subscription);assert.equal(subscription.exact,false);assert.equal(Object.hasOwn(subscription.pattern,'theme'),false);
 assert.ok(frontiers.some(row=>row.pattern.concept==='workspace'&&row.pattern.theme==='workspace-17'));
 const query=relevantRetrievalPatterns({catalog,state,goal:{concept:'subscription',theme:{$var:'account'},property:'pro'}});assert.equal(query[0].exact,false);assert.deepEqual(query[0].pattern,{concept:'subscription',property:'pro',polarity:'positive'});
});

test('a known root still exposes its exact source scope for an exhaustive query',()=>{
 const state=createBeliefState(catalog,[{...draft,property:'active'}]),result=relevantRetrievalPatterns({catalog,state,goal:active});assert.equal(result.length,1);assert.equal(result[0].exact,true);assert.equal(result[0].depth,0);
});

test('relevance enumeration is deterministic and reports truncation under finite bounds',()=>{
 const state=createBeliefState(catalog,[draft]),one=enumerateRetrievalFrontiers({catalog,state,goal:active,maxPatterns:1}),two=enumerateRetrievalFrontiers({catalog,state,goal:active,maxPatterns:1});assert.equal(one.patterns.length,1);assert.equal(one.complete,false);assert.deepEqual(one,two);
 const shallow=enumerateRetrievalFrontiers({catalog,state,goal:active,maxDepth:0});assert.equal(shallow.complete,false);assert.ok(shallow.patterns.every(row=>row.depth===0));
 const budget=enumerateRetrievalFrontiers({catalog,state,goal:active,maxExpansions:2});assert.equal(budget.complete,false);assert.ok(budget.expansions<=2);
});
