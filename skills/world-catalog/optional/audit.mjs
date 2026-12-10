// Catalog compatibility counts only. No skipped source records are redistributed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const revision = '3b2deebd85aa6ca070b7dc2ce94ff775fc891658';
const checkout = resolve(process.argv[2] ?? fileURLToPath(new URL('../../../../sop-knowledge-worlds/', import.meta.url)));
const git = args => execFileSync('git', args, {cwd: checkout, encoding: 'utf8', maxBuffer: 16_000_000});
assert.equal(git(['rev-parse', 'HEAD']).trim(), revision);
const {parse} = await import(pathToFileURL(resolve(checkout, 'tools/sopworld/sopworld.mjs')));
const read = path => git(['show', revision + ':' + path]);
const worlds = JSON.parse(read('docs/worlds/index.json')).worlds.filter(world => world.id.startsWith('k.'));
const terms = (wire, field) => wire.attrs[field] ?? [];
const first = (wire, field) => terms(wire, field)[0];
const members = new Map();
const declarations = worlds.flatMap(world => parse(read('docs/worlds/' + world.schema)));
for (const wire of declarations) {
    if (wire.type !== 'core.type') continue;
    members.set(first(wire, 'of'), {parents: terms(wire, 'extends'), slots: new Map()});
}
for (const wire of declarations) {
    if (wire.type !== 'core.slot') continue;
    const slots = members.get(first(wire, 'of'))?.slots;
    if (slots) slots.set(first(wire, 'key'), wire);
}
const schema = new Map();
function slotsOf(type) {
    if (schema.has(type)) return schema.get(type);
    const entry = members.get(type);
    if (!entry) return new Map();
    const slots = new Map([...entry.parents.flatMap(parent => [...slotsOf(parent)]), ...entry.slots]);
    schema.set(type, slots);
    return slots;
}

const numeric = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;
function fits(raw, field) {
    if (!field || !raw || raw.startsWith('$') || raw.startsWith('?') || raw.length > 4098) return false;
    const enums = terms(field, 'enum').map(value => value.startsWith('"') ? JSON.parse(value) : value);
    if (enums.length) return enums.includes(raw.startsWith('"') ? JSON.parse(raw) : raw);
    const kinds = terms(field, 'kind');
    if (raw.startsWith('"')) return kinds.includes('string');
    const number = Number(raw);
    const numericKind = kinds.includes('number') && Number.isFinite(number) ||
        kinds.includes('integer') && Number.isSafeInteger(number);
    const minimum = Number(first(field, 'min') ?? -Infinity);
    const maximum = Number(first(field, 'max') ?? Infinity);
    return kinds.includes('atom') || kinds.includes('boolean') && ['true', 'false'].includes(raw) ||
        numeric.test(raw) && numericKind && number >= minimum && number <= maximum;
}

function candidateFor(world, wire) {
    if (!Object.hasOwn(world.indexedFields, wire.type)) return false;
    const slots = slotsOf(wire.type);
    const declared = [...slots].filter(([, slot]) => first(slot, 'id') === 'true').map(([field]) => field);
    const keys = declared.length ? declared : world.indexedFields[wire.type];
    if (!keys.length || keys.some(key => terms(wire, key).length !== 1 || !fits(first(wire, key), slots.get(key))))
        return false;
    if (!keys.some(key => {
        const raw = first(wire, key);
        return raw && raw.length <= 256 && !numeric.test(raw) && !['true', 'false'].includes(raw);
    })) return false;
    return Object.entries(wire.attrs).some(([key, values]) =>
        !keys.includes(key) && !['named', 'derived', 'core.source'].includes(key) &&
        values.length && values.every(raw => fits(raw, slots.get(key))) &&
        (values.length === 1 || first(slots.get(key), 'many') === 'true'));
}

function roleOf(wire) {
    const {type} = wire;
    if (first(wire, 'derived') === 'true' || terms(wire, 'core.source').some(value => /^"?rule /u.test(value)))
        return 'derived';
    if (type === 'core.word' || type.startsWith('k.words.') || /^k\.actions\.(?:verb|marking)$/u.test(type))
        return 'lexical';
    if (/^k\.(?:faces|layouts)\./u.test(type) || /^k\.objects\.(?:object|point|part)$/u.test(type) ||
        type === 'k.attributes.drawn') return 'drawing';
    if (/^k\.(?:kinds|parts|diagrams)\./u.test(type) ||
        /^k\.objects\.(?:keyword|stand_in)$/u.test(type) || type === 'k.time.before') return 'graph';
    return 'direct';
}

const licenseReport = Object.create(null);
const totals = {wires: 0, scalarShape: 0, sourceReadyDirect: 0, multipleOrigins: 0, roles: {}};
for (const world of worlds) {
    for (const shard of world.shards) {
        if (shard.license.split(' AND ').every(value => ['CC0-1.0', 'public-domain'].includes(value))) continue;
        const contents = parse(read('docs/worlds/' + shard.path));
        assert.equal(contents.length, shard.wires, shard.path);
        const group = licenseReport[shard.license] ??= {
            wires: 0, scalarShape: 0, sourceReadyDirect: 0, multipleOrigins: 0, roles: {}, types: {},
        };
        for (const wire of contents) {
            const role = roleOf(wire);
            const structural = candidateFor(world, wire);
            const origins = terms(wire, 'core.source');
            const direct = role === 'direct' && structural && origins.length > 0;
            for (const counts of [group, totals]) {
                counts.wires++;
                counts.scalarShape += Number(structural);
                counts.sourceReadyDirect += Number(direct);
                counts.multipleOrigins += Number(origins.length > 1);
                counts.roles[role] = (counts.roles[role] ?? 0) + 1;
            }
            const type = group.types[wire.type] ??= {count: 0, scalarShape: 0, sourceReadyDirect: 0, roles: {}};
            type.count++;
            type.roles[role] = (type.roles[role] ?? 0) + 1;
            type.scalarShape += Number(structural);
            type.sourceReadyDirect += Number(direct);
        }
    }
}
console.log(JSON.stringify({revision, scope: 'omitted licensed k.* shards', totals, licenseReport}, null, 2));
