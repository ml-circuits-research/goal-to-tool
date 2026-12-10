import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {parseSop} from '../../lib/sop.mjs';
import {isVar} from '../../lib/terms.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {readZipFiles} from '../../knowledge/zip-files.mjs';

const upstream = new URL('../../../sop-knowledge-worlds/tools/sopworld/sopworld.mjs', import.meta.url);
const installed = existsSync(upstream);
const read = name => readFile(new URL(name, import.meta.url), 'utf8');

test('the pinned upstream schema checker accepts the complete world fact pack and frozen cases',
    {skip: installed ? false : 'Requires the adjacent sop-knowledge-worlds schema checker.'}, async () => {
    const {World} = await import(upstream);
    const schema = await read('schema.sop');
    const gold = await read('heldout-schema.sop');
    const pack = await readZipFiles(await readFile(new URL('assets/world-facts.zip', import.meta.url)),
        {maxBytes: 2_000_000, maxFiles: 5});
    function check(module, definition, source, expected, name) {
        const world = new World({library: {[module]: definition}});
        const loaded = world.use(module);
        assert.equal(loaded.ok, true, JSON.stringify(loaded.violations));
        const validation = world.tell(source);
        assert.equal(validation.ok, expected, name + ' ' + JSON.stringify(validation.violations?.slice(0, 1)));
    }
    for (const [name, text] of pack) {
        if (name.endsWith('.sop')) check('world', schema, text, true, name);
    }
    check('world', schema, '@bad world.slot domain=animals key=legs label="Leg count" scope=universal', false, 'invalid scope');
    check('world-test', gold, await read('HELDOUT.sop'), true, 'held-out examples');
});

const nlu = new URL('../../../soplang-nlu/lib/semantic-goal.mjs', import.meta.url);
const nluSchema = new URL('../../../soplang-nlu/lib/schema.mjs', import.meta.url);
test('the upstream NLU checker accepts every archived SOP file and the held-out circuit',
    {skip: existsSync(nluSchema) ? false : 'Requires the adjacent soplang-nlu checker.'}, async () => {
    const {checkCircuit, checkSchema, loadSchema} = await import(nluSchema);
    const schema = await read('schema.sop');
    const gold = await read('heldout-schema.sop');
    assert.deepEqual(checkSchema(schema), []);
    assert.deepEqual(checkSchema(gold), []);
    const pack = await readZipFiles(await readFile(new URL('assets/world-facts.zip', import.meta.url)),
        {maxBytes: 2_000_000, maxFiles: 5});
    const schemaDefinition = loadSchema(schema);
    assert.deepEqual([...pack.keys()].filter(name => name.endsWith('.sop')).sort(),
        ['aliases.sop', 'facts.sop', 'projection.sop', 'registry.sop']);
    for (const [name, text] of pack) {
        if (name.endsWith('.sop')) assert.deepEqual(checkCircuit(text, schemaDefinition, {order: true}), [], name);
    }
    assert.deepEqual(checkCircuit(await read('HELDOUT.sop'), loadSchema(gold), {order: true}), []);
});

test('instantiated projection frames conform to the upstream semantic-goal schema',
    {skip: existsSync(nlu) ? false : 'Requires the adjacent soplang-nlu checker.'}, async () => {
    const {checkForm} = await import(nlu);
    const frames = parseSop(await read('projection.sop')).wires.filter(row => row.type === 'world.frame');
    const instantiation = {entity: 'cube', attribute: 'round'};
    const replace = term => isVar(term) ? instantiation[term.$var] : term;
    for (const frame of frames) {
        const wires = parseSop(frame.pattern).wires.map(wire => Object.fromEntries(
            Object.entries(wire).map(([name, term]) => [name, Array.isArray(term) ? term.map(replace) : replace(term)])
        ));
        assert.deepEqual(checkForm(emitSemantic(wires)), [], frame.id.$ref);
    }
});
