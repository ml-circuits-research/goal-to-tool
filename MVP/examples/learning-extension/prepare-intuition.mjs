/** Prepare the supplied collection and retain an honest, isolated readiness assessment. */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir, cp, copyFile, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseSop, serializeCircuit, validateWires } from '../../src/sop.mjs';
import { schemasText } from '../../src/contracts.mjs';
import {
  loadCollection, datasetFromSop, datasetSchemas, collectionSchemas, verifySupport,
  solveCandidates, loadModel, evaluateDataset, evaluationSchemas,
} from '../../src/intuition/index.mjs';

const exec = promisify(execFile), root = fileURLToPath(new URL('../../', import.meta.url));
const ref = id => ({ $ref: id });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type, required: true }])) });
export const preparationReviewSchemas = {
  'skill-forward.readiness': shape({ episodes: 'number', candidates: 'number', positives: 'number', negatives: 'number', unknowns: 'number', frozenGroups: 'number', preparedGroups: 'number', readyForTraining: 'boolean', readyForEvaluation: 'boolean', trainedModels: 'number', reason: 'string' }),
  'skill-forward.split': shape({ split: 'string', episodes: 'number', groups: 'number', positives: 'number', negatives: 'number', unknowns: 'number' }),
  'skill-forward.replay': shape({ episode: 'string', group: 'string', family: 'string', source: 'string', model: 'string', policy: 'string', budget: 'number', candidates: 'number', support: 'number', retainedSupport: 'number', supportRecallInPool: 'number', selectionRecall: 'number', precision: 'number', solved: 'boolean', complete: 'boolean', operations: 'number', retrievalQuery: 'string', interpretation: 'string' }),
  'skill-forward.command': shape({ command: 'string', exitCode: 'number', stdout: 'string', stderr: 'string' }),
  'skill-forward.training-gate': shape({ scriptSha256: 'string', datasetSha256: 'string', version: 'string', exitCode: 'number', rejected: 'boolean', modelWeightsCreated: 'number', detail: 'string' }),
  'skill-forward.integrity': shape({ path: 'string', before: 'string', after: 'string', unchanged: 'boolean' }),
};

async function filesUnder(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function snapshotInputs() {
  const directories = ['data/intuition', 'models/intuition-relevance', 'catalog/default'];
  const paths = (await Promise.all(directories.map(path => filesUnder(resolve(root, path))))).flat();
  paths.push(resolve(root, 'examples/learning-extension/weighted-mean.mjs'));
  return new Map(await Promise.all(paths.sort().map(async path => [relative(root, path), sha256(await readFile(path))])));
}

async function probeTrainingGate(outputDirectory, datasetPath) {
  // The unmodified trainer is copied to isolate all possible script-owned output paths.
  const isolated = await mkdtemp(join(outputDirectory, 'training-runtime-'));
  const original = resolve(root, 'scripts/intuition-train.mjs'), version = 'skill-forward-preparation-v1';
  const scriptSha256 = sha256(await readFile(original));
  const target = join(isolated, 'scripts/intuition-train.mjs'), modelDirectory = join(isolated, 'models/candidate');
  let exitCode = 0, stdout = '', stderr = '', modelWeightsCreated = 0;
  try {
    await cp(resolve(root, 'src'), join(isolated, 'src'), { recursive: true });
    await mkdir(join(isolated, 'scripts'), { recursive: true });
    await copyFile(original, target);
    await copyFile(resolve(root, 'scripts/intuition-fit.py'), join(isolated, 'scripts/intuition-fit.py'));
    assert.equal(sha256(await readFile(target)), scriptSha256);
    try {
      const run = await exec(process.execPath, [target, datasetPath, modelDirectory, version], { cwd: isolated, maxBuffer: 1024 * 1024 });
      stdout = run.stdout; stderr = run.stderr;
    } catch (error) {
      if (typeof error.code !== 'number') throw error;
      exitCode = error.code; stdout = error.stdout ?? ''; stderr = error.stderr ?? '';
    }
    const files = await filesUnder(isolated);
    modelWeightsCreated = files.filter(path => /intuition-(?:relevance|linear)-skill-forward-preparation-v1\.sop$/.test(path)).length;
    assert.notEqual(exitCode, 0);
    assert.match(stderr, /Training and validation each require independently labelled positive and negative examples/);
    assert.equal(modelWeightsCreated, 0);
  } finally {
    await rm(isolated, { recursive: true, force: true });
  }
  const row = { id: ref('training_gate'), type: 'skill-forward.training-gate', scriptSha256, datasetSha256: sha256(await readFile(datasetPath)), version, exitCode, rejected: true, modelWeightsCreated,
    detail: 'The unchanged trainer rejected missing independent positive/negative classes in train and validation before fitting. Its temporary runtime copy was removed.' };
  return { row, command: { id: ref('training_command'), type: 'skill-forward.command', command: 'node <isolated-copy>/scripts/intuition-train.mjs <prepared>/episodes.sop <isolated-copy>/models/candidate ' + version, exitCode, stdout, stderr } };
}

export async function prepareCollectionIteration({ outputDirectory } = {}) {
  outputDirectory = resolve(outputDirectory ?? resolve(root, 'runs/skill-forward/intuition'));
  await mkdir(outputDirectory, { recursive: true });
  const before = await snapshotInputs();
  const sourcePath = resolve(root, 'data/intuition/collection-demo/events.sop'), frozenPath = resolve(root, 'models/intuition-relevance/groups.sop');
  const [source, frozenText] = await Promise.all([readFile(sourcePath, 'utf8'), readFile(frozenPath, 'utf8')]);
  const collection = loadCollection(source), frozenRows = parseSop(frozenText).wires;
  const save = (name, text) => writeFile(join(outputDirectory, name), text);
  await mkdir(join(outputDirectory, 'source'), { recursive: true });
  await save('source/events.sop', source); await save('source/frozen-groups.sop', frozenText);
  const preparedDirectory = join(outputDirectory, 'prepared');
  const args = ['scripts/intuition-prepare.mjs', preparedDirectory, 'data/intuition/collection-demo/events.sop', '--groups', 'models/intuition-relevance/groups.sop'];
  const preparationCommand = await exec(process.execPath, args, { cwd: root, maxBuffer: 1024 * 1024 });
  const reportText = await readFile(join(preparedDirectory, 'report.sop'), 'utf8');
  assert.deepEqual(validateWires(parseSop(reportText).wires, collectionSchemas), []);
  const episodes = datasetFromSop(await readFile(join(preparedDirectory, 'episodes.sop'), 'utf8'));
  const preparedGroups = new Map(parseSop(await readFile(join(preparedDirectory, 'groups.sop'), 'utf8')).wires.map(row => [row.name, row.split]));
  for (const row of frozenRows) assert.equal(preparedGroups.get(row.name), row.split);
  const splits = ['train', 'validation', 'test'].map(split => {
    const subset = episodes.filter(episode => episode.split === split);
    return { id: ref('split_' + split), type: 'skill-forward.split', split, episodes: subset.length, groups: new Set(subset.map(episode => episode.group)).size,
      positives: subset.reduce((n, episode) => n + episode.labels.filter(label => label.relevance === 1).length, 0),
      negatives: subset.reduce((n, episode) => n + episode.labels.filter(label => label.relevance === 0).length, 0),
      unknowns: subset.reduce((n, episode) => n + episode.candidates.length - episode.labels.length, 0) };
  });
  const readiness = { id: ref('readiness'), type: 'skill-forward.readiness', episodes: episodes.length, candidates: episodes.reduce((n, episode) => n + episode.candidates.length, 0),
    positives: splits.reduce((n, split) => n + split.positives, 0), negatives: splits.reduce((n, split) => n + split.negatives, 0), unknowns: splits.reduce((n, split) => n + split.unknowns, 0),
    frozenGroups: frozenRows.length, preparedGroups: preparedGroups.size,
    readyForTraining: splits.filter(row => row.split !== 'test').every(row => row.groups > 0 && row.positives > 0 && row.negatives > 0),
    readyForEvaluation: splits.filter(row => row.split !== 'train').every(row => row.groups > 0), trainedModels: 0,
    reason: 'One verified group, no verified negative labels, and no representative validation/test groups. Preserve all 44 unknown candidates; do not fabricate negatives.' };
  assert.equal(readiness.readyForTraining, false); assert.equal(readiness.readyForEvaluation, false);
  const replayRows = [];
  for (const episode of episodes) {
    const support = episode.labels.filter(label => label.relevance === 1).map(label => label.candidate);
    const checked = verifySupport(episode, support);
    assert.equal(checked.solved, true); assert.equal(checked.complete, true);
    const selected = collection.events.find(event => event.episode === episode.id && event.kind === 'selected');
    assert.ok(selected);
    const byId = new Map(episode.candidates.map(candidate => [candidate.id, candidate]));
    const candidates = selected.candidateIds.map(id => byId.get(id));
    assert.ok(candidates.every(Boolean));
    const selectedCheck = solveCandidates(episode.goal, candidates);
    const retainedSupport = support.filter(id => selected.candidateIds.includes(id)).length;
    replayRows.push({ id: ref('replay_' + replayRows.length), type: 'skill-forward.replay', episode: episode.id, group: episode.group, family: episode.family,
      source: 'recorded-selection-replayed', model: selected.modelId, policy: selected.policy, budget: candidates.length, candidates: episode.candidates.length,
      support: support.length, retainedSupport, supportRecallInPool: support.filter(id => episode.candidates.some(candidate => candidate.id === id)).length / support.length,
      selectionRecall: retainedSupport / support.length, precision: retainedSupport / candidates.length, solved: selectedCheck.solved, complete: selectedCheck.complete, operations: selectedCheck.operations,
      retrievalQuery: 'not recorded; the snapshot contains the semantic goal and bounded candidate pool only',
      interpretation: 'The recorded top-24 selection is successful. Reduced-budget replays are separate diagnostics, not relabelled failures in the original log.' });
  }
  const [neural, linear] = await Promise.all(['intuition-relevance-v1.sop', 'intuition-linear-v1.sop'].map(async name => loadModel(await readFile(resolve(root, 'models/intuition-relevance', name), 'utf8'))));
  const metricRows = evaluateDataset(episodes, { neural, linear, ks: [12, 24] }).map((row, index) => ({ id: ref('diagnostic_' + index), type: 'intuition.metric', ...row }));
  assert.deepEqual(validateWires(metricRows, evaluationSchemas), []);
  const probe = await probeTrainingGate(outputDirectory, join(preparedDirectory, 'episodes.sop'));
  const sourceRows = [{ id: ref('source'), type: 'intuition.source', name: 'collection-demo-offline-preparation', version: 'skill-forward-v1', origin: 'local:data/intuition/collection-demo/events.sop',
    license: 'project-generated; no independent distribution grant asserted', artifact: 'source/events.sop', checksum: sha256(source), transform: 'scripts/intuition-prepare.mjs#prepareCollections; frozen existing group registry',
    verification: 'finite-positive-horn-v1 replay; unknown candidates excluded from loss', status: 'prepared-not-trained' }];
  assert.deepEqual(validateWires(sourceRows, datasetSchemas), []);
  const after = await snapshotInputs();
  assert.deepEqual([...after.keys()], [...before.keys()]);
  const integrityRows = [...before].map(([path, hash], index) => ({ id: ref('integrity_' + index), type: 'skill-forward.integrity', path, before: hash, after: after.get(path), unchanged: hash === after.get(path) }));
  assert.ok(integrityRows.every(row => row.unchanged), 'A protected source, default catalog or shipped intuition artifact changed during preparation.');
  const commandRows = [{ id: ref('preparation_command'), type: 'skill-forward.command', command: 'node ' + args.join(' '), exitCode: 0, stdout: preparationCommand.stdout, stderr: preparationCommand.stderr }, probe.command];
  const reviewRows = [readiness, ...splits, ...replayRows, probe.row];
  assert.deepEqual(validateWires([...reviewRows, ...commandRows, ...integrityRows], preparationReviewSchemas), []);
  await save('readiness.sop', serializeCircuit(reviewRows));
  await save('diagnostic-metrics.sop', serializeCircuit(metricRows));
  await save('commands.sop', serializeCircuit(commandRows));
  await save('source-manifest.sop', serializeCircuit(sourceRows));
  await save('input-integrity.sop', serializeCircuit(integrityRows));
  await save('schema.sop', schemasText({ ...preparationReviewSchemas, ...evaluationSchemas, ...datasetSchemas, ...collectionSchemas }, 'skill_forward_schema_'));
  return { readiness, splits, replayRows, metricRows, integrityRows, text: serializeCircuit([readiness, ...splits, probe.row]) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write((await prepareCollectionIteration({ outputDirectory: process.argv[2] })).text);
}
