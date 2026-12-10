/** Reproducible semantic-goal integration evidence, with no scenario branches in tools. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEAN, COMPARE, createLearningApplication } from './application.mjs';
import { integerMeanOracle, verifyMeanValue } from './verification.mjs';
import { defaultTools, cognitiveRequest, cognitiveResult } from '../../src/default-tools/index.mjs';
import { runAgent } from '../../src/engine.mjs';
import { prepareCatalog, schemasText } from '../../src/contracts.mjs';
import { serializeCircuit, parseSop, validateWires } from '../../src/sop.mjs';
import { createValueWriter } from '../../src/values.mjs';
import { unboxData } from '../../src/terms.mjs';

const ref = id => ({ $ref: id });
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type, required: true }])) });
export const extensionReportSchemas = {
  'extension.summary': shape({ defaultTools: 'number', applicationTools: 'number', bindingsReady: 'number', cases: 'number', passed: 'number', calls: 'number', node: 'string' }),
  'extension.case': shape({ name: 'string', expected: 'string', engineStatus: 'string', resultStatus: 'string', calls: 'number', passed: 'boolean', detail: 'string' }),
  'extension.call': shape({ order: 'number', tool: 'string', operation: 'string', arguments: 'ref' }),
};

export const integrationCases = [
  { name: 'mean-baseline', tool: MEAN, input: { samples: [{ value: 10, weight: 1 }, { value: 20, weight: 3 }] } },
  { name: 'unseen-input', tool: MEAN, input: { samples: [{ value: -7, weight: 2 }, { value: 13, weight: 5 }, { value: 4, weight: 3 }] } },
  { name: 'changed-weights', tool: MEAN, input: { samples: [{ value: 10, weight: 3 }, { value: 20, weight: 1 }] } },
  { name: 'zero-weight-row', tool: MEAN, input: { samples: [{ value: -999, weight: 0 }, { value: 8, weight: 2 }] } },
  { name: 'composed-above', tool: COMPARE, input: { samples: [{ value: 10, weight: 1 }, { value: 20, weight: 3 }], threshold: 17 }, relation: 'above' },
  { name: 'composed-equal', tool: COMPARE, input: { samples: [{ value: 10, weight: 1 }, { value: 20, weight: 3 }], threshold: 17.5 }, relation: 'equal' },
  { name: 'composed-below', tool: COMPARE, input: { samples: [{ value: -7, weight: 2 }, { value: 13, weight: 5 }, { value: 4, weight: 3 }], threshold: 7 }, relation: 'below' },
  { name: 'empty-samples', tool: MEAN, input: { samples: [] }, error: 'TypeError' },
  { name: 'negative-weight', tool: MEAN, input: { samples: [{ value: 3, weight: -1 }] }, error: 'TypeError' },
  { name: 'nonnumeric-value', tool: MEAN, input: { samples: [{ value: '3', weight: 1 }] }, error: 'TypeError' },
  { name: 'zero-weight-sum', tool: MEAN, input: { samples: [{ value: 3, weight: 0 }] }, error: 'RangeError' },
  { name: 'overflow', tool: MEAN, input: { samples: [{ value: Number.MAX_VALUE, weight: 2 }] }, error: 'RangeError' },
  { name: 'failed-prerequisite', tool: COMPARE, input: { samples: [{ value: 3, weight: 0 }], threshold: 1 }, error: 'RangeError' },
  { name: 'missing-samples', tool: MEAN, input: {}, blocked: true },
  { name: 'wrong-list-type', tool: MEAN, input: { samples: 'not-a-list' }, blocked: true },
];

function callsText(calls) {
  const writer = createValueWriter('extension_call_value');
  const rows = calls.map((call, index) => ({ id: ref('call_' + index), type: 'extension.call', order: index + 1, tool: call.tool, operation: call.operation,
    arguments: writer.lower('theme', Object.fromEntries(Object.entries(call.args).map(([name, value]) => [name, unboxData(value)]))),
  }));
  return serializeCircuit([...rows, ...writer.wires]);
}

export async function runLearningExtensionDemo({ outputDirectory } = {}) {
  const app = createLearningApplication(), preparedCatalog = prepareCatalog(app.catalogText);
  assert.equal(defaultTools.length, 100);
  assert.equal(app.inspection.status, 'ready');
  assert.equal(app.inspection.ready, 102);
  assert.deepEqual(app.inspection.issues, []);
  assert.ok(app.invoke.availability.every(entry => entry.available));
  const save = async (name, text) => {
    if (!outputDirectory) return;
    const path = resolve(outputDirectory, name);
    await mkdir(resolve(path, '..'), { recursive: true });
    await writeFile(path, text);
  };
  for (const [name, text] of Object.entries({ tools: app.catalogText, bindings: app.bindingText, interpretation: app.interpretationText, knowledge: app.knowledgeText, manifest: app.manifestText, schema: app.schemaText })) await save('catalog/' + name + '.sop', text);
  await save('binding-inspection.sop', app.inspection.text);
  const cases = [];
  for (const item of integrationCases) {
    const before = app.calls.length, requestText = cognitiveRequest(item.tool, item.input);
    const run = await runAgent({ catalogText: app.catalogText, preparedCatalog, requestText, domainContextText: app.domainContextText, invoke: app.invoke, executionId: 'skill_forward_' + item.name.replaceAll('-', '_') });
    const nativeCalls = app.calls.slice(before), result = cognitiveResult(run, item.tool), mean = cognitiveResult(run, MEAN);
    assert.deepEqual(nativeCalls.map(call => call.tool), run.calls.map(call => call.tool));
    for (const [index, call] of run.calls.entries()) {
      assert.deepEqual(unboxData(call.args.input), item.input);
      assert.deepEqual(nativeCalls[index].input, item.input);
      assert.equal(nativeCalls[index].operationId, call.operation);
    }
    let detail;
    if (item.blocked) {
      assert.notEqual(run.status, 'solved'); assert.equal(run.calls.length, 0); assert.equal(result, null);
      detail = 'Ill-typed or missing input stopped before the implementation.';
    } else if (item.error) {
      assert.notEqual(run.status, 'solved'); assert.equal(run.calls.length, 1);
      assert.equal(mean.status, 'invalid'); assert.equal(mean.complete, false); assert.equal(mean.value.errorType, item.error);
      if (item.tool === COMPARE) assert.equal(result, null);
      detail = 'The original function produced a classified failure; no dependent comparison was executed.';
    } else {
      assert.equal(run.status, 'solved'); assert.equal(result.status, 'ok'); assert.equal(result.complete, true);
      verifyMeanValue(mean.value, integerMeanOracle(item.input.samples));
      const expectedCalls = item.tool === COMPARE ? [MEAN, COMPARE] : [MEAN];
      assert.deepEqual(run.calls.map(call => call.tool), expectedCalls);
      if (item.tool === COMPARE) {
        assert.deepEqual(unboxData(run.calls[1].args.evidence_mean), mean.value);
        verifyMeanValue(result.value, integerMeanOracle(item.input.samples));
        assert.equal(result.value.relation, item.relation); assert.equal(result.value.threshold, item.input.threshold);
      }
      detail = 'Accepted numerical values agree with an independent BigInt rational oracle; actual arguments and dependency evidence match.';
    }
    const row = { id: ref('case_' + cases.length), type: 'extension.case', name: item.name, expected: item.blocked ? 'blocked-before-call' : item.error ?? item.relation ?? 'verified-mean', engineStatus: run.status, resultStatus: result?.status ?? mean?.status ?? 'absent', calls: run.calls.length, passed: true, detail };
    cases.push({ ...item, run, result, row });
    await save(item.name + '/request.sop', requestText);
    await save(item.name + '/calls.sop', callsText(run.calls));
    for (const [name, text] of Object.entries({ report: run.reportText, progress: run.progressText, trace: run.traceText, diagnostics: run.diagnosticText })) await save(item.name + '/' + name + '.sop', text);
    for (const [index, plan] of run.plans.entries()) await save(item.name + '/plans/' + (index + 1) + '.sop', plan.text);
    for (const [index, observation] of run.observations.entries()) await save(item.name + '/observations/' + (index + 1) + '.sop', observation.text);
  }
  const summary = { id: ref('summary'), type: 'extension.summary', defaultTools: defaultTools.length, applicationTools: app.definitions.length, bindingsReady: app.inspection.ready, cases: cases.length, passed: cases.length, calls: cases.reduce((sum, item) => sum + item.run.calls.length, 0), node: process.version };
  const verificationText = serializeCircuit(cases.map(item => item.row)), summaryText = serializeCircuit([summary]);
  assert.deepEqual(validateWires(parseSop(summaryText + verificationText).wires, extensionReportSchemas), []);
  await save('summary.sop', summaryText); await save('verification.sop', verificationText);
  await save('schema.sop', schemasText(extensionReportSchemas, 'extension_schema_'));
  return { app, cases, summary, summaryText, verificationText };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outputDirectory = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../../runs/skill-forward/extension/', import.meta.url));
  process.stdout.write((await runLearningExtensionDemo({ outputDirectory })).summaryText);
}
