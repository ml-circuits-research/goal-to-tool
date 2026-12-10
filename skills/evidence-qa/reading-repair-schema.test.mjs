import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';

const upstream = new URL('../../../sop-knowledge-worlds/tools/sopworld/sopworld.mjs', import.meta.url);
const installed = existsSync(upstream);
const fixtures = ['reading-repair-probes.sop', 'reading-repair-regressions.sop'];
const read = name => readFile(new URL(name, import.meta.url), 'utf8');

test('the upstream schema checker accepts all reading repair fixture records',
    {skip: installed ? false : 'Requires the adjacent sop-knowledge-worlds schema checker.'}, async () => {
    const {World} = await import(upstream);
    const schema = await read('reading-repair-schema.sop');
    for (const name of fixtures) {
        const world = new World({library: {'reading-repair': schema}});
        assert.equal(world.use('reading-repair').ok, true);
        const checked = world.tell(await read(name));
        assert.equal(checked.ok, true, name + ' ' + JSON.stringify(checked.violations?.slice(0, 1)));
        assert.equal(world.tell('@invalid reading-repair.example question="No" expected=execute syntax="x" original="x"').ok, false);
    }
});

const nluSchema = new URL('../../../soplang-nlu/lib/schema.mjs', import.meta.url);
test('the upstream NLU checker accepts the reading repair schema and both fixture circuits',
    {skip: existsSync(nluSchema) ? false : 'Requires the adjacent soplang-nlu checker.'}, async () => {
    const {checkCircuit, checkSchema, loadSchema} = await import(nluSchema);
    const text = await read('reading-repair-schema.sop');
    assert.deepEqual(checkSchema(text), []);
    const schema = loadSchema(text);
    for (const name of fixtures)
        assert.deepEqual(checkCircuit(await read(name), schema, {order: true}), [], name);
});
