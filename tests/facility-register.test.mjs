import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {eurosToCents, normalizeFacilitySource, packageRoot} from '../examples/facility-register/prepare.mjs';
import {runFacilityDemo} from '../scripts/facility-register-demo.mjs';

test('decimal euro adapter converts exactly and rejects ambiguous or lossy monetary inputs', () => {
  for (const [source, expected] of [['0', 0], ['0.01', 1], ['0.29', 29], ['110.50', 11050], ['150.00', 15000], ['12.3', 1230]])
    assert.equal(eurosToCents(source), expected);
  for (const source of ['110.501', '1e2', '-1.00', 'NaN', '11,50', ' 11.50', '11.50x', '', '9007199254740992'])
    assert.throws(() => eurosToCents(source));
});

test('declared mappings reject unknown identities, enum labels, malformed scalars and conflicting identities before import', async () => {
  const manifestText = await readFile(join(packageRoot, 'manifest.sop'), 'utf8');
  const catalogText = await readFile(join(packageRoot, 'catalog.sop'), 'utf8');
  const sourceTexts = new Map(await Promise.all(['equipment.csv', 'procedures.csv', 'budgets.csv'].map(async name =>
    [name, await readFile(join(packageRoot, 'source', name), 'utf8')])));
  const base = normalizeFacilitySource({manifestText, catalogText, sourceTexts});
  assert.equal(base.prepared.entries.length, 5);
  assert.equal(base.prepared.entries.find(item => item.fact.concept === 'procedure').fact.rateCentsPerHour, 11050);
  for (const [name, change, expected] of [
    ['equipment.csv', text => text.replace('SERVICE_DUE', 'BROKEN'), /Unmapped source value/],
    ['equipment.csv', text => text.replace('FAN-63', 'FAN-65'), /Unmapped source value/],
    ['budgets.csv', text => text.replace('FAN-63', 'FAN-65'), /Unmapped source value/],
    ['procedures.csv', text => text.replace('75', '75x'), /complete decimal integer/],
    ['procedures.csv', text => text.replace('110.50', '110.501'), /at most two fractional digits/],
    ['procedures.csv', text => text.replace('110.50', '10000000.01'), /EuroCents/],
    ['equipment.csv', text => text + 'FAN-63,F-300,OK\n', /Conflicting assertions/],
  ]) {
    const changed = new Map(sourceTexts);
    changed.set(name, change(changed.get(name)));
    assert.throws(() => normalizeFacilitySource({manifestText, catalogText, sourceTexts: changed}), expected);
  }
  const quoted = new Map(sourceTexts);
  quoted.set('procedures.csv', 'Model,Minutes,HourlyEUR\n"F-300","75","110.50"\n');
  assert.deepEqual(normalizeFacilitySource({manifestText, catalogText, sourceTexts: quoted}).prepared.entries, base.prepared.entries);
});

test('facility source imports through reviewed CLI and composes existing engine tools; ready equipment is blocked', async t => {
  const temporaryRoot = fileURLToPath(new URL('../../tmp/', import.meta.url));
  await mkdir(temporaryRoot, {recursive: true});
  const outputDirectory = await mkdtemp(join(temporaryRoot, 'facility-test-'));
  t.after(() => rm(outputDirectory, {recursive: true, force: true}));
  const result = await runFacilityDemo({outputDirectory});
  assert.equal(result.imported.imported, 5);
  assert.equal(result.repeated.imported, 0);
  assert.equal(result.cases[0].answer.cents, 13813);
  assert.equal(result.cases[1].run.calls.length, 0);
});
