import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { semanticGoalSchema } from '../lib/semantic-goal.mjs';

const upstream = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : new URL('../../soplang-nlu/', import.meta.url);
const { checkCircuit, checkSchema, loadSchema } = await import(new URL('lib/schema.mjs', upstream));
const schemaText = await readFile(new URL('../schemas/semantic-goal.sop', import.meta.url), 'utf8');
assert.deepEqual(checkSchema(schemaText), []);
const schema = loadSchema(schemaText);
const base = schema.types['semantic-goal.wire'];
assert.deepEqual(semanticGoalSchema.order, base.order);
assert.deepEqual(semanticGoalSchema.types, Object.keys(schema.types).filter(type => schema.types[type].exported));
for (const key of base.order) {
    const { kinds, options, targets, many } = base.slots[key];
    assert.deepEqual(semanticGoalSchema.slots[key], { kinds, options, targets, many }, key);
}

let checked = 0;
for (const directory of ['catalog', 'data', 'examples', 'models', 'runs']) {
    const folder = new URL('../' + directory + '/', import.meta.url);
    for (const file of await readdir(folder, { recursive: true })) {
        if (!file.endsWith('.sop')) continue;
        const source = await readFile(new URL(file, folder), 'utf8');
        const lines = source.split('\n').filter(line => line.trim() && !line.trimStart().startsWith('#'));
        if (!lines.length || !lines.every(line => /^@\S+\s+semantic-goal\./u.test(line))) continue;
        assert.deepEqual(checkCircuit(source, schema), [], directory + '/' + file);
        checked++;
    }
}
console.log('Validated the semantic-goal schema and ' + checked + ' circuits with the soplang-nlu schema checker.');
