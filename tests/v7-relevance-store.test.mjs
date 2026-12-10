import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadCatalog } from '../lib/contracts.mjs';
import { openSqliteFactStore } from '../knowledge/fact-store-sqlite.mjs';
import { createRemoteFactStore, encodeStorePacket, decodeStorePacket } from '../knowledge/fact-store.mjs';
import { createStoreRelevanceRetriever } from '../knowledge/relevance-store.mjs';
import { loadModel, rankCandidates } from '../lib/intuition/model.mjs';
import { parseSop } from '../lib/sop.mjs';

const neural = loadModel(await readFile(new URL('../models/intuition-relevance/intuition-relevance-v1.sop', import.meta.url), 'utf8'));
const linear = loadModel(await readFile(new URL('../models/intuition-relevance/intuition-linear-v1.sop', import.meta.url), 'utf8'));
const catalog = loadCatalog(`
@edge fact.spec concept="edge" mode="state"
@edge_id fact.slot fact=$edge role="edgeId" datatype="string" required=true
@edge_from fact.slot fact=$edge role="fromNode" datatype="string" required=true
@edge_to fact.slot fact=$edge role="toNode" datatype="string" required=true
@edge_cost fact.slot fact=$edge role="cost" datatype="integer" required=true
@edge_key fact.key fact=$edge role="edgeId" order=1
`);
const edge = (id, from, to, cost = 1) => ({ concept: 'edge', edgeId: id, fromNode: from, toNode: to, cost });
const goal = { concept: 'path', start: 'a', target: 'z' };
const mapper = ({ id, fact, source }) => ({ id, concept: 'edge', roles: { from: fact.fromNode, to: fact.toNode, cost: fact.cost }, source });
const selector = (id, roles) => ({ id, pattern: { concept: 'edge', ...roles } });
const budget = { maxMillis: 5000 };
const retriever = (store, options = {}) => createStoreRelevanceRetriever({ store, model: neural, toCandidate: mapper, mapperId: 'edge-mapper-v1', catalog, ...options });
async function withStore(run, facts = []) {
    const store = await openSqliteFactStore({ path: ':memory:', catalog, clock: () => 1000 });
    try { if (facts.length) await store.importFacts(facts, { observedAt: 100, source: 'fixture' }); return await run(store); }
    finally { await store.close(); }
}

test('indexed selector retrieval ranks its actual bounded union with the trained model', async () => withStore(async store => {
    const requested = [selector('from-a', { fromNode: 'a' }), selector('to-z', { toNode: 'z' })];
    const calls = [], wrapped = { query: async (pattern, options) => { calls.push({ pattern, options }); return store.query(pattern, options); }, info() { throw Error('Do not count the full store'); } };
    const result = await retriever(wrapped).retrieve({ goal, selectors: requested, budgets: budget, rankLimit: 10 });
    assert.equal(result.status, 'ok'); assert.equal(result.complete, false); assert.equal(result.coverage.globalComplete, false);
    assert.equal(result.coverage.selectorsComplete, true); assert.equal(result.coverage.retainedCandidates, 3);
    assert.ok(result.accounting.examined <= 4); assert.equal(calls.length, 2);
    assert.ok(calls.every(call => call.options.maxExamined <= 512 && call.options.limit <= 128));
    assert.ok(calls[1].options.snapshot); assert.equal(result.coverage.snapshotValidated, true);
    const rows = decodeStorePacket(result.continuationText).payload.entries;
    const expected = rankCandidates({ goal, candidates: rows.map(row => row.candidate), model: neural, limit: 10 });
    assert.deepEqual(result.candidates.map(row => [row.candidate.id, row.score]), expected.candidates.map(row => [row.candidate.id, row.score]));
    assert.equal(result.coverage.returnedAllCandidates, true);
    assert.ok(result.records.every(row => ['az', 'ab', 'bz'].includes(row.fact.edgeId)));
    assert.ok((await store.explain(requested[0].pattern)).some(line => line.includes('idx_roles_lookup')));
}, [...Array.from({ length: 1000 }, (_, index) => edge('noise-' + index, 'n-' + index, 'm-' + index)), edge('az', 'a', 'z'), edge('ab', 'a', 'b'), edge('bz', 'b', 'z')]));

test('overlapping selectors deduplicate state identity while preserving both selector origins', async () => withStore(async store => {
    const result = await retriever(store).retrieve({ goal, selectors: [selector('outgoing', { fromNode: 'a' }), selector('incoming', { toNode: 'z' })], budgets: budget });
    assert.equal(result.coverage.retainedRecords, 1); assert.equal(result.accounting.duplicates, 1);
    assert.deepEqual(result.candidates[0].selectors, ['outgoing', 'incoming']);
    assert.equal(result.candidates[0].identity, '["edge","az"]');
}, [edge('az', 'a', 'z')]));

test('empty bounded pages consume examined budget and resume without skipping matches', async () => withStore(async store => {
    const requested = [selector('wanted', { fromNode: 'wanted' })];
    const engine = retriever(store);
    let result = await engine.retrieve({ goal, selectors: requested, budgets: { ...budget, maxExamined: 14, pageExamined: 7, pageSize: 10 } });
    assert.equal(result.status, 'partial'); assert.equal(result.stopReason, 'examined_budget');
    assert.equal(result.accounting.examined, 14); assert.equal(result.coverage.retainedRecords, 0); assert.equal(result.coverage.selectorsComplete, false);
    let rounds = 1;
    while (!result.coverage.selectorsComplete) {
        result = await engine.retrieve({ goal, selectors: requested, continuationText: result.continuationText, budgets: { ...budget, maxExamined: 14, pageExamined: 7, pageSize: 10 }, rankLimit: 100 });
        assert.ok(result.accounting.examined <= 14); assert.ok(result.accounting.returned <= 14);
        assert.ok(++rounds < 20);
    }
    assert.equal(result.coverage.retainedRecords, 40);
    assert.deepEqual(new Set(result.records.map(row => row.fact.edgeId)), new Set(Array.from({ length: 40 }, (_, index) => 'e-' + (60 + index))));
    assert.equal(result.complete, false);
}, Array.from({ length: 100 }, (_, index) => edge('e-' + index, index < 60 ? 'bulk' : 'wanted', 'n-' + index))));

test('selector rotation lets a narrow query run before a broad selector exhausts its source', async () => withStore(async store => {
    const result = await retriever(store).retrieve({ goal, selectors: [selector('all-edges', {}), selector('exact', { edgeId: 'needle' })],
        budgets: { ...budget, maxPages: 2, pageSize: 1, pageExamined: 2 } });
    assert.equal(result.stopReason, 'page_budget'); assert.equal(result.accounting.pages, 2);
    assert.equal(result.coverage.selectors[1].complete, true);
    assert.ok(result.records.some(row => row.fact.edgeId === 'needle'));
}, [...Array.from({ length: 20 }, (_, index) => edge('e-' + index, 'n-' + index, 'm-' + index)), edge('needle', 'a', 'z')]));

test('candidate, record and returned-record budgets report distinct incomplete boundaries', async () => withStore(async store => {
    const selectors = [selector('all', {})], engine = retriever(store);
    const capped = await engine.retrieve({ goal, selectors, budgets: { ...budget, maxCandidates: 2 }, rankLimit: 1 });
    assert.equal(capped.stopReason, 'candidate_budget'); assert.equal(capped.coverage.retainedCandidates, 2);
    assert.equal(capped.candidates.length, 1); assert.equal(capped.coverage.returnedAllCandidates, false);
    const wider = await engine.retrieve({ goal, selectors, continuationText: capped.continuationText, budgets: { ...budget, maxCandidates: 10 }, rankLimit: 10 });
    assert.equal(wider.coverage.retainedCandidates, 5); assert.equal(wider.coverage.selectorsComplete, true);
    const returned = await engine.retrieve({ goal, selectors, budgets: { ...budget, maxReturned: 1 } });
    assert.equal(returned.stopReason, 'returned_budget'); assert.equal(returned.accounting.returned, 1);
    const excluded = await retriever(store, { mapperId: 'exclude-v1', toCandidate: () => null }).retrieve({ goal, selectors, budgets: { ...budget, maxRecords: 2, maxCandidates: 2 } });
    assert.equal(excluded.stopReason, 'record_budget'); assert.equal(excluded.coverage.excludedRecords, 2); assert.equal(excluded.coverage.retainedCandidates, 0);
}, Array.from({ length: 5 }, (_, index) => edge('e-' + index, 'a', 'n-' + index))));

test('a continuation binds goal, selector, mapper, catalog and model while allowing budget widening', async () => withStore(async store => {
    const selectors = [selector('all', {})], engine = retriever(store);
    const first = await engine.retrieve({ goal, selectors, budgets: { ...budget, maxPages: 1, pageSize: 1 } });
    assert.equal(parseSop(first.continuationText).wires[0].type, 'store.packet');
    for (const changed of [
        { engine, input: { goal: { ...goal, target: 'other' }, selectors } },
        { engine, input: { goal, selectors: [selector('all', { toNode: 'z' })] } },
        { engine: retriever(store, { mapperId: 'edge-mapper-v2' }), input: { goal, selectors } },
        { engine: retriever(store, { model: linear }), input: { goal, selectors } },
        { engine: retriever(store, { catalog: undefined }), input: { goal, selectors } },
    ]) await assert.rejects(changed.engine.retrieve({ ...changed.input, budgets: budget, continuationText: first.continuationText }), error => error.code === 'relevance_continuation_mismatch');
    const state = decodeStorePacket(first.continuationText).payload;
    state.entries[0].candidate.roles.to = 'forged';
    await assert.rejects(engine.retrieve({ goal, selectors, budgets: budget, continuationText: encodeStorePacket('relevance-continuation', state, 'ok') }), error => error.code === 'relevance_continuation_invalid');
}, [edge('ab', 'a', 'b'), edge('bz', 'b', 'z')]));

test('a changed store snapshot rejects resumed acquisition rather than mixing old and new evidence', async () => withStore(async store => {
    const selectors = [selector('all', {})], engine = retriever(store);
    const first = await engine.retrieve({ goal, selectors, budgets: { ...budget, maxPages: 1, pageSize: 1 } });
    await store.importFacts([edge('new', 'b', 'z')], { observedAt: 101 });
    await assert.rejects(engine.retrieve({ goal, selectors, budgets: budget, continuationText: first.continuationText }), error => error.code === 'stale_cursor');
}, [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')]));

test('reranking an exhausted retained pool says that it has not revalidated the current store snapshot', async () => withStore(async store => {
    const selectors = [selector('all', {})], engine = retriever(store);
    const first = await engine.retrieve({ goal, selectors, budgets: budget, rankLimit: 1 });
    await store.importFacts([edge('new', 'b', 'z')], { observedAt: 101 });
    const old = await engine.retrieve({ goal, selectors, budgets: budget, continuationText: first.continuationText, rankLimit: 10 });
    assert.equal(old.snapshot, first.snapshot); assert.equal(old.coverage.snapshotValidated, false); assert.equal(old.accounting.pages, 0);
    assert.equal(old.coverage.retainedCandidates, 2); assert.equal(old.complete, false);
}, [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')]));

test('pool byte overflow commits neither a partial page nor its cursor, so a wider retry is complete', async () => withStore(async store => {
    const selectors = [selector('all', {})], engine = retriever(store);
    const first = await engine.retrieve({ goal, selectors, budgets: { ...budget, maxPoolBytes: 100 } });
    assert.equal(first.stopReason, 'pool_byte_budget'); assert.equal(first.coverage.retainedRecords, 0);
    assert.equal(first.coverage.selectors[0].cursor, null); assert.equal(first.coverage.selectors[0].pages, 0);
    const next = await engine.retrieve({ goal, selectors, budgets: budget, continuationText: first.continuationText });
    assert.equal(next.coverage.retainedRecords, 3); assert.equal(next.coverage.selectorsComplete, true);
}, [edge('ab', 'a', 'b'), edge('bc', 'b', 'c'), edge('cz', 'c', 'z')]));

test('the retriever rejects mixed snapshots, stuck cursors, out-of-selector records and mapper ID collisions', async () => withStore(async store => {
    const selectors = [selector('all', {})];
    let n = 0;
    const mixed = retriever({ query: async (pattern, options) => { const page = await store.query(pattern, options); if (++n > 1) page.snapshot = 'different:1'; return page; } });
    await assert.rejects(mixed.retrieve({ goal, selectors, budgets: { ...budget, pageSize: 1 } }), error => error.code === 'relevance_snapshot_mismatch');
    n = 0;
    const stuck = retriever({ query: async (pattern, options) => { const page = await store.query(pattern, options); if (++n > 1) { page.cursor = options.cursor; page.nextCursor = options.cursor; } return page; } });
    await assert.rejects(stuck.retrieve({ goal, selectors, budgets: { ...budget, pageSize: 1 } }), error => error.code === 'relevance_cursor_invalid');
    const wrong = retriever({ query: async (pattern, options) => { const page = await store.query(pattern, options); page.records[0].fact.edgeId = 'not-requested'; return page; } });
    await assert.rejects(wrong.retrieve({ goal, selectors: [selector('exact', { edgeId: 'ab' })], budgets: budget }), error => error.code === 'relevance_store_protocol');
    await assert.rejects(retriever(store, { toCandidate: row => ({ ...mapper(row), id: 'same' }) }).retrieve({ goal, selectors, budgets: budget }), error => error.code === 'relevance_candidate_collision');
}, [edge('ab', 'a', 'b'), edge('bc', 'b', 'c'), edge('cz', 'c', 'z')]));

test('conflicting fact values under one state key are rejected before ranking', async () => withStore(async store => {
    const wrapped = { query: async (pattern, options) => { const page = await store.query(pattern, options); page.records[1].fact.edgeId = page.records[0].fact.edgeId; return page; } };
    await assert.rejects(retriever(wrapped).retrieve({ goal, selectors: [selector('all', {})], budgets: budget }), error => error.code === 'relevance_identity_conflict');
}, [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')]));

test('cooperative external I/O timeout returns partial coverage and aborts the outstanding query', async () => {
    let aborted = false;
    const store = { query(pattern, { signal }) { return new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve({ records: [], complete: true, snapshot: 's:1', nextCursor: null, examined: 0 }), 1000);
        signal.addEventListener('abort', () => { aborted = true; clearTimeout(timer); reject(signal.reason); }, { once: true });
    }); } };
    // The I/O timer can fire before the accounting clock advances to the deadline.
    const result = await retriever(store, {clock: () => 0}).retrieve({ goal, selectors: [selector('all', {})], budgets: { ...budget, maxMillis: 40 } });
    assert.equal(result.status, 'partial'); assert.equal(result.stopReason, 'time_budget'); assert.equal(aborted, true);
    assert.equal(result.coverage.selectorsComplete, false); assert.equal(result.coverage.snapshotValidated, false);
    assert.equal(result.accounting.reportedPages, 0); assert.ok(result.accounting.unreportedExaminedUpperBound > 0);
    assert.equal(result.records.length, 0); assert.equal(result.coverage.rankingComplete, false);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(retriever(store).retrieve({ goal, selectors: [selector('all', {})], signal: controller.signal }), error => error.code === 'execution_cancelled');
});

test('SOP remote transport and the retriever text boundary preserve query/result data', async () => withStore(async local => {
    const bodies = [];
    const remote = createRemoteFactStore({ url: 'https://fixture.invalid/facts', fetch: async (url, options) => {
        bodies.push(options.body); assert.ok(url.endsWith('/query'));
        const request = decodeStorePacket(options.body, { operation: 'query', status: 'request' });
        const result = await local.query(request.payload.pattern, request.payload.options);
        return new Response(encodeStorePacket('query', result, 'ok'), { status: 200 });
    } });
    const input = { goal, selectors: [selector('from-a', { fromNode: 'a' })], budgets: budget, rankLimit: 4 }, before = structuredClone(input);
    const output = await retriever(remote).retrieveText(encodeStorePacket('relevance-query', input));
    const result = decodeStorePacket(output, { operation: 'relevance-query', status: 'ok' }).payload;
    assert.equal(result.records[0].fact.edgeId, 'az'); assert.equal(result.complete, false);
    assert.ok(bodies.every(body => body.startsWith('@packet store.packet'))); assert.deepEqual(input, before);
}, [edge('az', 'a', 'z')]));

test('a checkpoint export limit reports loss of resumability and a backwards clock is rejected', async () => withStore(async store => {
    const selectors = [selector('all', {})];
    const result = await retriever(store).retrieve({ goal, selectors, budgets: { ...budget, maxCheckpointBytes: 64 } });
    assert.equal(result.stopReason, 'checkpoint_byte_budget'); assert.equal(result.resumable, false); assert.equal(result.continuationText, null);
    assert.ok(result.widening.some(item => item.kind === 'restart-with-larger-checkpoint-budget'));
    assert.equal(result.records.length, 1); assert.equal(result.complete, false);
    let ticks = 10;
    await assert.rejects(retriever(store, { clock: () => ticks-- }).retrieve({ goal, selectors, budgets: budget }), error => error.code === 'relevance_invalid_clock');
}, [edge('az', 'a', 'z')]));

test('invalid, oversized or unsupported requests fail explicitly before unbounded work', async () => withStore(async store => {
    const engine = retriever(store), selectors = [selector('all', {})];
    for (const budgets of [{ maxPages: 0 }, { maxCandidates: 20000 }, { maxMillis: Infinity }, { unknown: 4 }, { maxRecords: 2 }])
        await assert.rejects(engine.retrieve({ goal, selectors, budgets }), error => error.code === 'relevance_invalid_budget');
    await assert.rejects(engine.retrieve({ goal, selectors: [{ id: 'none', pattern: {} }] }), /concept/);
    await assert.rejects(engine.retrieve({ goal, selectors: [selector('var', { fromNode: { $var: 'x' } })] }), /ground/);
    await assert.rejects(engine.retrieve({ goal, selectors: [...selectors, selector('copy', {})] }), /Duplicate selector/);
    await assert.rejects(engine.retrieve({ goal, selectors, budgets: { ...budget, maxRecordBytes: 32 } }), error => error.code === 'relevance_record_too_large');
    await assert.rejects(retriever(store, { toCandidate: async row => mapper(row) }).retrieve({ goal, selectors, budgets: budget }), error => error.code === 'relevance_mapping_error');
}, [edge('az', 'a', 'z')]));
