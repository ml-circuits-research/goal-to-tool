import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { zipSync } from 'fflate';
import { openBrowserSqliteFactStore, loadKnowledgeZip, previewKnowledgeZip, importKnowledgeZip } from '../knowledge/browser.mjs';
import { openSqliteFactStore, loadKnowledgePackage } from '../knowledge/node.mjs';

test('knowledge ZIP uses the same digest, checked import and persisted pagination across SQLite backends', async () => {
    const root = new URL('../examples/knowledge-authoring/', import.meta.url);
    const names = ['manifest.sop', 'catalog.sop', 'equipment.csv', 'procedures.csv', 'budgets.sop'];
    const files = Object.fromEntries(await Promise.all(names.map(async name => [name, await readFile(new URL(name, root))])));
    const prepared = await loadKnowledgeZip(zipSync(files));
    const local = await loadKnowledgePackage(new URL('manifest.sop', root).pathname);
    assert.equal(prepared.digest, local.digest);
    await assert.rejects(loadKnowledgeZip(zipSync({ ...files, '../escape.sop': files['manifest.sop'] })), /confined relative paths/);
    await assert.rejects(loadKnowledgeZip(zipSync(files), { limits: { maxBytes: files['manifest.sop'].length } }), /ZIP.*budget exceeded/);

    const catalog = prepared.catalog;
    const clock = () => 1796889600000;
    const wasmBinary = await readFile(new URL('../node_modules/sql.js/dist/sql-wasm-browser.wasm', import.meta.url));
    const browser = await openBrowserSqliteFactStore({ catalog, clock, wasmBinary });
    const node = await openSqliteFactStore({ catalog, clock, path: ':memory:' });
    try {
        for (const store of [browser, node]) {
            const preview = await previewKnowledgeZip(prepared, { store });
            assert.equal(preview.counts.insert, 8);
            assert.equal((await store.info()).count, 0);
            const imported = await importKnowledgeZip(prepared, { store, expectedDigest: preview.digest, expectedSnapshot: preview.snapshot });
            assert.equal(imported.imported, 8);
            assert.equal((await importKnowledgeZip(prepared, { store })).imported, 0);
            await assert.rejects(importKnowledgeZip(prepared, { store, expectedSnapshot: preview.snapshot }), { code: 'stale_snapshot' });
        }
        const pattern = { concept: 'equipment', condition: 'service-needed', modelId: 'P-100' };
        const page = await browser.query(pattern, { limit: 1 });
        assert.equal(page.complete, false);
        assert.deepEqual(page.records, (await node.query(pattern, { limit: 1 })).records);
        const reopened = await openBrowserSqliteFactStore({ catalog, clock, wasmBinary, database: browser.exportDatabase() });
        try {
            const next = await reopened.query(pattern, { cursor: page.cursor, snapshot: page.snapshot });
            assert.equal(next.complete, true);
            assert.equal(next.records[0].fact.equipmentId, 'pump-18');
        } finally {
            await reopened.close();
        }
    } finally {
        await browser.close();
        await node.close();
    }
});
