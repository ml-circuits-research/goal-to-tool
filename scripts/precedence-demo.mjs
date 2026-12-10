import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadCatalog } from '../lib/contracts.mjs';
import { createBoundInvoker, inspectToolBindings } from '../tools/tool-bindings.mjs';
import { loadNodeFunctions } from '../tools/tool-bindings-node.mjs';
import { runAgent } from '../lib/engine.mjs';
import { emitSemantic, createValueWriter } from '../lib/values.mjs';
import { checkSemanticGoal } from '../lib/semantic-goal.mjs';
import { data } from '../lib/terms.mjs';
import assert from 'node:assert/strict';

export const precedenceCases = Object.freeze([
  { name: 'linear', graph: { nodes: ['ship', 'build', 'test'], edges: [{ before: 'build', after: 'test' }, { before: 'test', after: 'ship' }] }, status: 'solved', calls: 2, text: 'Perform "build", then "test", then "ship".' },
  { name: 'branch', graph: { nodes: ['release', 'unit-test', 'build', 'integration-test'], edges: [{ before: 'build', after: 'unit-test' }, { before: 'build', after: 'integration-test' }, { before: 'unit-test', after: 'release' }, { before: 'integration-test', after: 'release' }] }, status: 'solved', calls: 2, text: 'Perform "build", then "integration-test", then "unit-test", then "release".' },
  { name: 'empty', graph: { nodes: [], edges: [] }, status: 'solved', calls: 2, text: 'There are no tasks.' },
  { name: 'cycle', graph: { nodes: ['A', 'B', 'C'], edges: [{ before: 'A', after: 'B' }, { before: 'B', after: 'A' }, { before: 'B', after: 'C' }] }, status: 'tool_stopped', calls: 1, fact: 'precedence-cycle' },
  { name: 'unknown-endpoint', graph: { nodes: ['A'], edges: [{ before: 'A', after: 'unknown' }] }, status: 'tool_stopped', calls: 1, fact: 'precedence-invalid' },
  { name: 'duplicate-node', graph: { nodes: ['A', 'A'], edges: [] }, status: 'tool_stopped', calls: 1, fact: 'precedence-invalid' },
]);

export async function runPrecedenceDemo(directory = resolve('runs/precedence')) {
  const catalogText = await readFile(new URL('../examples/precedence/catalog.sop', import.meta.url), 'utf8');
  const bindingText = await readFile(new URL('../examples/precedence/bindings.sop', import.meta.url), 'utf8');
  const catalog = loadCatalog(catalogText);
  const functions = await loadNodeFunctions([
    { target: 'analyzePrecedence', module: new URL('../examples/precedence/precedence-tools.mjs', import.meta.url), export: 'analyzePrecedence' },
    { target: 'renderPrecedence', module: new URL('../examples/precedence/precedence-tools.mjs', import.meta.url), export: 'renderPrecedence' },
  ]);
  const inspection = inspectToolBindings({ catalog, bindingText, functions });
  assert.equal(inspection.status, 'ready');
  const invoke = createBoundInvoker({ catalog, bindingText, functions });
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'preflight.sop'), inspection.text);
  const results = [];
  for (const example of precedenceCases) {
    const writer = createValueWriter('graph_value');
    const theme = writer.write(data(example.graph));
    const requestText = emitSemantic([{ id: 'task', type: 'semantic-goal.task', concept: 'order-precedence', agent: 'assistant', theme }, ...writer.wires]);
    assert.equal(checkSemanticGoal(requestText).ok, true);
    const result = await runAgent({ catalogText, requestText, invoke, executionId: 'precedence_' + example.name });
    assert.equal(result.status, example.status, result.detail);
    assert.equal(result.calls.length, example.calls);
    if (example.text) assert.equal(result.facts.find(fact => fact.concept === 'precedence-report').sentence, example.text);
    if (example.fact) assert.ok(result.facts.some(fact => fact.concept === example.fact));
    await writeFile(join(directory, example.name + '-request.sop'), requestText);
    await writeFile(join(directory, example.name + '-report.sop'), result.reportText);
    await writeFile(join(directory, example.name + '-state.sop'), result.stateText);
    await writeFile(join(directory, example.name + '-progress.sop'), result.progressText);
    for (const [index, plan] of result.plans.entries()) await writeFile(join(directory, example.name + '-plan-' + (index + 1) + '.sop'), plan.text);
    for (const [index, observation] of result.observations.entries()) await writeFile(join(directory, example.name + '-observation-' + (index + 1) + '.sop'), observation.text);
    results.push({ name: example.name, requestText, result });
  }
  return { directory, inspection, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { results } = await runPrecedenceDemo(process.argv[2] ? resolve(process.argv[2]) : undefined);
  for (const { name, result } of results) console.log(name + ': ' + result.status + '; calls=' + result.calls.length + (result.detail ? '; ' + result.detail : ''));
}
