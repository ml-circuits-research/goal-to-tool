import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPassageSearch } from './index.mjs';

const file = name => readFile(new URL('assets/' + name, import.meta.url));

test('the full corpus loads lazily and returns stable attributed leads', async () => {
    const visited = [];
    const engine = createPassageSearch({ loadShard: async name => {
        visited.push(name);
        return new Response(await file(name));
    } });
    assert.deepEqual(visited, []);
    assert.deepEqual((await engine.search('the and')).passages, []);
    assert.deepEqual(visited, []);
    const query = 'Jupiter moon volcanic activity innermost Galilean moon Io';
    const result = await engine.search(query, { limit: 3 });
    assert.equal(result.complete, true);
    assert.equal(visited[0], 'manifest.json.gz');
    assert.equal(visited.length, result.shards + 1);
    const top = result.passages[0];
    assert.equal(top.title, 'Io (moon)');
    assert.equal(top.id, 'simplewiki:' + top.articleId + ':lead');
    assert.match(top.url, /^https:\/\/simple\.wikipedia\.org\/wiki\//);
    assert.match(top.contributorsUrl, /^https:\/\/simple\.wikipedia\.org\/w\/index\.php\?/);
    assert.equal(top.license, 'CC BY-SA 3.0');
    assert.equal(top.snapshot, '20231101.simple');
    assert.equal(top.sourceRevision.length, 40);
    const before = visited.length;
    assert.deepEqual(await engine.search(query, { limit: 3 }), result);
    assert.equal(visited.length, before);
});

test('explicit budgets and cancellation interrupt search', async () => {
    const engine = createPassageSearch({ loadShard: file });
    const result = await engine.search('Saturn', { maxBytes: 1, maxShards: 1, maxPostings: 1 });
    assert.equal(result.complete, false);
    assert.deepEqual(result.passages, []);
    assert.equal(result.examined, 0);
    assert.equal(result.bytes, 0);
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(engine.search('Saturn', { signal: controller.signal }), { name: 'AbortError' });
    await assert.rejects(engine.search('Saturn', { limit: 0 }), /retrieval budget/);
});

test('a host can supply corpus-specific record identities while preserving the retrieved text', async () => {
    const engine = createPassageSearch({loadShard: file, describeRecord({record, manifest}) {
        return {id: 'edition/' + record[0], sourceEdition: manifest.snapshot, text: 'invalid override'};
    }});
    const [top] = (await engine.search('Jupiter moon volcanic activity innermost Galilean moon Io')).passages;
    assert.match(top.id, /^edition\//);
    assert.equal(top.sourceEdition, top.snapshot);
    assert.notEqual(top.text, 'invalid override');
});
