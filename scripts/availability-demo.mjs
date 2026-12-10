import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { runAgent } from '../lib/engine.mjs';
import { schemasText } from '../lib/contracts.mjs';
import { loadKnowledgePackage, previewKnowledgePackage, importKnowledgePackage, checkKnowledgePackage } from '../knowledge/knowledge-node.mjs';
import { knowledgeReport } from '../knowledge/knowledge-package.mjs';
import { openSqliteFactStore } from '../knowledge/fact-store-sqlite.mjs';
import { parseSop, serializeCircuit, validateWires } from '../lib/sop.mjs';
import { serializeNativeFacts } from '../lib/native-facts.mjs';
import { validateProgress } from '../lib/progress.mjs';
import { registerAvailabilityTools, availabilityRequest } from '../examples/availability/register.mjs';

const packageDirectory = fileURLToPath(new URL('../examples/availability/', import.meta.url));
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields)
  .map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const availabilityReportSchemas = {
  'availability.case': shape({ name: 'string', status: 'string', calls: 'number', duration: 'number', text: 'string', begin: 'number?', finish: 'number?', reason: 'string?' }),
  'availability.integrity': shape({ path: 'string', bytes: 'number', sha256: 'string' }),
  'availability.verification': shape({ check: 'string', passed: 'boolean', detail: 'string' }),
};
function validateReport(rows, label) {
  assert.deepEqual(validateWires(rows, availabilityReportSchemas), [], label);
}

// Independent finite-grid oracle: scan every integer start, using union membership
// of each minute rather than the source's sorting/merging algorithm.
export function expectedEarliest(windows, duration) {
  for (let begin = 0; begin + duration <= 1440; begin++) {
    let fits = true;
    for (let minute = begin; minute < begin + duration; minute++) {
      if (!windows.some(window => window.begin <= minute && minute < window.finish)) { fits = false; break; }
    }
    if (fits) return { begin, finish: begin + duration };
  }
  return null;
}

export async function runAvailabilityDemo({ outputDirectory = null } = {}) {
  const retainedVerification = await readFile(new URL('../runs/availability/verification.sop', import.meta.url), 'utf8');
  validateReport(parseSop(retainedVerification).wires, 'Retained availability verification report');
  const prepared = await loadKnowledgePackage(join(packageDirectory, 'manifest.sop'));
  const registered = await registerAvailabilityTools(prepared.catalog);
  assert.equal(registered.inspection.status, 'ready');
  assert.equal(registered.inspection.ready, 3);
  const temporary = await mkdtemp(join(packageDirectory, '.staging-'));
  let store = await openSqliteFactStore({ path: join(temporary, 'availability.sqlite'), catalog: prepared.catalog });
  const save = async (name, text) => {
    if (!outputDirectory) return;
    const path = resolve(outputDirectory, name);
    await mkdir(resolve(path, '..'), { recursive: true });
    await writeFile(path, text);
  };
  const cases = [];
  try {
    await save('schema.sop', schemasText(availabilityReportSchemas, 'availability_report_schema_'));
    const preview = await previewKnowledgePackage(prepared, { store });
    assert.equal(preview.ok, true);
    assert.deepEqual(preview.counts, { insert: 2, update: 0, refresh: 0, unchanged: 0, reject: 0 });
    assert.equal((await store.info()).count, 0);
    const imported = await importKnowledgePackage(prepared, { store, expectedSnapshot: preview.snapshot, expectedDigest: preview.digest });
    assert.equal(imported.imported, 2);
    const repeatedPreview = await previewKnowledgePackage(prepared, { store });
    const repeated = await importKnowledgePackage(prepared, { store, expectedSnapshot: repeatedPreview.snapshot, expectedDigest: repeatedPreview.digest });
    assert.equal(repeated.imported, 0);
    assert.equal(repeated.generation, imported.generation);
    const checked = await checkKnowledgePackage(prepared, { store });
    assert.equal(checked.ok, true);
    await save('bindings.sop', registered.inspection.text);
    await save('validate.sop', knowledgeReport('validate', prepared));
    await save('preview.sop', knowledgeReport('preview', prepared, preview));
    await save('import.sop', knowledgeReport('import', prepared, imported));
    await save('repeat-import.sop', knowledgeReport('import', prepared, repeated));
    await save('check.sop', knowledgeReport('check', prepared, checked));
    const beforeConflict = await store.info();
    await assert.rejects(importKnowledgePackage(prepared, { store, expectedSnapshot: beforeConflict.snapshot, expectedDigest: 'unreviewed' }), error => error.code === 'stale_package');
    await assert.rejects(importKnowledgePackage(prepared, { store, expectedSnapshot: preview.snapshot, expectedDigest: preview.digest }), error => error.code === 'stale_snapshot');
    const conflictDirectory = join(temporary, 'conflict');
    await mkdir(join(conflictDirectory, 'data'), { recursive: true });
    const changedFacts = prepared.entries.map(entry => structuredClone(entry.fact));
    changedFacts[0].windows = { $data: [{ begin: 900, finish: 960 }] };
    await writeFile(join(conflictDirectory, 'manifest.sop'), await readFile(join(packageDirectory, 'manifest.sop'), 'utf8'));
    await writeFile(join(conflictDirectory, 'catalog.sop'), prepared.catalogText);
    await writeFile(join(conflictDirectory, 'data/sources.sop'), serializeNativeFacts(changedFacts, { catalog: prepared.catalog }));
    const conflictPackage = await loadKnowledgePackage(join(conflictDirectory, 'manifest.sop'));
    const conflictPreview = await previewKnowledgePackage(conflictPackage, { store });
    assert.equal(conflictPreview.ok, false);
    assert.equal(conflictPreview.counts.reject, 1);
    await assert.rejects(importKnowledgePackage(conflictPackage, { store, expectedSnapshot: conflictPreview.snapshot, expectedDigest: conflictPreview.digest }), error => error.code === 'import_conflict');
    assert.deepEqual(await store.info(), beforeConflict);
    await save('rejected-conflict.sop', knowledgeReport('preview', conflictPackage, conflictPreview));
    const integrity = [];
    for (const [index, name] of ['examples/availability/source/interval-tools.mjs', 'docs/knowledge/availability/source/API.md', 'examples/availability/bindings.sop'].entries()) {
      const bytes = await readFile(new URL('../' + name, import.meta.url));
      integrity.push({ id: { $ref: 'file_' + (index + 1) }, type: 'availability.integrity', path: name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    validateReport(integrity, 'Generated availability integrity report');
    await save('integrity.sop', serializeCircuit(integrity));
    await store.close();
    store = await openSqliteFactStore({ path: join(temporary, 'availability.sqlite'), catalog: prepared.catalog });
    const record = (await store.query({ concept: 'availability-source', sourceId: 'meeting-windows' })).records[0];
    assert.equal(record.source, 'availability-fixtures');
    assert.equal(record.observedAt, null);

    const scenarios = [
      { name: 'composed', windows: [{ begin: 600, finish: 645 }, { begin: 540, finish: 580 }, { begin: 570, finish: 610 }, { begin: 780, finish: 840 }], duration: 90, sourceId: 'meeting-windows' },
      { name: 'unseen-later', windows: [{ begin: 1230, finish: 1320 }, { begin: 1170, finish: 1180 }, { begin: 1260, finish: 1350 }], duration: 75, sourceId: 'later-windows' },
      { name: 'adjacent', windows: [{ begin: 60, finish: 90 }, { begin: 30, finish: 60 }], duration: 60 },
      { name: 'full-day', windows: [{ begin: 0, finish: 1440 }], duration: 1440 },
      { name: 'fragmented', windows: [{ begin: 10, finish: 30 }, { begin: 40, finish: 60 }], duration: 30, reason: 'no-fitting-slot' },
      { name: 'empty', windows: [], duration: 15, reason: 'no-fitting-slot' },
      { name: 'invalid-duration', windows: [{ begin: 600, finish: 660 }], duration: 0, reason: 'invalid-duration' },
      { name: 'invalid-window', windows: [{ begin: 700, finish: 690 }], duration: 15, reason: 'invalid-window' },
      { name: 'outside-day', windows: [{ begin: -1, finish: 60 }], duration: 15, reason: 'invalid-window' },
    ];
    for (const scenario of scenarios) {
      const requestText = scenario.sourceId
        ? await readFile(join(packageDirectory, 'requests', scenario.name + '.sop'), 'utf8')
        : availabilityRequest(scenario.windows, scenario.duration);
      const run = await runAgent({ catalogText: prepared.catalogText, requestText, knowledgeStore: store, invoke: registered.invoke, executionId: 'availability-' + scenario.name });
      assert.equal(run.status, scenario.reason ? 'tool_stopped' : 'solved', scenario.name + ': ' + run.detail);
      const answer = run.facts.find(fact => fact.concept === 'availability-answer');
      const problem = run.facts.find(fact => fact.concept === 'availability-problem');
      if (scenario.reason) {
        assert.equal(problem?.reason, scenario.reason);
        assert.equal(answer, undefined);
        assert.equal(run.facts.some(fact => fact.concept === 'availability-slot'), false);
        assert.equal(run.calls.some(call => call.tool === 'availability.render'), false);
      } else {
        const expected = expectedEarliest(scenario.windows, scenario.duration);
        assert.deepEqual({ begin: answer.begin, finish: answer.finish }, expected);
        assert.deepEqual(run.calls.map(call => call.tool), ['availability.merge', 'availability.choose', 'availability.render']);
        assert.equal(answer.finish - answer.begin, scenario.duration);
      }
      assert.deepEqual(validateProgress(run.progressText), []);
      const row = { id: { $ref: scenario.name }, type: 'availability.case', name: scenario.name, status: run.status, calls: run.calls.length,
        duration: scenario.duration, text: (answer ?? problem).text, ...(answer ? { begin: answer.begin, finish: answer.finish } : { reason: problem.reason }) };
      cases.push({ scenario, run, answer, problem, row });
      await save(scenario.name + '/request.sop', requestText);
      await save(scenario.name + '/report.sop', run.reportText);
      await save(scenario.name + '/trace.sop', run.traceText);
      await save(scenario.name + '/progress.sop', run.progressText);
      await save(scenario.name + '/facts.sop', serializeNativeFacts(run.facts, { catalog: prepared.catalog }));
      for (const [index, plan] of run.plans.entries()) await save(scenario.name + '/plan-' + (index + 1) + '.sop', plan.text);
      for (const [index, observation] of run.observations.entries()) await save(scenario.name + '/observation-' + (index + 1) + '.sop', observation.text);
    }
    const summaryRows = cases.map(item => item.row);
    validateReport(summaryRows, 'Generated availability case report');
    const summaryText = serializeCircuit(summaryRows);
    await save('summary.sop', summaryText);
    return { cases, summaryText, preview, imported, repeated, checked, inspection: registered.inspection };
  } finally {
    await store.close();
    await rm(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runAvailabilityDemo({ outputDirectory: fileURLToPath(new URL('../runs/availability/', import.meta.url)) });
  process.stdout.write(result.summaryText);
}
