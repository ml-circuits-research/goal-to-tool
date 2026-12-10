import {sha256} from '../../knowledge/sha256.mjs';
import {bucketPath, normalizeName, worldCatalogFormat} from './format.mjs';
export {groundWorldCatalogFact, worldCatalogTools} from './tools.mjs';

const manifestPath = 'manifest.json.gz';
const maxCompressed = 700_000;
const maxExpanded = 6_000_000;
const decoder = new TextDecoder('utf-8', {fatal: true});
const bound = (number, min, max) => Number.isSafeInteger(number) && number >= min && number <= max;
const archivePath = /^(?:names|facts)-[0-2][0-9]{2}\.json\.gz$/u;
const repository = 'https://github.com/ml-circuits-research/sop-knowledge-worlds';
const verifiedLimit = (value, min, max) => {
    if (!bound(value, min, max)) throw new TypeError('Invalid world catalog read limit');
    return value;
};
class ReadBudget extends Error {}

async function consume(stream, max, signal) {
    const reader = stream.getReader();
    const stop = () => { reader.cancel(signal.reason).catch(() => {}); };
    signal?.addEventListener('abort', stop, {once: true});
    const chunks = [];
    let size = 0;
    try {
        while (true) {
            signal?.throwIfAborted();
            const {value, done} = await reader.read();
            signal?.throwIfAborted();
            if (done) break;
            size += value.length;
            if (size > max) {
                await reader.cancel();
                throw Error('World catalog asset exceeds its byte bound');
            }
            chunks.push(value);
        }
    } finally {
        signal?.removeEventListener('abort', stop);
        reader.releaseLock();
    }
    const joined = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        joined.set(chunk, offset);
        offset += chunk.length;
    }
    return joined;
}

async function fetchAsset(loadShard, path, spec, signal) {
    signal?.throwIfAborted();
    const raw = await loadShard(path, {signal});
    signal?.throwIfAborted();
    let bytes = raw;
    if (raw instanceof Response) {
        if (!raw.ok || !raw.body) throw Error('Could not read world catalog asset ' + path);
        bytes = await consume(raw.body, spec?.bytes ?? maxCompressed, signal);
    } else if (raw instanceof ArrayBuffer) bytes = new Uint8Array(raw);
    if (!(bytes instanceof Uint8Array) || !bound(bytes.length, 2, maxCompressed) || bytes[0] !== 31 || bytes[1] !== 139)
        throw Error('Invalid world catalog gzip ' + path);
    if (spec && (bytes.length !== spec.bytes || await sha256(bytes) !== spec.sha256))
        throw Error('World catalog asset digest mismatch ' + path);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const expanded = await consume(stream, spec?.expanded ?? maxExpanded, signal);
    if (spec && expanded.length !== spec.expanded) throw Error('World catalog asset length mismatch ' + path);
    return JSON.parse(decoder.decode(expanded));
}

function manifestOf(value) {
    if (value?.format !== worldCatalogFormat || value.repository !== repository ||
        !/^[a-f0-9]{40}$/u.test(value.revision) || !Array.isArray(value.sources) ||
        !value.types || typeof value.types !== 'object' || !value.shards || typeof value.shards !== 'object')
        throw Error('Invalid world catalog manifest');
    const safePath = /^docs\/worlds\/k\.[\w.-]+\/shards\/[\w.-]+\.sop$/u;
    if (value.sources.some(file => !safePath.test(file.path) || typeof file.license !== 'string' || !Array.isArray(file.credits)))
        throw Error('Invalid world catalog source');
    for (const [path, item] of Object.entries(value.shards)) {
        if (!archivePath.test(path) || !bound(item?.bytes, 1, maxCompressed) ||
            !bound(item.expanded, 1, maxExpanded) || !/^[a-f0-9]{64}$/u.test(item.sha256))
            throw Error('Invalid world catalog shard metadata');
    }
    return value;
}

function selector(value) {
    const name = normalizeName(value);
    if (!name || name.length > 256) throw new TypeError('Invalid bounded world catalog name');
    return name;
}
function scopeOf({world, type}) {
    if (world !== undefined && !/^k\.[\w.-]+$/u.test(world) ||
        type !== undefined && !/^k\.[\w.-]+\.[\w.-]+$/u.test(type))
        throw new TypeError('Use an upstream world or fully qualified record type');
    return {world, type};
}

/** loadShard receives a relative asset path and returns gzip bytes or a Response. */
export async function openWorldCatalog({loadShard, cacheShards = 24, signal} = {}) {
    if (typeof loadShard !== 'function') throw new TypeError('A world catalog shard loader is required');
    verifiedLimit(cacheShards, 0, 128);
    signal?.throwIfAborted();
    const manifest = manifestOf(await fetchAsset(loadShard, manifestPath, undefined, signal));
    signal?.throwIfAborted();
    const cache = new Map();
    const attributes = new Map();
    for (const [type, descriptor] of Object.entries(manifest.types)) {
        const mapping = new Map();
        for (const [key, schema] of Object.entries(descriptor.slots)) {
            for (const alias of [key, key.replaceAll('_', ' '), ...schema.aliases]) {
                const aliasKey = normalizeName(alias);
                if (!mapping.has(aliasKey)) mapping.set(aliasKey, new Set());
                mapping.get(aliasKey).add(key);
            }
        }
        attributes.set(type, mapping);
    }

    async function load(path, signal) {
        signal?.throwIfAborted();
        let entry = cache.get(path);
        if (entry) cache.delete(path);
        else {
            const controller = new AbortController();
            entry = {controller, readers: 0, settled: false};
            const fetched = fetchAsset(loadShard, path, manifest.shards[path], controller.signal)
                .then(rows => {
                    if (!Array.isArray(rows)) throw Error('Invalid world catalog shard rows');
                    return new Map(rows.map(row => [row[0], row]));
                });
            entry.promise = fetched.then(rows => {
                entry.settled = true;
                return rows;
            }, error => {
                entry.settled = true;
                if (cache.get(path) === entry) cache.delete(path);
                throw error;
            });
        }
        if (cacheShards) {
            cache.set(path, entry);
            if (cache.size > cacheShards) cache.delete(cache.keys().next().value);
        }
        entry.readers++;
        let abort;
        try {
            if (!signal) return await entry.promise;
            const cancelled = new Promise((_, reject) => {
                abort = () => reject(signal.reason);
                signal.addEventListener('abort', abort, {once: true});
                if (signal.aborted) abort();
            });
            return await Promise.race([entry.promise, cancelled]);
        } finally {
            if (abort) signal.removeEventListener('abort', abort);
            if (--entry.readers === 0 && signal?.aborted && !entry.settled) {
                if (cache.get(path) === entry) cache.delete(path);
                entry.controller.abort(signal.reason);
            }
        }
    }

    function request({limit = 16, maxBytes = 400_000, signal} = {}) {
        verifiedLimit(limit, 1, 64);
        verifiedLimit(maxBytes, 1, 2_000_000);
        let bytes = 0;
        const used = new Set();
        return {
            limit,
            async pick(kind, key) {
                signal?.throwIfAborted();
                const path = bucketPath(kind, key);
                const item = manifest.shards[path];
                if (!item) return undefined;
                if (!used.has(path)) {
                    if (bytes + item.bytes > maxBytes) throw new ReadBudget();
                    bytes += item.bytes;
                    used.add(path);
                }
                const result = (await load(path, signal)).get(key);
                signal?.throwIfAborted();
                return result;
            },
            footprint: () => ({bytes, shards: used.size}),
        };
    }

    function provenance(sourceIndex, line, id, origin) {
        const file = manifest.sources[sourceIndex];
        if (!file || !bound(line, 1, 1_000_000) || typeof id !== 'string' || typeof origin !== 'string')
            throw Error('Missing world catalog assertion provenance');
        return {
            id,
            source: origin,
            sourceType: origin.startsWith('hand-core') ? 'hand-core' : 'imported',
            title: 'SOP Knowledge Worlds · ' + file.world,
            url: repository + '/blob/' + manifest.revision + '/' + file.path + '#L' + line,
            sourceRevision: manifest.revision,
            license: file.license,
            ...(!file.license.includes('CC0-1.0') || {licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/'}),
            credits: file.credits.map(key => ({
                id: key, url: repository + '/blob/' + manifest.revision + '/docs/worlds/LICENSES.md#' + encodeURIComponent(key),
            })),
        };
    }

    async function named(entity, scope, read) {
        const record = await read.pick('names', selector(entity));
        const matches = new Map();
        for (const [id, type, name, identity, alias] of record?.[1] ?? []) {
            const world = manifest.types[type]?.world;
            if (!world || scope.world !== undefined && scope.world !== world || scope.type !== undefined && scope.type !== type) continue;
            const value = matches.get(id) ?? {id, type, world, name, identity: Object.fromEntries(identity), lexicalEvidence: []};
            if (alias) value.lexicalEvidence.push(provenance(...alias));
            matches.set(id, value);
        }
        return [...matches.values()];
    }

    function status(read, name, details = {}) {
        return {status: name, complete: !['partial', 'budget'].includes(name), ...details, ...read.footprint()};
    }

    const catalog = {
        summary: Object.freeze({
            ...manifest.statistics, sourceRevision: manifest.revision,
            sourceTypes: Object.freeze({...manifest.sourceTypes}),
            worldsWithFacts: Object.values(manifest.worldReport).filter(row => row.entities).length,
        }),
        describe() {
            return structuredClone({sourceRevision: manifest.revision, worldReport: manifest.worldReport,
                licenseReport: manifest.licenseReport, types: manifest.types, attribution: manifest.attribution});
        },
        async find(entity, options = {}) {
            const scope = scopeOf(options);
            const read = request(options);
            try {
                const candidates = await named(entity, scope, read);
                const name = candidates.length > read.limit ? 'partial' : candidates.length ? 'ok' : 'not-found';
                return status(read, name, {candidates: candidates.slice(0, read.limit), found: candidates.length});
            } catch (error) {
                if (error instanceof ReadBudget) return status(read, 'budget');
                throw error;
            }
        },
        async lookup({entity, attribute, world, type, record: recordId, slot: selectedSlot} = {}, options = {}) {
            const scope = scopeOf({world, type});
            const attributeName = selector(attribute);
            const read = request(options);
            try {
                const candidates = (await named(entity, scope, read)).flatMap(candidate => {
                    if (recordId !== undefined && candidate.id !== recordId) return [];
                    let slots = [...attributes.get(candidate.type)?.get(attributeName) ?? []];
                    if (selectedSlot !== undefined) slots = slots.filter(key => key === selectedSlot);
                    else if (slots.includes(attributeName)) slots = [attributeName];
                    return slots.map(slot => ({...candidate, attribute: slot}));
                });
                if (candidates.length > 1)
                    return status(read, 'ambiguous', {candidates: candidates.slice(0, read.limit), found: candidates.length});
                if (!candidates.length) return status(read, 'not-found', {reason: 'unresolved-name-or-attribute'});
                const [selected] = candidates;
                const record = await read.pick('facts', selected.id);
                const slot = manifest.types[selected.type]?.slots[selected.attribute];
                if (!record || record[1] !== selected.type || !slot)
                    throw Error('World catalog entity record did not match its identity index');
                const assertions = record[4]?.[selected.attribute] ?? [];
                if (!assertions.length) return status(read, 'not-found', {entity: selected, reason: 'unasserted-attribute'});
                const values = assertions.flatMap(([items, source, line, id, origin, named]) => items.map(value => ({
                    value, ...provenance(source, line, id, origin), ...(named && {named}),
                })));
                const distinct = [...new Set(values.map(item => item.value))];
                const resolution = !slot.many && distinct.length > 1 ? 'conflict' : values.length > read.limit ? 'partial' : 'ok';
                const shown = values.slice(0, read.limit);
                return status(read, resolution, {
                    entity: selected, attribute: selected.attribute, schemaSlot: slot.declaration, datatype: [...slot.kind],
                    targetTypes: [...slot.target], values: shown, citations: shown, found: values.length,
                });
            } catch (error) {
                if (error instanceof ReadBudget) return status(read, 'budget');
                throw error;
            }
        },
    };
    return Object.freeze(catalog);
}
