import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir, mkdtemp} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadKnowledgePackage} from '../knowledge/knowledge-node.mjs';
import {knowledgeReportSchemas} from '../knowledge/knowledge-package.mjs';
import {openSqliteFactStore} from '../knowledge/fact-store-sqlite.mjs';
import {runAgent} from '../lib/engine.mjs';
import {parseSop, serializeCircuit, validateWires} from '../lib/sop.mjs';
import {serializeNativeFacts} from '../lib/native-facts.mjs';
import {createMaintenanceInvoker} from '../examples/knowledge-authoring/adapters.mjs';
import {prepareFacilityPackage, packageRoot} from '../examples/facility-register/prepare.mjs';
import {knowledgeDemoSchemas} from './knowledge-demo.mjs';

const engineRoot = fileURLToPath(new URL('../', import.meta.url));
const execute = promisify(execFile);
const observedAt = 1796803200000;
const clock = () => observedAt + 86400000;
const ref = id => ({$ref: id});

/** Runs the real package CLI, SQLite store, runAgent and existing maintenance handlers. */
export async function runFacilityDemo({outputDirectory} = {}) {
  await prepareFacilityPackage();
  const prepared = await loadKnowledgePackage(join(packageRoot, 'manifest.sop'));
  assert.equal(prepared.catalogText, await readFile(join(engineRoot, 'examples/knowledge-authoring/catalog.sop'), 'utf8'));
  assert.equal(prepared.entries.length, 5);
  assert.equal(prepared.notices.length, 0);
  for (const entry of prepared.entries) {
    assert.equal(entry.source, 'facility-register');
    assert.equal(entry.observedAt, observedAt);
    assert.notEqual(prepared.catalog.facts.get(entry.fact.concept).mode, 'derived');
  }
  await mkdir(join(engineRoot, 'runs'), {recursive: true});
  const output = outputDirectory ? resolve(outputDirectory) : await mkdtemp(join(engineRoot, 'runs/facility-register-'));
  await mkdir(output, {recursive: true});
  const dbPath = join(output, 'staging.sqlite');
  const save = async (path, text) => {
    const target = join(output, path);
    await mkdir(resolve(target, '..'), {recursive: true});
    await writeFile(target, text);
  };
  const invariants = [];
  const invariant = (name, detail) => invariants.push({id: ref('invariant_' + (invariants.length + 1)),
    type: 'knowledge-demo.invariant', name, passed: true, detail});

  async function cli(command, manifest, reportPath, options = {}, expectedCode = 0) {
    const args = [join(engineRoot, 'scripts/knowledge.mjs'), command, manifest,
      ...(command === 'validate' ? [] : ['--clock-ms', String(clock())]),
      ...Object.entries(options).flatMap(([key, value]) => ['--' + key, value])];
    let result, code = 0;
    try { result = await execute(process.execPath, args, {cwd: engineRoot, maxBuffer: 4 * 1024 * 1024}); }
    catch (error) { result = error; code = error.code; }
    assert.equal(code, expectedCode, (result.stderr ?? '') + (result.stdout ?? ''));
    const rows = parseSop(result.stdout).wires;
    assert.deepEqual(validateWires(rows, knowledgeReportSchemas), []);
    await save(reportPath, result.stdout);
    return {root: rows.find(row => row.type === 'knowledge.report'),
      counts: Object.fromEntries(rows.filter(row => row.type === 'knowledge.count').map(row => [row.kind, row.count])),
      decisions: rows.filter(row => row.type === 'knowledge.decision'), rows};
  }

  let store = await openSqliteFactStore({path: dbPath, catalog: prepared.catalog, clock});
  try {
    assert.equal((await store.info()).count, 0, 'Choose a fresh output directory; existing imported databases are never reset.');
    const manifest = join(packageRoot, 'manifest.sop');
    await cli('validate', manifest, 'validate.sop');
    const preview = await cli('preview', manifest, 'preview.sop', {db: dbPath});
    assert.equal(preview.root.status, 'ok');
    assert.deepEqual(preview.counts, {insert: 5, update: 0, refresh: 0, unchanged: 0, reject: 0});
    assert.ok(preview.decisions.every(row => row.kind === 'insert' && row.reason === 'new_identity'));
    assert.equal((await store.info()).count, 0, 'Preview must not insert proposed facts');
    const imported = await cli('import', manifest, 'import.sop', {db: dbPath,
      snapshot: preview.root.snapshot, digest: preview.root.digest});
    assert.equal(imported.root.imported, 5);
    assert.equal(imported.root.generation, 1);
    const checked = await cli('check', manifest, 'check.sop', {db: dbPath});
    const checks = checked.rows.filter(row => row.type === 'knowledge.check-result');
    assert.equal(checks.length, 5);
    assert.ok(checks.every(row => row.status === 'passed' && row.count === 1 && row.complete));
    await save('canonical-input.sop', serializeNativeFacts(prepared.entries.map(entry => entry.fact),
      {catalog: prepared.catalog, metadata: prepared.entries}));
    invariant('reviewed-cli-import', 'Five insert decisions; exact preview digest and database snapshot passed to import; five exhaustive stored-query checks passed.');

    await store.close();
    store = await openSqliteFactStore({path: dbPath, catalog: prepared.catalog, clock});
    assert.equal((await store.info()).count, 5);
    for (const entry of prepared.entries) {
      const result = await store.query(entry.fact);
      assert.equal(result.records.length, 1);
      assert.deepEqual(result.records[0].fact, entry.fact);
      assert.equal(result.records[0].source, entry.source);
      assert.equal(result.records[0].observedAt, entry.observedAt);
    }
    invariant('persistent-source-evidence', 'Reopened SQLite: all five exact facts retain facility-register and observedAt=1796803200000.');
    invariant('catalogue-and-handler-reuse', 'Catalog is byte-identical to the existing maintenance catalog; invocations use createMaintenanceInvoker without case-specific code.');

    const stable = await store.info();
    const replay = await cli('preview', manifest, 'repeat-preview.sop', {db: dbPath});
    assert.deepEqual(replay.counts, {insert: 0, update: 0, refresh: 0, unchanged: 5, reject: 0});
    const repeated = await cli('import', manifest, 'repeat-import.sop', {db: dbPath,
      snapshot: replay.root.snapshot, digest: replay.root.digest});
    assert.equal(repeated.root.imported, 0);
    assert.equal(repeated.root.generation, imported.root.generation);
    assert.deepEqual(await store.info(), stable);
    invariant('unchanged-replay', 'Repeated import changes zero facts and leaves generation 1 unchanged.');

    const wrongDigest = await cli('import', manifest, 'rejected-digest.sop', {db: dbPath,
      snapshot: replay.root.snapshot, digest: 'unreviewed-digest'}, 1);
    assert.equal(wrongDigest.root.error, 'stale_package');
    const wrongSnapshot = await cli('import', manifest, 'rejected-snapshot.sop', {db: dbPath,
      snapshot: preview.root.snapshot, digest: preview.root.digest}, 1);
    assert.equal(wrongSnapshot.root.error, 'stale_snapshot');
    assert.deepEqual(await store.info(), stable);
    invariant('content-and-snapshot-guards', 'Wrong digest and obsolete preview snapshot both reject without changing stored knowledge.');

    for (const fixture of [
      {name: 'stale', source: 'facility-register', time: observedAt - 1, reason: 'not_strictly_newer'},
      {name: 'cross-source', source: 'other-facility-register', time: observedAt + 1, reason: 'different_source'},
    ]) {
      const folder = 'conflicts/' + fixture.name;
      const fact = {concept: 'equipment', equipmentId: 'fan-63', modelId: 'F-300', condition: 'ready'};
      await save(folder + '/catalog.sop', prepared.catalogText);
      await save(folder + '/change.sop', serializeNativeFacts([fact], {catalog: prepared.catalog,
        metadata: [{source: fixture.source, observedAt: fixture.time}]}));
      await save(folder + '/manifest.sop', serializeCircuit([
        {id: ref('package'), type: 'knowledge.package', name: 'facility-' + fixture.name, version: '1', catalog: 'catalog.sop', policy: 'same-source-newer'},
        {id: ref('source'), type: 'knowledge.source', name: fixture.source, uri: 'urn:synthetic:facility-conflict:' + fixture.name, license: 'Synthetic regression fixture'},
        {id: ref('data'), type: 'knowledge.dataset', source: ref('source'), path: 'change.sop', format: 'sop', observedAt: fixture.time},
        {id: ref('wanted'), type: 'kb.pattern', ...fact},
        {id: ref('check'), type: 'knowledge.check', name: 'changed-state', pattern: ref('wanted'), min: 1, max: 1},
      ]));
      const fixtureManifest = join(output, folder, 'manifest.sop');
      const rejected = await cli('preview', fixtureManifest, folder + '/preview.sop', {db: dbPath}, 2);
      assert.equal(rejected.counts.reject, 1);
      assert.equal(rejected.decisions[0].reason, fixture.reason);
      const rejectedImport = await cli('import', fixtureManifest, folder + '/import.sop', {db: dbPath,
        snapshot: rejected.root.snapshot, digest: rejected.root.digest}, 1);
      assert.equal(rejectedImport.root.error, 'import_conflict');
      assert.deepEqual(await store.info(), stable);
      invariant('reject-' + fixture.name, 'Counterfactual update rejected atomically: ' + fixture.reason + '; generation and source facts unchanged.');
    }

    const invoke = createMaintenanceInvoker(prepared.catalog), cases = [];
    for (const equipmentId of ['fan-63', 'fan-64']) {
      const requestText = await readFile(join(packageRoot, 'requests/quote-' + equipmentId + '.sop'), 'utf8');
      const invocations = [];
      const run = await runAgent({catalogText: prepared.catalogText, requestText, knowledgeStore: store,
        executionId: 'facility_' + equipmentId, clock, invoke: async call => {
          invocations.push({tool: call.tool.name, args: structuredClone(call.args)});
          return invoke(call);
        }});
      const answer = run.facts.find(fact => fact.concept === 'quote-report' && fact.equipmentId === equipmentId);
      if (equipmentId === 'fan-63') {
        assert.equal(run.status, 'solved', run.detail);
        assert.deepEqual(invocations, [
          {tool: 'service.calculate', args: {equipmentId, minutes: 75, rateCentsPerHour: 11050}},
          {tool: 'budget.compare', args: {equipmentId, cents: 13813, maxCents: 15000}},
          {tool: 'quote.render', args: {equipmentId, cents: 13813, withinBudget: true}},
        ]);
        assert.equal(answer.cents, 13813);
        assert.equal(answer.withinBudget, true);
        assert.equal(answer.equipmentId, 'fan-63');
        assert.ok(run.facts.some(fact => fact.concept === 'service-eligible' && fact.equipmentId === equipmentId && fact.modelId === 'F-300'));
      } else {
        assert.equal(run.status, 'blocked', run.detail);
        assert.equal(invocations.length, 0);
        assert.equal(run.calls.length, 0);
        assert.equal(answer, undefined);
        assert.ok(!run.facts.some(fact => ['service-eligible', 'service-estimate', 'service-decision', 'quote-report'].includes(fact.concept)));
      }
      assert.deepEqual(run.calls.map(call => ({tool: call.tool, args: call.args})), invocations);
      const row = {id: ref('case_' + (cases.length + 1)), type: 'knowledge-demo.case', name: equipmentId,
        expected: equipmentId === 'fan-63' ? 'solved' : 'blocked', status: run.status, calls: invocations.length,
        retrieved: run.retrievals.reduce((total, retrieval) => total + (retrieval.records ?? 0), 0),
        ...(answer ? {answer: answer.text, cents: answer.cents, withinBudget: answer.withinBudget} : {})};
      cases.push({row, run, answer});
      for (const [name, text] of [['request', requestText], ['report', run.reportText], ['progress', run.progressText],
        ['trace', run.traceText], ['state', run.stateText], ['facts', serializeNativeFacts(run.facts, {catalog: prepared.catalog})]])
        await save(equipmentId + '/' + name + '.sop', text);
      for (const [index, plan] of run.plans.entries()) await save(equipmentId + '/plan-' + (index + 1) + '.sop', plan.text);
      for (const [index, observation] of run.observations.entries()) await save(equipmentId + '/observation-' + (index + 1) + '.sop', observation.text);
    }
    assert.deepEqual(await store.info(), stable);
    invariant('behavior-and-purity', 'fan-63 produces 13813 cents within its 15000-cent budget; fan-64 lacks the service-needed premise and executes no tools. Quotation leaves the source store unchanged.');
    invariant('runtime', process.version + '; ' + process.platform + '/' + process.arch + '; isolated SQLite; five input assertions; deterministic engine clock=' + clock() + '.');
    const rows = [...cases.map(item => item.row), ...invariants];
    assert.deepEqual(validateWires(rows, knowledgeDemoSchemas), []);
    const summaryText = serializeCircuit(rows);
    await save('summary.sop', summaryText);
    return {outputDirectory: output, dbPath, cases, imported: imported.root, repeated: repeated.root, summaryText};
  } finally { await store.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runFacilityDemo({outputDirectory: process.argv[2]});
  process.stdout.write('# Evidence directory: ' + result.outputDirectory + '\n' + result.summaryText);
}
