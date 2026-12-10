import {execFileSync} from 'node:child_process';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {zipSync, strToU8} from 'fflate';
import {parseSop, serializeCircuit} from '../../lib/sop.mjs';
import {loadWorldFactsZip} from './index.mjs';

const commit = '3b2deebd85aa6ca070b7dc2ce94ff775fc891658';
const domains = {
    'k.animals': ['classes', 'mammals', 'birds', 'fish', 'reptiles-and-amphibians', 'invertebrates', 'words'],
    'k.shapes': ['shapes', 'words', 'derived'],
    'k.colours': ['colours', 'words'],
};
const dependencies = ['k.kinds', 'k.named'];
const original = 'https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/' + commit + '/';
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const ref = $ref => ({$ref});
const parsed = text => parseSop(text).wires;

export async function buildWorldFactsZip(output, checkout = new URL('../../../sop-knowledge-worlds/', import.meta.url)) {
    const cwd = checkout instanceof URL ? fileURLToPath(checkout) : resolve(checkout);
    if (execFileSync('git', ['rev-parse', 'HEAD'], {cwd, encoding: 'utf8'}).trim() !== commit)
        throw new Error('The source checkout must be at the pinned world revision ' + commit);
    const readPinned = path => execFileSync('git', ['show', commit + ':' + path], {cwd, encoding: 'utf8', maxBuffer: 2_000_000});
    const {readHeader, schemaWorld} = await import(pathToFileURL(resolve(cwd, 'tools/lib/worlds.mjs')));
    const {parse: parseRegistry} = await import(pathToFileURL(resolve(cwd, 'tools/sopworld/sopworld.mjs')));
    const registry = [...Object.keys(domains), ...dependencies].map(id => ({
        id, schemaText: readPinned('docs/worlds/' + id + '/schema.sop'),
    }));
    for (const domain of Object.keys(domains)) {
        const {result} = schemaWorld(registry, domain);
        if (!result.ok) throw new Error('Upstream schema rejected ' + domain + ' ' + JSON.stringify(result.violations));
    }
    const projection = await readFile(new URL('projection.sop', import.meta.url), 'utf8');
    const policies = parsed(projection).filter(wire => wire.type === 'world.slot');
    const registryWires = registry.flatMap(item => parseRegistry(item.schemaText));
    const owners = new Map(registryWires.filter(wire => wire.type === 'core.type').map(wire => [wire.attrs.of[0], wire.attrs.extends ?? []]));
    function declaredSlot(domain, key) {
        const slot = registryWires.find(wire => wire.type === 'core.slot' && wire.attrs.of[0] === domain && wire.attrs.key[0] === key);
        return slot ?? (owners.get(domain) ?? []).map(parent => declaredSlot(parent, key)).find(Boolean);
    }
    const registryText = serializeCircuit(policies.map(policy => {
        const slot = declaredSlot(policy.domain, policy.key);
        if (!slot) throw new Error('No declared world slot ' + policy.domain + '.' + policy.key);
        const a = slot.attrs;
        const term = value => value.startsWith('"') ? JSON.parse(value) : value;
        return {
            id: policy.id, type: 'world.schema-slot', domain: policy.domain, key: policy.key,
            datatype: a.kind ?? ['atom'], many: a.many?.[0] === 'true', declared_by: slot.id,
            ...(a.enum && {allowed: a.enum.map(term)}), ...(a.min && {minimum: Number(a.min[0])}),
        };
    }));
    const facts = [], aliases = [];
    const shapeTold = new Map();
    function supportedShapeAncestors(name, seen = new Set()) {
        if (seen.has(name)) return [];
        seen.add(name);
        return (shapeTold.get(name) ?? []).flatMap(parent => [parent, ...supportedShapeAncestors(parent, seen)]);
    }
    for (const [world, shards] of Object.entries(domains)) {
        for (const shard of shards) {
            const path = 'docs/worlds/' + world + '/shards/' + shard + '.sop';
            const source = readPinned(path);
            if (readHeader(source).license?.join() !== 'CC0-1.0') throw new Error('Unexpected world license ' + path);
            const {wires, sourceLocations} = parseSop(source);
            for (const wire of wires) {
                const origin = wire['core.source'];
                const wireId = wire.id.$ref;
                const url = original + path + '#L' + sourceLocations[wireId];
                if (wire.type === 'core.word' && origin === 'hand-core 1') {
                    if (typeof wire.means === 'string') aliases.push({
                        id: ref('word_' + aliases.length), type: 'world.lexeme', label: wire.text,
                        meaning: wire.means, ...(typeof wire.of === 'string' && {via: wire.of}), url,
                    });
                    continue;
                }
                const selected = policies.filter(policy => policy.domain === wire.type);
                if (!selected.length) continue;
                const derived = wire.derived === true;
                if (origin !== 'hand-core 1' && !(derived && /^rule k\.kinds\.up\.(?:direct|step)$/u.test(origin)))
                    throw new Error('Unexpected source ' + wireId);
                if (world === 'k.shapes' && !derived && wire.is_a) shapeTold.set(wire.name, list(wire.is_a));
                for (const policy of selected) {
                    let values = list(wire[policy.key]);
                    if (derived) {
                        // The upstream derivation can include an imported premise. Keep only conclusions
                        // independently reachable from the selected CC0 assertions in shapes.sop.
                        const reachable = supportedShapeAncestors(wire.name);
                        values = values.filter(value => policy.key === 'kind_of' && reachable.includes(value));
                    }
                    if (!values.length) continue;
                    facts.push({
                        id: ref('fact_' + facts.length), type: 'world.fact',
                        domain: wire.type, entity: wire.name, slot: policy.key, value: values,
                        upstream_id: wireId, source: origin, url, derived,
                        ...(wire.named && {named: wire.named}),
                        ...(derived && {rule_url: original + 'docs/worlds/k.kinds/schema.sop'}),
                    });
                }
                if (!derived) facts.push({id: ref('entity_' + facts.length), type: 'world.entity', domain: wire.type, entity: wire.name});
            }
        }
    }
    const attribution = await readFile(new URL('ATTRIBUTION.txt', import.meta.url), 'utf8');
    const bytes = zipSync(Object.fromEntries(Object.entries({
        'registry.sop': registryText,
        'projection.sop': projection,
        'facts.sop': serializeCircuit(facts),
        'aliases.sop': serializeCircuit(aliases),
        'ATTRIBUTION.txt': attribution,
    }).map(([name, source]) => [name, strToU8(source)])), {level: 9, mtime: new Date('2020-01-01T00:00:00Z')});
    const checked = await loadWorldFactsZip(bytes);
    await mkdir(dirname(output), {recursive: true});
    await writeFile(output, bytes);
    return {...checked.counts, bytes: bytes.length};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const output = process.argv[2] ?? fileURLToPath(new URL('assets/world-facts.zip', import.meta.url));
    console.log(await buildWorldFactsZip(output, process.argv[3]));
}
