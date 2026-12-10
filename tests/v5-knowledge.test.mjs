import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseCsv, parseKnowledgePackage, prepareKnowledgePackage, knowledgeReport, knowledgeReportSchemas } from '../knowledge/knowledge-package.mjs';
import { loadKnowledgePackage, previewKnowledgePackage, importKnowledgePackage, checkKnowledgePackage } from '../knowledge/knowledge-node.mjs';
import { parseSop, validateWires } from '../lib/sop.mjs';

const catalogText = `
@state type.spec name="account-state" kind="scalar" base="string"
@open type.enum of=$state value="open"
@closed type.enum of=$state value="closed"
@account fact.spec concept="account" mode="state"
@id fact.slot fact=$account role="accountId" datatype="string" required=true
@status fact.slot fact=$account role="status" datatype="account-state" required=true
@amount fact.slot fact=$account role="balance" datatype="integer" required=true
@key fact.key fact=$account role="accountId" order=1
@derived fact.spec concept="eligible" mode="derived"
@derived_id fact.slot fact=$derived role="accountId" datatype="string" required=true
@derived_key fact.key fact=$derived role="accountId" order=1
`;
const manifestText = `
@pack knowledge.package name="account-fixture" version="1.0" catalog="catalog.sop" policy="reject-conflict"
@source knowledge.source name="registry" uri="urn:synthetic:registry" license="synthetic-test"
@map knowledge.mapping concept="account"
@id knowledge.field mapping=$map column="ID" role="accountId" datatype="string"
@status knowledge.field mapping=$map column="State" role="status" datatype="string"
@amount knowledge.field mapping=$map column="Balance" role="balance" datatype="integer"
@active knowledge.value mapping=$map role="status" from="Active" to="open"
@inactive knowledge.value mapping=$map role="status" from="Inactive" to="closed"
@rows knowledge.dataset source=$source path="accounts.csv" format="csv" mapping=$map observedAt=1000
@wanted kb.pattern concept="account" accountId="a1" status="open" balance=5
@check knowledge.check name="active-account" pattern=$wanted min=1 max=1
`;
const csv = 'ID,State,Balance\na1,Active,5\na2,Inactive,0\n';
const storedRow = (id = 'stored_1', accountId = 'a1') => ({ id, fact: { concept: 'account', accountId, status: 'open', balance: 5, polarity: 'positive' }, source: 'registry', observedAt: 1000 });
const prepare = (manifest = manifestText, rows = csv, extra = {}) => prepareKnowledgePackage({ manifestText: manifest, catalogText, datasets: new Map([['accounts.csv', rows]]), ...extra });
async function fixture(t, manifest = manifestText, datasets = { 'accounts.csv': csv }) {
    const root = await mkdtemp(join(tmpdir(), 'sop-kpkg-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(join(root, 'package.sop'), manifest);
    await writeFile(join(root, 'catalog.sop'), catalogText);
    for (const [path, text] of Object.entries(datasets)) await writeFile(join(root, path), text);
    return { root, manifest: join(root, 'package.sop'), dbPath: join(root, 'facts.sqlite') };
}

test('package maps explicit source vocabulary into typed canonical facts without inferred equivalence', () => {
    const prepared = prepare();
    assert.equal(prepared.entries.length, 2);
    assert.deepEqual(prepared.entries[0], { fact: { concept: 'account', accountId: 'a1', status: 'open', balance: 5, polarity: 'positive' }, source: 'registry', observedAt: 1000 });
    assert.throws(() => prepare(manifestText, csv.replace('Active', 'Enabled')), /Unmapped source value/);
    assert.throws(() => prepare(manifestText, csv.replace(',5', ',5tail')), /complete decimal integer/);
    assert.throws(() => prepare(manifestText.replace('to="open"', 'to="unrecognized"')), /must be account-state/);
});

test('CSV handles quoting, separators and multiline values while rejecting ambiguous syntax and unsafe numeric conversion', () => {
    assert.deepEqual(parseCsv('\uFEFFA;B\r\n"a;b";"one\nline"\r\n"a""b";value\r\n', { delimiter: ';' }), { header: ['A', 'B'], rows: [['a;b', 'one\nline'], ['a"b', 'value']] });
    for (const malformed of ['A,A\n1,2', 'A,B\n1', 'A\n"one"tail', 'A\na"b', 'A\n"unterminated']) assert.throws(() => parseCsv(malformed));
    assert.throws(() => prepare(manifestText, csv.replace(',5', ',9007199254740993')), /safe/);
    assert.throws(() => prepare(manifestText, csv, { limits: { maxFacts: 1 } }), /budget/);
});

test('manifest rejects dangling references, duplicate roles, unused patterns, undeclared fields and package path traversal', () => {
    assert.throws(() => prepare(manifestText.replace('mapping=$map observedAt', 'mapping=$missing observedAt')), /Reference/);
    assert.throws(() => prepare(manifestText + '@duplicate knowledge.field mapping=$map column="ID" role="accountId" datatype="string"\n'), /Duplicate mapped role/);
    assert.throws(() => prepare(manifestText + '@unused kb.pattern concept="account" accountId="other"\n'), /Unreferenced/);
    assert.throws(() => prepare(manifestText.replace('role="balance"', 'role="unregistered"')), /undeclared role/);
    assert.throws(() => parseKnowledgePackage(manifestText.replace('catalog.sop', '../catalog.sop')), /confined relative/);
    assert.throws(() => parseKnowledgePackage(manifestText + '@execute tool.spec name="evil"\n'), /unknown wire/);
});

test('SOP imports preserve individual evidence and reject forged source or directly asserted derived facts', () => {
    const manifest = manifestText.replace('path="accounts.csv" format="csv" mapping=$map observedAt=1000', 'path="facts.sop" format="sop" observedAt=1000');
    const facts = '@a kb.fact concept="account" accountId="a1" status="open" balance=5\n@e kb.evidence fact=$a source="registry" observedAt=850\n';
    const load = data => prepareKnowledgePackage({ manifestText: manifest, catalogText, datasets: new Map([['facts.sop', data]]) });
    assert.equal(load(facts).entries[0].observedAt, 850);
    assert.equal(load(facts.split('\n')[0]).entries[0].observedAt, 1000);
    assert.throws(() => load(facts.replace('source="registry"', 'source="other"')), /source disagrees/);
    assert.throws(() => load('@a kb.fact concept="eligible" accountId="a1"\n'), /cannot bypass a derived/);
});

test('bounded local loader rejects external symlinks and fingerprints content changes', async t => {
    const { root, manifest } = await fixture(t);
    const before = await loadKnowledgePackage(manifest);
    await writeFile(join(root, 'accounts.csv'), csv.replace(',5', ',6'));
    const after = await loadKnowledgePackage(manifest);
    assert.notEqual(before.digest, after.digest);
    await assert.rejects(loadKnowledgePackage(manifest, { limits: { maxBytes: 30 } }), /byte budget/);
    const outside = await mkdtemp(join(tmpdir(), 'sop-kpkg-external-'));
    t.after(() => rm(outside, { recursive: true, force: true }));
    await writeFile(join(outside, 'secret.sop'), catalogText);
    await symlink(join(outside, 'secret.sop'), join(root, 'outside.sop'));
    await writeFile(manifest, manifestText.replace('catalog.sop', 'outside.sop'));
    await assert.rejects(loadKnowledgePackage(manifest), /escapes root/);
});

test('preview, content-bound atomic import, idempotent replay and stored checks form an executable procedure', async t => {
    const { manifest, dbPath } = await fixture(t);
    const prepared = await loadKnowledgePackage(manifest);
    const preview = await previewKnowledgePackage(prepared, { dbPath });
    assert.equal(preview.counts.insert, 2);
    const emptyChecks = await checkKnowledgePackage(prepared, { dbPath });
    assert.equal(emptyChecks.status, 'failed');
    await assert.rejects(importKnowledgePackage(prepared, { dbPath, expectedSnapshot: preview.snapshot, expectedDigest: 'changed' }), error => error.code === 'stale_package');
    const imported = await importKnowledgePackage(prepared, { dbPath, expectedSnapshot: preview.snapshot, expectedDigest: preview.digest });
    assert.equal(imported.imported, 2);
    const passed = await checkKnowledgePackage(prepared, { dbPath });
    assert.equal(passed.ok, true);
    assert.equal(passed.checks[0].complete, true);
    const replay = await previewKnowledgePackage(prepared, { dbPath });
    const duplicate = await importKnowledgePackage(prepared, { dbPath, expectedSnapshot: replay.snapshot, expectedDigest: prepared.digest });
    assert.equal(duplicate.imported, 0);
    assert.equal(duplicate.generation, imported.generation);
    const report = knowledgeReport('check', prepared, passed);
    assert.deepEqual(validateWires(parseSop(report).wires, knowledgeReportSchemas), []);
    assert.match(report, /knowledge\.check-result/);
});

test('checks distinguish witnessed lower bound, exhaustive upper bound and an exhausted examination budget', async () => {
    const prepared = prepare();
    prepared.manifest.checks = [{ name: 'lower', min: 1, pattern: { concept: 'account' } }, { name: 'upper', min: 0, max: 1, pattern: { concept: 'account' } }];
    const store = { query: async () => ({ records: [storedRow()], examined: 1, complete: false, snapshot: 's:1', nextCursor: 'next' }) };
    const result = await checkKnowledgePackage(prepared, { store, maxExamined: 1 });
    assert.equal(result.checks[0].status, 'passed');
    assert.equal(result.checks[0].complete, false);
    assert.equal(result.checks[1].status, 'inconclusive');
    assert.equal(result.ok, false);
});

test('CLI emits SOP for successful validation and rejected import without raw JSON output', async t => {
    const { manifest, dbPath } = await fixture(t);
    const exec = promisify(execFile), script = resolve('scripts/knowledge.mjs');
    const valid = await exec(process.execPath, [script, 'validate', manifest]);
    const report = parseSop(valid.stdout).wires[0];
    assert.equal(report.type, 'knowledge.report'); assert.equal(report.status, 'ok'); assert.equal(report.digest.length, 64);
    try {
        await exec(process.execPath, [script, 'import', manifest, '--db', dbPath]);
        assert.fail('Unreviewed import must fail');
    } catch (error) {
        assert.equal(error.code, 1);
        const rejected = parseSop(error.stdout).wires[0];
        assert.equal(rejected.status, 'rejected'); assert.match(rejected.detail, /snapshot and --digest/);
    }
});

test('package checks retain one snapshot across separate assertions', async () => {
    const prepared = prepare();
    prepared.manifest.checks = [
        { name: 'first', min: 1, max: 1, pattern: { concept: 'account' } },
        { name: 'second', min: 1, max: 1, pattern: { concept: 'account' } },
    ];
    const snapshots = [];
    const store = { query: async (_pattern, options) => {
        snapshots.push(options.snapshot);
        return { records: [storedRow()], examined: 1, complete: true, snapshot: 'stable:1', nextCursor: null };
    } };
    const result = await checkKnowledgePackage(prepared, { store });
    assert.equal(result.ok, true);
    assert.equal(result.snapshot, 'stable:1');
    assert.deepEqual(snapshots, [null, 'stable:1']);
});


test('governed import binds compiled data, policy and catalog to the validated source package', async t => {
    const { manifest, dbPath } = await fixture(t);
    const prepared = await loadKnowledgePackage(manifest);
    const preview = await previewKnowledgePackage(prepared, { dbPath });
    const options = { dbPath, expectedSnapshot: preview.snapshot, expectedDigest: prepared.digest };
    assert.throws(() => { prepared.entries[0].fact.balance = 999; }, TypeError);
    assert.throws(() => { prepared.entries = []; }, TypeError);
    assert.throws(() => { prepared.manifest.policy = 'same-source-newer'; }, TypeError);
    assert.throws(() => { prepared.catalog = {}; }, TypeError);
    const forged = { ...prepare(), digest: prepared.digest };
    await assert.rejects(importKnowledgePackage(forged, options), error => error.code === 'unbound_package');
    await assert.rejects(importKnowledgePackage({ ...prepared, entries: [] }, options), error => error.code === 'unbound_package');
    // Freezing a JavaScript Map does not freeze its entries: private binding must detect this.
    prepared.catalog.facts.delete('account');
    await assert.rejects(importKnowledgePackage(prepared, options), error => error.code === 'stale_package');
    await assert.rejects(previewKnowledgePackage(prepared, { dbPath }), error => error.code === 'stale_package');
    const reloaded = await loadKnowledgePackage(manifest);
    const unchanged = await previewKnowledgePackage(reloaded, { dbPath });
    assert.equal(unchanged.snapshot, preview.snapshot);
    assert.equal(unchanged.counts.insert, 2);
    const accepted = await importKnowledgePackage(reloaded, options);
    assert.equal(accepted.imported, 2);
});


test('stored checks reject off-scope facts and malformed or contradictory page envelopes', async () => {
    const prepared = prepare();
    const base = { records: [storedRow()], examined: 1, complete: true, snapshot: 's:1', nextCursor: null };
    const variants = [
        { ...base, records: [{ id: 'x', fact: { concept: 'nonexistent' } }] },
        { ...base, records: [storedRow('outside', 'not-requested')] },
        { ...base, snapshot: '' },
        { ...base, complete: 'true' },
        { ...base, nextCursor: 'still-more' },
        { ...base, complete: false },
        { ...base, cursor: 'disagrees' },
        { ...base, examined: 0 },
        { ...base, examined: 1.5 },
        { ...base, examined: 10001 },
        { ...base, records: undefined },
        { ...base, records: [{ fact: storedRow().fact }] },
    ];
    for (const page of variants) await assert.rejects(checkKnowledgePackage(prepared, { store: { query: async () => page } }), error => error.code === 'invalid_store_page');
    const lower = prepare();
    lower.manifest.checks = [{ name: 'one', min: 1, pattern: { concept: 'account' } }];
    await assert.rejects(checkKnowledgePackage(lower, { store: { query: async () => ({ ...base, records: [storedRow(), storedRow('stored_2', 'a2')], examined: 2 }) } }), /record limit/);
});

test('stored checks reject changed snapshots, repeated records/facts and cyclic cursors', async () => {
    const prepared = prepare();
    prepared.manifest.checks = [{ name: 'all', min: 0, max: 10, pattern: { concept: 'account' } }];
    const first = { records: [storedRow()], examined: 1, complete: false, snapshot: 's:1', nextCursor: 'page2' };
    const last = { records: [storedRow('stored_2', 'a2')], examined: 1, complete: true, snapshot: 's:1', nextCursor: null };
    for (const second of [
        { ...last, snapshot: 's:2' },
        { ...last, records: [storedRow()] },
        { ...last, records: [storedRow('other-id')] },
        { ...last, complete: false, nextCursor: 'page2' },
    ]) {
        const pages = [first, second];
        await assert.rejects(checkKnowledgePackage(prepared, { store: { query: async () => pages.shift() } }), error => error.code === 'invalid_store_page');
    }
    prepared.manifest.checks = [{ name: 'a', min: 1, max: 1, pattern: { concept: 'account' } }, { name: 'b', min: 1, max: 1, pattern: { concept: 'account' } }];
    let serial = 0;
    await assert.rejects(checkKnowledgePackage(prepared, { store: { query: async () => ({ ...last, snapshot: 's:' + ++serial }) } }), /snapshot changed/);
});

test('source digest preserves UTF-8 BOM bytes and rejected loaded imports retain digest in SOP report', async t => {
    const { root, manifest, dbPath } = await fixture(t);
    const before = await loadKnowledgePackage(manifest);
    await writeFile(manifest, '\uFEFF' + manifestText);
    const after = await loadKnowledgePackage(manifest);
    assert.notEqual(after.digest, before.digest);
    assert.deepEqual(after.entries, before.entries);
    const preview = await previewKnowledgePackage(after, { dbPath });
    try {
        await promisify(execFile)(process.execPath, [resolve('scripts/knowledge.mjs'), 'import', manifest, '--db', dbPath, '--snapshot', preview.snapshot, '--digest', before.digest]);
        assert.fail('Changed raw bytes require a new reviewed digest');
    } catch (error) {
        const report = parseSop(error.stdout).wires[0];
        assert.equal(report.error, 'stale_package');
        assert.equal(report.digest, after.digest);
    }
});
