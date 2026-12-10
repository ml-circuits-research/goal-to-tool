import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCatalog } from '../lib/contracts.mjs';
import { openSqliteFactStore } from '../knowledge/fact-store-sqlite.mjs';
import { serializeNativeFacts } from '../lib/native-facts.mjs';
import { v } from '../lib/terms.mjs';
import { storageCatalog, datum } from './storage-fixture.mjs';

const catalog = loadCatalog(storageCatalog);
const entry = (id, value = 1, observedAt = 10, source = 'register-a') => ({
    fact: datum(id, value), source, observedAt,
});
async function memoryStore(run, customCatalog = catalog) {
    const store = await openSqliteFactStore({ path: ':memory:', catalog: customCatalog, clock: () => 1000 });
    try { return await run(store); }
    finally { await store.close(); }
}

// These tests exercise observable import and pagination guarantees, including
// rejection without partial writes; they do not treat successful parsing as truth.
test('checked preview is read-only and an exact replay does not change the store generation', async () => memoryStore(async store => {
    const input = [entry('a'), entry('b', 2, 15, 'register-b'), entry('a')];
    const before = await store.info();
    const preview = await store.previewImport(input);
    assert.equal(preview.ok, true);
    assert.deepEqual(preview.counts, { insert: 2, update: 0, refresh: 0, unchanged: 1, reject: 0 });
    assert.deepEqual(await store.info(), before);
    const applied = await store.importEntries(input, { expectedSnapshot: preview.snapshot });
    assert.equal(applied.imported, 2);
    assert.equal(applied.previousSnapshot, preview.snapshot);
    assert.equal(applied.generation, before.generation + 1);
    const replay = await store.importEntries(input);
    assert.equal(replay.imported, 0);
    assert.equal(replay.snapshot, applied.snapshot);
    const rows = (await store.query({ concept: 'datum' })).records;
    assert.deepEqual(rows.map(row => [row.fact.theme, row.source, row.observedAt]), [
        ['a', 'register-a', 10], ['b', 'register-b', 15],
    ]);
}));

test('conflicting checked import rolls back the whole batch and requires an explicit update policy', async () => memoryStore(async store => {
    await store.importEntries([entry('a')]);
    const before = await store.info();
    const changes = [entry('new', 7), entry('a', 2, 20)];
    const preview = await store.previewImport(changes);
    assert.equal(preview.ok, false);
    assert.equal(preview.decisions[1].reason, 'different_fact');
    await assert.rejects(store.importEntries(changes), error => error.code === 'import_conflict' && error.report.counts.reject === 1);
    assert.deepEqual(await store.info(), before);
    assert.equal((await store.query({ concept: 'datum', theme: 'new' })).records.length, 0);
    const applied = await store.importEntries(changes, { policy: 'same-source-newer', expectedSnapshot: preview.snapshot });
    assert.equal(applied.counts.update, 1);
    assert.equal((await store.query({ concept: 'datum', theme: 'a' })).records[0].fact.quantity, 2);
}));

test('newer-only updates reject older, equally dated, undated and cross-source replacements', async () => memoryStore(async store => {
    await store.importEntries([entry('a', 1, 20), entry('undated', 1, null)]);
    for (const next of [entry('a', 2, 19), entry('a', 2, 20), entry('a', 2, null), entry('a', 2, 30, 'register-b'), entry('undated', 2, 30)]) {
        const before = await store.info();
        const preview = await store.previewImport([next], { policy: 'same-source-newer' });
        assert.equal(preview.ok, false);
        await assert.rejects(store.importEntries([next], { policy: 'same-source-newer' }), error => error.code === 'import_conflict');
        assert.deepEqual(await store.info(), before);
    }
    // Equal facts from a second source are not silently relabelled either.
    const equalOtherSource = await store.previewImport([entry('a', 1, 30, 'register-b')]);
    assert.equal(equalOtherSource.decisions[0].reason, 'different_source');
}));

test('reobservation refreshes only newer same-source evidence and an older replay is a no-op', async () => memoryStore(async store => {
    await store.importEntries([entry('a', 1, null)]);
    const refreshed = await store.importEntries([entry('a', 1, 20)]);
    assert.equal(refreshed.counts.refresh, 1);
    const older = await store.importEntries([entry('a', 1, 15)]);
    assert.equal(older.imported, 0);
    assert.equal(older.snapshot, refreshed.snapshot);
    assert.equal((await store.query({ concept: 'datum', theme: 'a' })).records[0].observedAt, 20);
}));

test('different observations of one identity in a batch are rejected independently of their order', async () => memoryStore(async store => {
    const input = [entry('a', 1, 10), entry('a', 2, 20), entry('new')];
    const before = await store.info();
    for (const rows of [input, [...input].reverse()]) {
        const preview = await store.previewImport(rows, { policy: 'same-source-newer' });
        assert.equal(preview.counts.reject, 2);
        assert.ok(preview.decisions.filter(row => row.kind === 'reject').every(row => row.reason === 'conflicting_batch_identity'));
        await assert.rejects(store.importEntries(rows, { policy: 'same-source-newer' }), error => error.code === 'import_conflict');
        assert.deepEqual(await store.info(), before);
    }
}));

test('snapshot compare-and-swap rejects changes made by a second connection after preview', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sop-import-cas-'));
    const path = join(directory, 'knowledge.sqlite');
    const first = await openSqliteFactStore({ path, catalog, clock: () => 1000 });
    const second = await openSqliteFactStore({ path, catalog, clock: () => 1000 });
    try {
        const preview = await first.previewImport([entry('planned')]);
        await second.importEntries([entry('other')]);
        await assert.rejects(first.importEntries([entry('planned')], { expectedSnapshot: preview.snapshot }), error => error.code === 'stale_snapshot');
        assert.equal((await first.info()).count, 1);
        assert.equal((await first.query({ concept: 'datum', theme: 'planned' })).records.length, 0);
    }
    finally {
        await first.close();
        await second.close();
        await rm(directory, { recursive: true, force: true });
    }
});

test('native SOP import preserves each evidence source and observation time, using defaults only when absent', async () => memoryStore(async store => {
    const sop = '# Imported source records\n' + serializeNativeFacts([datum('a'), datum('b'), datum('c')], {
        catalog,
        metadata: [{ source: 'source-a', observedAt: 10 }, { source: 'source-b', observedAt: 20 }],
    });
    await store.importSop(sop, { source: 'fallback', observedAt: 30 });
    const rows = (await store.query({ concept: 'datum' })).records;
    assert.deepEqual(rows.map(row => [row.fact.theme, row.source, row.observedAt]), [
        ['a', 'source-a', 10], ['b', 'source-b', 20], ['c', 'fallback', 30],
    ]);
}));

test('checked ingestion rejects missing, malformed or future metadata without writing facts', async () => memoryStore(async store => {
    for (const bad of [
        { fact: datum('a'), source: 'a' },
        entry('a', 1, 1001),
        entry('a', 1, -1),
        entry('a', 1, Infinity),
        entry('a', 1, 10, '   '),
    ]) {
        await assert.rejects(store.previewImport([bad]), TypeError);
        await assert.rejects(store.importEntries([bad]), TypeError);
        assert.equal((await store.info()).count, 0);
    }
    await assert.rejects(store.importEntries([entry('a')], { policy: 'overwrite' }), /Unknown import policy/);
}));

const graphCatalog = loadCatalog(`
@edge fact.spec concept="edge" mode="state"
@edge_id fact.slot fact=$edge role="edgeId" datatype="string" required=true
@edge_from fact.slot fact=$edge role="fromNode" datatype="string" required=true
@edge_to fact.slot fact=$edge role="toNode" datatype="string" required=true
@edge_key fact.key fact=$edge role="edgeId" order=1
`);

test('a repeated-variable query advances through bounded empty pages and finds all matching loops', async () => memoryStore(async store => {
    const edges = Array.from({ length: 100 }, (_, index) => ({
        concept: 'edge', edgeId: 'edge-' + index, fromNode: 'node-' + index,
        toNode: 'node-' + ([70, 96].includes(index) ? index : index + 1),
    }));
    await store.importFacts(edges);
    const pattern = { concept: 'edge', fromNode: v('same'), toNode: v('same') };
    let cursor = null, snapshot = null;
    const found = [];
    let pages = 0;
    do {
        const page = await store.query(pattern, { limit: 1, maxExamined: 7, cursor, snapshot });
        assert.ok(page.examined <= 7);
        if (pages === 0) {
            assert.equal(page.records.length, 0);
            assert.equal(page.complete, false);
            assert.equal(page.budgetExhausted, true);
        }
        if (!page.complete)
            assert.notEqual(page.nextCursor, cursor);
        found.push(...page.records.map(row => row.fact.edgeId));
        cursor = page.nextCursor;
        snapshot = page.snapshot;
        assert.ok(++pages < 30);
    } while (cursor !== null);
    assert.deepEqual(found, ['edge-70', 'edge-96']);
    assert.ok(pages > 2);
}, graphCatalog));

test('common bound-role filters are applied inside a bounded candidate window rather than scanning to a match', async () => memoryStore(async store => {
    await store.importFacts(Array.from({ length: 100 }, (_, index) => datum('item-' + index, index, index < 60 ? 'bulk' : 'wanted')));
    const pattern = { concept: 'datum', property: 'wanted' };
    const first = await store.query(pattern, { limit: 3, maxExamined: 9 });
    assert.equal(first.records.length, 0);
    assert.equal(first.examined, 9);
    assert.equal(first.complete, false);
    let cursor = first.nextCursor, count = 0;
    const ids = new Set();
    while (cursor !== null) {
        const page = await store.query(pattern, { limit: 3, maxExamined: 9, cursor, snapshot: first.snapshot });
        assert.ok(page.examined <= 9);
        assert.ok(page.records.length <= 3);
        for (const row of page.records) {
            assert.equal(row.fact.property, 'wanted');
            assert.ok(!ids.has(row.fact.theme));
            ids.add(row.fact.theme);
        }
        count += page.records.length;
        cursor = page.nextCursor;
    }
    assert.equal(count, 40);
}));

test('an exact candidate-budget boundary requires a final completion page and cannot assert premature coverage', async () => memoryStore(async store => {
    await store.importFacts([datum('a'), datum('b'), datum('c'), datum('d')]);
    const first = await store.query({ concept: 'datum' }, { maxExamined: 2 });
    const second = await store.query({ concept: 'datum' }, { maxExamined: 2, cursor: first.nextCursor });
    const final = await store.query({ concept: 'datum' }, { maxExamined: 2, cursor: second.nextCursor });
    assert.equal(first.complete, false);
    assert.equal(second.complete, false);
    assert.equal(final.complete, true);
    assert.equal(final.records.length, 0);
    assert.equal(final.nextCursor, null);
    for (const value of [0, -1, 1.5, NaN, Infinity, 1000001])
        await assert.rejects(store.query({ concept: 'datum' }, { maxExamined: value }), /maxExamined/);
}));
