import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {defaultTools} from '../../tools/default/index.mjs';

const revision = '3b2deebd85aa6ca070b7dc2ce94ff775fc891658';
const checkout = resolve(process.argv[2] ?? '../sop-knowledge-worlds');
const git = (...args) => execFileSync('git', args, {cwd: checkout, encoding: 'utf8', maxBuffer: 2_000_000});
assert.equal(git('rev-parse', 'HEAD').trim(), revision);
const {parse} = await import(pathToFileURL(resolve(checkout, 'tools/sopworld/sopworld.mjs')));
const read = path => git('show', revision + ':' + path);
const world = JSON.parse(read('docs/worlds/index.json')).worlds.find(row => row.id === 'k.procedures');
const rows = world.shards.flatMap(shard => {
    assert.ok(shard.license.split(' AND ').every(license => ['CC0-1.0', 'public-domain'].includes(license)));
    const parsed = parse(read('docs/worlds/' + shard.path));
    assert.equal(parsed.length, shard.wires);
    return parsed.filter(row => row.type.startsWith('k.procedures.'));
});
const attr = (row, key) => row.attrs[key] ?? [];
const scalar = (row, key) => {
    const raw = attr(row, key)[0];
    return raw?.startsWith('"') ? JSON.parse(raw) : raw;
};
const typed = (wires, type) => wires.filter(row => row.type === 'k.procedures.' + type);
const counts = Object.fromEntries(['method','goal','binding','match','step','arg','condition','howto','howto_step']
    .map(type => [type, typed(rows, type).length]));
const toolNames = new Set(defaultTools.filter(tool => ['read', 'pure'].includes(tool.kind)).map(tool => tool.name));
const methods = typed(rows, 'method').map(method => {
    const name = scalar(method, 'name');
    const group = rows.filter(row => scalar(row, 'method') === name);
    const steps = typed(group, 'step');
    const args = typed(group, 'arg');
    const conditions = typed(group, 'condition');
    const bindings = typed(group, 'binding');
    const unsupported = [];
    if (steps.some(step => !toolNames.has(scalar(step, 'act')))) unsupported.push('no-registered-contract');
    if (steps.some(step => attr(step, 'each').length)) unsupported.push('iteration');
    if (steps.some(step => attr(step, 'repeats').length) || steps.some(step => attr(step, 'repeat').length))
        unsupported.push('repeat');
    if (steps.some(step => attr(step, 'optional').includes('true'))) unsupported.push('optional-step');
    if (bindings.some(binding => ['live','history','from','about','choose','choose_min','together'].some(key => attr(binding, key).length)))
        unsupported.push('source-or-world-state-selection');
    if (typed(group, 'match').length) unsupported.push('matching');
    if (conditions.length) unsupported.push('world-predicate');
    if (args.some(arg => ['attribute','rel','of','else_key'].some(key => attr(arg, key).length)))
        unsupported.push('role-projection');
    return {name, steps: steps.length,
        actions: [...new Set(steps.map(step => scalar(step, 'act')))],
        explicitDependencies: steps.filter(step => attr(step, 'after').length).length,
        resultBindings: bindings.filter(binding => attr(binding, 'step').length).length,
        conditions: conditions.length,
        unsupported};
});
assert.equal(counts.method, 29);
assert.equal(counts.step, 75);
console.log(JSON.stringify({revision, counts, methods}, null, 2));
