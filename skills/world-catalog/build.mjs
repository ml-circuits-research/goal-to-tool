import {execFileSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {bucketPath, normalizeName, worldCatalogFormat} from './format.mjs';

const revision = '3b2deebd85aa6ca070b7dc2ce94ff775fc891658';
const repository = 'https://github.com/ml-circuits-research/sop-knowledge-worlds';
const kinds = new Set(['atom', 'string', 'integer', 'number', 'boolean']);
const provenanceFields = new Set(['core.source', 'derived', 'named']);
const allowedLicenses = new Set(['CC0-1.0', 'public-domain']);
const allowLicense = value => typeof value === 'string' && value.split(' AND ').every(license => allowedLicenses.has(license));
const finiteNumber = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;
const list = value => value ?? [];
const sourceName = row => scalarText(row.attrs['core.source']?.[0]);
const get = (row, key) => scalarText(row.attrs[key]?.[0]);
const byText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const outputDefault = fileURLToPath(new URL('assets/', import.meta.url));
const checkoutDefault = fileURLToPath(new URL('../../../sop-knowledge-worlds/', import.meta.url));

function scalarText(raw) {
    if (typeof raw !== 'string' || raw.startsWith('$') || raw.startsWith('?')) return undefined;
    return raw.startsWith('"') ? JSON.parse(raw) : raw;
}

function valueOf(raw, slot) {
    const value = scalarText(raw);
    if (value === undefined || value.length > 4096) return undefined;
    if (slot.enum.length) {
        if (!slot.enum.includes(value)) return undefined;
        return value;
    }
    if (!raw.startsWith('"')) {
        if (slot.kind.includes('boolean') && (raw === 'true' || raw === 'false')) return raw === 'true';
        if (finiteNumber.test(raw)) {
            const number = Number(raw);
            if ((slot.kind.includes('number') && Number.isFinite(number) ||
                slot.kind.includes('integer') && Number.isSafeInteger(number)) &&
                !(slot.min !== undefined && number < slot.min) &&
                !(slot.max !== undefined && number > slot.max)) return number;
        }
    }
    if (raw.startsWith('"') ? slot.kind.includes('string') : slot.kind.includes('atom')) return value;
    return undefined;
}

function compileTypes(schemaWires) {
    const types = new Map();
    for (const row of schemaWires.filter(row => row.type === 'core.type')) {
        types.set(get(row, 'of'), {parents: list(row.attrs.extends), own: new Map()});
    }
    for (const row of schemaWires.filter(row => row.type === 'core.slot')) {
        const parent = types.get(get(row, 'of'));
        const key = get(row, 'key');
        if (!parent || !key) continue;
        parent.own.set(key, {
            id: get(row, 'id') === 'true',
            many: get(row, 'many') === 'true',
            kind: list(row.attrs.kind).map(scalarText),
            enum: list(row.attrs.enum).map(scalarText),
            min: row.attrs.min ? Number(get(row, 'min')) : undefined,
            max: row.attrs.max ? Number(get(row, 'max')) : undefined,
            target: list(row.attrs.type).map(scalarText),
            by: get(row, 'by'),
            declaration: row.id,
        });
    }
    function collect(name, visiting = new Set()) {
        const current = types.get(name);
        if (!current || visiting.has(name)) throw Error('Invalid schema inheritance for ' + name);
        if (current.all) return current.all;
        const trail = new Set([...visiting, name]);
        return current.all = new Map([
            ...current.parents.flatMap(parent => [...collect(parent, trail)]), ...current.own,
        ]);
    }
    for (const name of types.keys()) collect(name);
    return types;
}

function identityOf(wire, schema, publishedKeys) {
    const marked = [...schema].filter(([, slot]) => slot.id).map(([key]) => key);
    const keys = marked.length ? marked : publishedKeys;
    if (!keys?.length) return null;
    const scalar = key => {
        const raw = wire.attrs[key];
        if (!raw || raw.length !== 1 || !schema.has(key)) return undefined;
        return valueOf(raw[0], schema.get(key));
    };
    const identity = keys.map(key => [key, scalar(key)]);
    if (identity.some(([, value]) => value === undefined)) return null;
    // Use a textual member of the declared identity for lookup, retaining all
    // components for exact disambiguation (for example, country + city name).
    const display = ['name', 'word', 'title', 'label', ...keys].map(
        key => identity.find(([candidate]) => candidate === key)?.[1]
    ).find(value => typeof value === 'string' && normalizeName(value));
    if (!display || display.length > 256) return null;
    // Published search keys can be non-unique when the schema declares no
    // identity. Preserve the distinct records in that case.
    const identifier = marked.length ? identity : [...identity, ['@wire', wire.id]];
    return {id: wire.type + ':' + JSON.stringify(identifier), display, identity};
}

function append(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
}
const originType = source => source.startsWith('hand-core') ? 'hand-core' : 'imported';

export async function buildWorldCatalog(checkout = checkoutDefault, destination = outputDefault) {
    const git = args => execFileSync('git', args, {cwd: checkout, maxBuffer: 16_000_000});
    if (git(['rev-parse', 'HEAD']).toString().trim() !== revision)
        throw new Error('Expected pinned source checkout ' + revision);
    const readPinned = path => git(['show', revision + ':' + path]).toString('utf8');
    const {parse} = await import(pathToFileURL(join(checkout, 'tools/sopworld/sopworld.mjs')));
    const {readHeader} = await import(pathToFileURL(join(checkout, 'tools/lib/worlds.mjs')));
    const originalCatalog = JSON.parse(readPinned('docs/worlds/index.json'));
    const worlds = originalCatalog.worlds.filter(world => world.id.startsWith('k.'));
    const schemaWires = worlds.flatMap(world => parse(readPinned('docs/worlds/' + world.schema)));
    const registry = compileTypes(schemaWires);
    const credits = readPinned('docs/worlds/LICENSES.md');
    const licensedDocuments = new Map([...credits.matchAll(/^## ([^\n]+)\n([\s\S]*?)(?=^## |$(?![\s\S]))/gmu)]
        .map(([, id, text]) => [id, text.trim()]));
    const selectedSources = new Set(), sources = [], lexemes = [], entities = new Map();
    const types = Object.create(null), worldReport = Object.create(null), licenseReport = Object.create(null);
    const statistics = {worlds: worlds.length, shards: 0, wires: 0, inputBytes: 0, retainedWires: 0, entities: 0, values: 0};
    for (const world of worlds) {
        const row = worldReport[world.id] = {shards: 0, wires: 0, retainedWires: 0, entities: 0, values: 0,
            excluded: {license: 0, derived: 0, other: 0, identity: 0, noSlots: 0, missingSource: 0}};
        for (const shard of world.shards) {
            const path = 'docs/worlds/' + shard.path;
            const text = readPinned(path);
            const published = parse(text);
            if (published.length !== shard.wires || Buffer.byteLength(text) !== shard.bytes)
                throw Error('Published shard specification mismatch ' + shard.path);
            row.shards++;
            row.wires += published.length;
            statistics.shards++;
            statistics.wires += published.length;
            statistics.inputBytes += shard.bytes;
            const license = licenseReport[shard.license] ??= {shards: 0, wires: 0, bytes: 0, retainedWires: 0};
            license.shards++;
            license.wires += published.length;
            license.bytes += shard.bytes;
            if (!allowLicense(shard.license)) { row.excluded.license += published.length; continue; }
            if (readHeader(text).license?.[0] !== shard.license)
                throw Error('Shard header differs from catalog ' + path);
            const sourceIndex = sources.length;
            sources.push({world: world.id, path, license: shard.license, credits: shard.sources});
            for (const source of shard.sources) selectedSources.add(source);
            const location = new Map();
            text.split('\n').forEach((line, i) => {
                const match = /^\s*@([^\s]+)\s/u.exec(line);
                if (match) append(location, match[1], i + 1);
            });
            for (const wire of published) {
                const line = location.get(wire.id)?.shift();
                const source = sourceName(wire);
                if (get(wire, 'derived') === 'true' || source?.startsWith('rule ')) { row.excluded.derived++; continue; }
                if (!source || !line) { row.excluded.missingSource++; continue; }
                if (wire.type === 'core.word') {
                    lexemes.push({wire, sourceIndex, line, source});
                    row.excluded.other++;
                    continue;
                }
                if (!wire.type.startsWith(world.id + '.') || !Object.hasOwn(world.indexedFields, wire.type)) {
                    row.excluded.other++;
                    continue;
                }
                const schema = registry.get(wire.type)?.all;
                if (!schema) throw Error('Published entity type absent from schema ' + wire.type);
                const identity = identityOf(wire, schema, world.indexedFields[wire.type]);
                if (!identity) { row.excluded.identity++; continue; }
                const identityKeys = new Set(identity.identity.map(([key]) => key));
                const values = [];
                for (const [slot, raws] of Object.entries(wire.attrs)) {
                    const spec = schema.get(slot);
                    if (!spec || identityKeys.has(slot) || provenanceFields.has(slot) ||
                        !(spec.kind.some(kind => kinds.has(kind)) || spec.enum.length)) continue;
                    const converted = raws.map(raw => valueOf(raw, spec));
                    if (!converted.length || converted.some(value => value === undefined)) continue;
                    const decoded = [...new Set(converted)];
                    if (!spec.many && decoded.length > 1) continue;
                    values.push([slot, decoded]);
                }
                if (!values.length) { row.excluded.noSlots++; continue; }
                const entity = entities.get(identity.id) ?? {
                    ...identity, world: world.id, type: wire.type, observations: Object.create(null),
                };
                entities.set(identity.id, entity);
                const type = types[wire.type] ??= {world: world.id, slots: Object.create(null)};
                const authorship = get(wire, 'named') ?? null;
                for (const [slot, decoded] of values) {
                    const spec = schema.get(slot);
                    type.slots[slot] ??= {...spec, aliases: []};
                    (entity.observations[slot] ??= []).push([decoded, sourceIndex, line, wire.id, source, authorship]);
                    statistics.values += decoded.length;
                    row.values += decoded.length;
                }
                row.retainedWires++;
                license.retainedWires++;
                statistics.retainedWires++;
            }
        }
    }

    const idsByTypeAndIdentity = new Map(), aliases = new Map(), data = new Map();
    for (const entity of entities.values()) {
        worldReport[entity.world].entities++;
        const record = [entity.id, entity.type, entity.display, entity.identity, entity.observations];
        append(data, bucketPath('facts', entity.id), record);
        append(aliases, normalizeName(entity.display), [entity.id, entity.type, entity.display, entity.identity, null]);
        for (const [field, value] of entity.identity) if (typeof value === 'string') {
            append(idsByTypeAndIdentity, JSON.stringify([entity.type, field, value]), entity);
        }
    }
    statistics.entities = entities.size;
    for (const {wire, sourceIndex, line, source} of lexemes) {
        const meaning = get(wire, 'means'), via = get(wire, 'of');
        const words = [...new Set(list(wire.attrs.text).map(scalarText).map(normalizeName).filter(Boolean))];
        if (!words.length || !meaning) continue;
        if (via) {
            const point = via.lastIndexOf('.');
            const type = via.slice(0, point), key = via.slice(point + 1);
            const targets = idsByTypeAndIdentity.get(JSON.stringify([type, key, meaning])) ?? [];
            for (const entity of targets) for (const name of words) {
                if (name !== normalizeName(entity.display))
                    append(aliases, name, [entity.id, entity.type, entity.display, entity.identity, [sourceIndex, line, wire.id, source]]);
            }
        } else {
            const point = meaning.lastIndexOf('.');
            const slot = types[meaning.slice(0, point)]?.slots[meaning.slice(point + 1)];
            if (slot) slot.aliases.push(...words);
        }
    }
    for (const type of Object.values(types))
        for (const slot of Object.values(type.slots)) slot.aliases = [...new Set(slot.aliases)].sort(byText);
    statistics.lookupNames = aliases.size;
    for (const [key, entries] of aliases) append(data, bucketPath('names', key), [key, entries]);
    const shards = Object.create(null);
    await mkdir(destination, {recursive: true});
    for (const [path, records] of [...data.entries()].sort(([a], [b]) => byText(a, b))) {
        records.sort((a, b) => byText(a[0], b[0]));
        const json = Buffer.from(JSON.stringify(records));
        const bytes = gzipSync(json, {level: 9});
        shards[path] = {bytes: bytes.length, expanded: json.length, sha256: sha(bytes)};
        await writeFile(join(destination, path), bytes);
    }
    const attribution = Object.fromEntries([...selectedSources].sort(byText).map(id => [id,
        licensedDocuments.get(id) ?? 'See pinned upstream credit index.']));
    const manifest = {format: worldCatalogFormat, revision, repository, statistics, worldReport, licenseReport, types, sources,
        attribution, shards, sourceTypes: Object.fromEntries(['hand-core', 'imported'].map(kind => [kind,
            [...entities.values()].flatMap(entity => Object.values(entity.observations).flat())
                .filter(entry => originType(entry[4]) === kind).reduce((sum, entry) => sum + entry[0].length, 0),
        ]))};
    const bytes = gzipSync(JSON.stringify(manifest), {level: 9});
    await writeFile(join(destination, 'manifest.json.gz'), bytes);
    return {statistics, sourceTypes: manifest.sourceTypes, compressedBytes: bytes.length + Object.values(shards).reduce((sum, item) => sum + item.bytes, 0),
        manifestBytes: bytes.length, shardFiles: Object.keys(shards).length};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
    console.log(JSON.stringify(await buildWorldCatalog(process.argv[2] ?? checkoutDefault, process.argv[3] ?? outputDefault)));
