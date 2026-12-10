import test from 'node:test';
import assert from 'node:assert/strict';
import {runKnowledgeDemo} from '../scripts/knowledge-demo.mjs';

test('knowledge authoring composes real imported facts, rule joins and algorithmic tools across new requests', async () => {
  const result = await runKnowledgeDemo();
  const byName = new Map(result.cases.map(item => [item.name, item]));
  assert.equal(result.imported.imported, 8);
  assert.equal(result.repeated.imported, 0);
  assert.equal(result.checked.ok, true);
  const lookup = byName.get('01-known-condition');
  assert.equal(lookup.answer.value, 'service-needed');
  assert.deepEqual(lookup.run.calls.map(call => call.tool), ['answer.render']);
  const eligible = byName.get('02-derived-eligibility');
  assert.ok(eligible.run.facts.some(fact => fact.concept === 'service-eligible' && fact.equipmentId === 'pump-17'));
  const sourceNames = new Set(eligible.run.history.map(record => record.source));
  assert.ok(sourceNames.has('asset-registry'));
  assert.ok(sourceNames.has('maintenance-catalogue'));
  const quote = byName.get('03-composed-quote');
  assert.deepEqual(quote.run.calls.map(call => call.tool), ['service.calculate', 'budget.compare', 'quote.render']);
  assert.equal(quote.answer.cents, 12000);
  assert.equal(quote.answer.withinBudget, true);
  assert.equal(byName.get('04-over-budget').answer.withinBudget, false);
  for (const name of ['05-not-service-needed', '06-missing-procedure']) {
    assert.equal(byName.get(name).run.status, 'blocked');
    assert.equal(byName.get(name).run.calls.length, 0);
    assert.equal(byName.get(name).answer, undefined);
  }
  const fresh = byName.get('07-new-entity');
  assert.equal(fresh.answer.cents, 6000);
  assert.equal(fresh.answer.withinBudget, true);
  assert.deepEqual(fresh.run.calls.map(call => call.tool), quote.run.calls.map(call => call.tool));
  assert.ok(result.invariants.every(item => item.passed));
  assert.equal(result.conflictReports.length, 2);
});
