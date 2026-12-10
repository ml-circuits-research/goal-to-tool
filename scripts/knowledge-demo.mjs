import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadKnowledgePackage, previewKnowledgePackage, importKnowledgePackage, checkKnowledgePackage} from '../knowledge/knowledge-node.mjs';
import {knowledgeReport} from '../knowledge/knowledge-package.mjs';
import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';
import {runAgent} from '../lib/engine.mjs';
import {serializeCircuit, validateWires} from '../lib/sop.mjs';
import {serializeNativeFacts} from '../lib/native-facts.mjs';
import {createMaintenanceInvoker} from '../examples/knowledge-authoring/adapters.mjs';

const root = fileURLToPath(new URL('../examples/knowledge-authoring/', import.meta.url));
const shape = fields => ({open: false, fields: Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, {type: type.replace(/\?$/, ''), required: !type.endsWith('?')}]))});
export const knowledgeDemoSchemas = {
  'knowledge-demo.case': shape({name: 'string', expected: 'string', status: 'string', calls: 'number', retrieved: 'number', answer: 'string?', cents: 'number?', withinBudget: 'boolean?'}),
  'knowledge-demo.invariant': shape({name: 'string', passed: 'boolean', detail: 'string'}),
};
const ref = id => ({$ref: id});
const scenarioNames = ['01-known-condition', '02-derived-eligibility', '03-composed-quote', '04-over-budget', '05-not-service-needed', '06-missing-procedure', '07-new-entity'];

/** End-to-end evidence: every case uses the same catalogue and invoker. */
export async function runKnowledgeDemo({outputDirectory = null} = {}) {
  const prepared = await loadKnowledgePackage(join(root, 'manifest.sop'));
  const temporary = await mkdtemp(join(tmpdir(), 'sop-knowledge-demo-'));
  const dbPath = join(temporary, 'knowledge.sqlite');
  const cases = [], invariants = [], conflictReports = [];
  let store = await openSqliteFactStore({path: dbPath, catalog: prepared.catalog, clock: () => 1796889600000});
  const save = async (path, text) => {
    if (!outputDirectory) return;
    const target = resolve(outputDirectory, path);
    await mkdir(resolve(target, '..'), {recursive: true});
    await writeFile(target, text);
  };
  try {
    const preview = await previewKnowledgePackage(prepared, {store});
    assert.equal(preview.ok, true);
    assert.equal((await store.info()).count, 0);
    const imported = await importKnowledgePackage(prepared, {store, expectedSnapshot: preview.snapshot, expectedDigest: prepared.digest});
    assert.equal(imported.imported, 8);
    const repeatedPreview = await previewKnowledgePackage(prepared, {store});
    const repeated = await importKnowledgePackage(prepared, {store, expectedSnapshot: repeatedPreview.snapshot, expectedDigest: prepared.digest});
    assert.equal(repeated.imported, 0);
    assert.equal(repeated.generation, imported.generation);
    const checked = await checkKnowledgePackage(prepared, {store});
    assert.equal(checked.ok, true);
    await save('validate.sop', knowledgeReport('validate', prepared));
    await save('preview.sop', knowledgeReport('preview', prepared, preview));
    await save('import.sop', knowledgeReport('import', prepared, imported));
    await save('repeat-import.sop', knowledgeReport('import', prepared, repeated));
    await save('check.sop', knowledgeReport('check', prepared, checked));
    await save('canonical-input.sop', serializeNativeFacts(prepared.entries.map(entry => entry.fact), {catalog: prepared.catalog, metadata: prepared.entries}));
    invariants.push({name: 'idempotent-import', passed: true, detail: 'The repeated package changes no facts and does not advance the generation.'});

    // The source has been closed and reopened; facts are persisted in SQLite.
    await store.close();
    store = await openSqliteFactStore({path: dbPath, catalog: prepared.catalog, clock: () => 1796889600000});
    assert.equal((await store.info()).count, 8);
    const original = (await store.query({concept: 'equipment', equipmentId: 'pump-17'})).records[0];
    assert.equal(original.source, 'asset-registry');
    assert.equal(original.observedAt, 1796803200000);

    const invoke = createMaintenanceInvoker(prepared.catalog);
    async function runScenario(name) {
      const requestText = await readFile(join(root, 'requests', name + '.sop'), 'utf8');
      const run = await runAgent({catalogText: prepared.catalogText, requestText, invoke, knowledgeStore: store,
        executionId: 'knowledge_' + name, clock: () => 1796889600000});
      const expected = name.startsWith('05-') || name.startsWith('06-') ? 'blocked' : 'solved';
      assert.equal(run.status, expected, name + ': ' + run.detail);
      const answer = run.facts.find(fact => ['simple-answer', 'eligibility-report', 'quote-report'].includes(fact.concept));
      if (expected === 'blocked') {
        assert.equal(run.calls.length, 0);
        assert.equal(answer, undefined);
      }
      const row = {name, expected, status: run.status, calls: run.calls.length,
        retrieved: run.retrievals.reduce((sum, item) => sum + (item.records ?? 0), 0),
        ...(answer ? {answer: answer.text} : {}),
        ...(answer?.cents !== undefined ? {cents: answer.cents, withinBudget: answer.withinBudget} : {})};
      cases.push({name, run, answer, row});
      await save(name + '/request.sop', requestText);
      await save(name + '/report.sop', run.reportText);
      await save(name + '/progress.sop', run.progressText);
      await save(name + '/trace.sop', run.traceText);
      await save(name + '/state.sop', run.stateText);
      for (const [index, plan] of run.plans.entries()) await save(name + '/plan-' + (index + 1) + '.sop', plan.text);
      for (const [index, observation] of run.observations.entries()) await save(name + '/observation-' + (index + 1) + '.sop', observation.text);
      return run;
    }
    for (const name of scenarioNames.slice(0, 6)) await runScenario(name);

    for (const name of ['stale', 'cross-source']) {
      const conflict = await loadKnowledgePackage(join(root, 'manifest-' + name + '.sop'));
      const before = await store.info();
      const rejected = await previewKnowledgePackage(conflict, {store});
      assert.equal(rejected.ok, false);
      await assert.rejects(importKnowledgePackage(conflict, {store, expectedSnapshot: rejected.snapshot, expectedDigest: conflict.digest}), error => error.code === 'import_conflict');
      assert.deepEqual(await store.info(), before);
      assert.deepEqual((await store.query({concept: 'equipment', equipmentId: 'pump-17'})).records[0], original);
      conflictReports.push(rejected);
      await save('rejected-' + name + '.sop', knowledgeReport('preview', conflict, rejected));
      invariants.push({name: 'reject-' + name, passed: true, detail: 'Rejected atomically; stored fact, provenance and generation are unchanged.'});
    }

    const extension = await loadKnowledgePackage(join(root, 'manifest-extension.sop'));
    assert.equal(extension.catalogText, prepared.catalogText);
    const extraPreview = await previewKnowledgePackage(extension, {store});
    const extraImport = await importKnowledgePackage(extension, {store, expectedSnapshot: extraPreview.snapshot, expectedDigest: extension.digest});
    assert.equal(extraImport.imported, 2);
    await save('extension-import.sop', knowledgeReport('import', extension, extraImport));
    await runScenario(scenarioNames[6]);
    invariants.push({name: 'new-entity-same-catalogue', passed: true, detail: 'Only equipment and budget facts are added; rules, intents, tool contracts and handlers remain identical.'});

    const rows = [...cases.map((item, index) => ({id: ref('case_' + (index + 1)), type: 'knowledge-demo.case', ...item.row})),
      ...invariants.map((item, index) => ({id: ref('invariant_' + (index + 1)), type: 'knowledge-demo.invariant', ...item}))];
    assert.deepEqual(validateWires(rows, knowledgeDemoSchemas), []);
    const summaryText = serializeCircuit(rows);
    await save('summary.sop', summaryText);
    return {cases, invariants, imported, repeated, checked, conflictReports, extraImport, summaryText};
  } finally {
    await store.close();
    await rm(temporary, {recursive: true, force: true});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runKnowledgeDemo({outputDirectory: fileURLToPath(new URL('../runs/knowledge-authoring/', import.meta.url))});
  process.stdout.write(result.summaryText);
}
