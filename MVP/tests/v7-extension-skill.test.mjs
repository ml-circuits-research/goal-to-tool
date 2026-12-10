import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MEAN, COMPARE, learningExtensionTools, createLearningApplication, evaluateWeightedMean, compareWeightedMean } from '../examples/learning-extension/application.mjs';
import { runLearningExtensionDemo, extensionReportSchemas } from '../examples/learning-extension/demo.mjs';
import { integerMeanOracle, verifyMeanValue } from '../examples/learning-extension/verification.mjs';
import { weightedMean } from '../examples/learning-extension/weighted-mean.mjs';
import { defaultTools, buildToolCatalog, cognitiveRequest, cognitiveResult } from '../src/default-tools/index.mjs';
import { catalogSchemas, prepareCatalog } from '../src/contracts.mjs';
import { createBoundInvoker, bindingSchemas } from '../src/tool-bindings.mjs';
import { runAgent } from '../src/engine.mjs';
import { parseSop, serializeCircuit, validateWires } from '../src/sop.mjs';
import { checkSemanticGoal } from '../src/semantic-goal.mjs';
import { unboxData } from '../src/terms.mjs';
import { loadCollection, prepareTrainingEpisodes, verifySupport } from '../src/intuition/index.mjs';

const app = createLearningApplication(), preparedCatalog = prepareCatalog(app.catalogText);
const execute = (tool, input, options = {}) => runAgent({
  catalogText: app.catalogText, preparedCatalog, requestText: cognitiveRequest(tool, input),
  invoke: app.invoke, executionId: options.executionId ?? 'extension_test', ...options,
});

test('application definitions append two tools without altering the 100 default contracts', async () => {
  assert.equal(defaultTools.length, 100); assert.equal(app.definitions.length, 102);
  assert.deepEqual(app.definitions.slice(0, 100), defaultTools);
  assert.equal(new Set(app.definitions.map(tool => tool.name)).size, 102);
  assert.equal(app.inspection.status, 'ready'); assert.equal(app.inspection.ready, 102); assert.deepEqual(app.inspection.issues, []);
  assert.deepEqual(validateWires(parseSop(app.catalogText).wires, catalogSchemas, { allowVariables: true }), []);
  assert.deepEqual(validateWires(parseSop(app.bindingText).wires, bindingSchemas), []);
  const defaults = buildToolCatalog(defaultTools);
  assert.equal(await readFile(new URL('../catalog/default/tools.sop', import.meta.url), 'utf8'), defaults.catalogText);
});

test('semantic requests execute the actual source with unseen values, weights, dependencies and relevant failures', async t => {
  const demo = await runLearningExtensionDemo();
  assert.equal(demo.summary.cases, 15); assert.equal(demo.summary.passed, 15); assert.equal(demo.summary.calls, 16);
  assert.deepEqual(validateWires(parseSop(demo.summaryText + demo.verificationText).wires, extensionReportSchemas), []);
  for (const item of demo.cases) await t.test(item.name, () => {
    assert.equal(checkSemanticGoal(cognitiveRequest(item.tool, item.input)).ok, true);
    if (!item.blocked) {
      assert.ok(item.run.plans.some(plan => parseSop(plan.text).wires.some(wire => wire.type === 'agent.call')));
      assert.ok(item.run.observations.some(observation => parseSop(observation.text).wires.some(wire => wire.type === 'kb.observation')));
    }
  });
});

test('integer oracle rejects a mean that ignores unequal weights', () => {
  const samples = [{ value: -7, weight: 2 }, { value: 13, weight: 5 }, { value: 4, weight: 3 }];
  const expected = integerMeanOracle(samples);
  assert.equal(expected.mean, 6.3);
  assert.throws(() => verifyMeanValue({ mean: 10 / 3, weightSum: 10, count: 3 }, expected));
  verifyMeanValue(weightedMean(samples), expected);
});

test('fractional weights preserve the source semantics and the input is not mutated', async () => {
  const input = { samples: [{ value: 2, weight: 0.25 }, { value: 10, weight: 0.75 }] }, before = structuredClone(input);
  const run = await execute(MEAN, input, { executionId: 'fractional_weights' });
  assert.equal(run.status, 'solved');
  verifyMeanValue(cognitiveResult(run, MEAN).value, { mean: 8, weightSum: 1, count: 2 });
  assert.deepEqual(input, before);
});

test('a previous receipt cannot satisfy a computation with different weights', async () => {
  const first = { samples: [{ value: 10, weight: 1 }, { value: 20, weight: 3 }] };
  const old = await execute(MEAN, first, { executionId: 'old_weights' });
  const domainContextText = old.observations.map(observation => serializeCircuit(parseSop(observation.text).wires.filter(wire => wire.type !== 'kb.observation'))).join('');
  const changed = { samples: [{ value: 10, weight: 3 }, { value: 20, weight: 1 }] };
  const run = await execute(MEAN, changed, { domainContextText, executionId: 'new_weights' });
  assert.equal(run.status, 'solved'); assert.equal(run.calls.length, 1);
  assert.deepEqual(unboxData(run.calls[0].args.input), changed);
  verifyMeanValue(cognitiveResult(run, MEAN).value, { mean: 12.5, weightSum: 4, count: 2 });
});

test('an unavailable provider stops composition before either implementation is invoked', async () => {
  let consumerCalls = 0;
  const invoke = createBoundInvoker({ catalog: app.catalog, bindingText: app.bindingText, functions: { [COMPARE]: () => { consumerCalls++; throw Error('Should not be called'); } } });
  assert.equal(invoke.availability.find(item => item.tool === MEAN).available, false);
  const input = learningExtensionTools.find(tool => tool.name === COMPARE).sample.input;
  const run = await execute(COMPARE, input, { invoke, executionId: 'missing_provider' });
  assert.notEqual(run.status, 'solved'); assert.equal(run.calls.length, 0); assert.equal(consumerCalls, 0);
  assert.equal(cognitiveResult(run, COMPARE), null);
});

test('the dependent operation uses confirmed evidence rather than recomputing from the samples', () => {
  const input = { samples: [{ value: 100, weight: 1 }], threshold: 6 };
  const result = compareWeightedMean(input, { evidence: { mean: { mean: 5, weightSum: 4, count: 2 } } });
  assert.equal(result.value.mean, 5); assert.equal(result.value.relation, 'below');
  assert.equal(compareWeightedMean(input, { evidence: {} }).status, 'invalid');
  // The engine, separately tested above, supplies only complete evidence matching the same input.
});

test('the original numerical limits remain effective and unknown errors escape classification', () => {
  const largest = Array.from({ length: 10000 }, () => ({ value: 7, weight: 1 }));
  verifyMeanValue(evaluateWeightedMean({ samples: largest }).value, { mean: 7, weightSum: 10000, count: 10000 });
  assert.equal(evaluateWeightedMean({ samples: [...largest, { value: 7, weight: 1 }] }).value.errorType, 'TypeError');
  assert.equal(evaluateWeightedMean({ samples: [{ value: Infinity, weight: 1 }] }).value.errorType, 'TypeError');
  assert.equal(evaluateWeightedMean({ samples: [{ value: 1, weight: Number.MAX_VALUE }, { value: 1, weight: Number.MAX_VALUE }] }).value.errorType, 'RangeError');
  const unexpected = { get samples() { throw Error('Unexpected application error'); } };
  assert.throws(() => evaluateWeightedMean(unexpected), /Unexpected application error/);
});

test('offline preparation rechecks the existing collection and preserves unknown labels and frozen groups', async () => {
  const collection = loadCollection(await readFile(new URL('../data/intuition/collection-demo/events.sop', import.meta.url), 'utf8'));
  const frozenRows = parseSop(await readFile(new URL('../models/intuition-relevance/groups.sop', import.meta.url), 'utf8')).wires;
  const frozen = new Map(frozenRows.map(row => [row.name, row.split]));
  const prepared = prepareTrainingEpisodes(collection.episodes, { frozenGroups: frozen });
  assert.equal(prepared.episodes.length, 1);
  const episode = prepared.episodes[0];
  assert.equal(episode.candidates.length, 56); assert.equal(episode.labels.filter(label => label.relevance === 1).length, 12);
  assert.equal(episode.labels.filter(label => label.relevance === 0).length, 0); assert.equal(episode.candidates.length - episode.labels.length, 44);
  assert.equal(verifySupport(episode, episode.labels.map(label => label.candidate)).solved, true);
  for (const [group, split] of frozen) assert.equal(prepared.groups.get(group), split);
  const altered = structuredClone(collection.episodes);
  altered[0].candidates = altered[0].candidates.filter(candidate => candidate.id !== altered[0].labels[0].candidate);
  assert.throws(() => prepareTrainingEpisodes(altered, { frozenGroups: frozen }), /Unknown support|valid proof/);
  const forgedNegative = structuredClone(collection.episodes), labelled = new Set(forgedNegative[0].labels.map(label => label.candidate));
  forgedNegative[0].labels.push({ candidate: forgedNegative[0].candidates.find(candidate => !labelled.has(candidate.id)).id, relevance: 0, basis: 'unselected', verifier: 'unverified' });
  assert.throws(() => prepareTrainingEpisodes(forgedNegative, { frozenGroups: frozen }), /negative labels/);
});
