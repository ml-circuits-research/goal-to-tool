import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { analyzePrecedence, renderPrecedence } from '../examples/precedence/precedence-tools.mjs';
import { runPrecedenceDemo } from '../scripts/precedence-demo.mjs';

test('an independently described algorithm and CNL renderer compose in six validated executions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sop-precedence-'));
  try {
    const { results, inspection } = await runPrecedenceDemo(directory);
    assert.equal(inspection.ready, 2);
    assert.equal(results.length, 6);
    for (const { name, result } of results) {
      if (['linear', 'branch', 'empty'].includes(name)) {
        assert.deepEqual(result.calls.map(call => call.tool), ['precedence.analyze', 'precedence.render']);
        assert.match(result.plans[0].text, /agent.dependency/);
        assert.match(result.plans[0].text, /name="order" value=\$/);
      } else {
        assert.deepEqual(result.calls.map(call => call.tool), ['precedence.analyze']);
        assert.ok(!result.facts.some(fact => fact.concept === 'precedence-report'));
      }
    }
    const cycle = results.find(entry => entry.name === 'cycle').result.facts.find(fact => fact.concept === 'precedence-cycle');
    assert.deepEqual(cycle.remaining.$data, ['A', 'B', 'C']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the source function produces an order respecting all edges and preserves input', () => {
  const graph = { nodes: ['C', 'B', 'A'], edges: [{ before: 'A', after: 'B' }, { before: 'A', after: 'B' }, { before: 'B', after: 'C' }] };
  const original = structuredClone(graph);
  const result = analyzePrecedence(graph);
  assert.equal(result.status, 'ok');
  for (const edge of graph.edges) assert.ok(result.order.indexOf(edge.before) < result.order.indexOf(edge.after));
  assert.deepEqual(graph, original);
  assert.equal(renderPrecedence(result.order), 'Perform "A", then "B", then "C".');
});

test('self-cycles and malformed endpoints never become a successful ordering', () => {
  assert.deepEqual(analyzePrecedence({ nodes: ['A'], edges: [{ before: 'A', after: 'A' }] }), { status: 'cycle', remaining: ['A'] });
  assert.throws(() => analyzePrecedence({ nodes: ['A'], edges: [{ before: 'A', after: 'B' }] }), error => error.code === 'INVALID_GRAPH');
});
