/** Local-filesystem adapter for bounded knowledge packages. The portable compiler performs semantic validation. */
import { open, realpath } from 'node:fs/promises';
import { dirname, resolve, relative, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parseKnowledgePackage, prepareKnowledgePackage, knowledgeLimits, packageRelativePath } from './knowledge-package.mjs';
import { openSqliteFactStore } from './fact-store-sqlite.mjs';
import { normalizeFact, validateFact } from '../lib/contracts.mjs';
import { matchRecord, stableKey } from '../lib/terms.mjs';
import { readInterchangeSop } from '../lib/sop-interchange.mjs';

// A caller cannot create an importable package by attaching a self-chosen digest.
// Private compiled snapshots also prevent mutations during asynchronous store opening
// from changing what is actually imported. Object.freeze alone cannot freeze Map entries.
const loadedPackages = new WeakMap();
function freezeTree(value, seen = new WeakSet()) {
    if (!value || typeof value !== 'object' || seen.has(value)) return value;
    seen.add(value);
    if (value instanceof Map) for (const [key, item] of value) { freezeTree(key, seen); freezeTree(item, seen); }
    else if (value instanceof Set) for (const item of value) freezeTree(item, seen);
    else for (const item of Object.values(value)) freezeTree(item, seen);
    return Object.freeze(value);
}
function compiledIdentity(prepared) {
    return { manifest: prepared.manifest, catalog: prepared.catalog, catalogText: prepared.catalogText, entries: prepared.entries };
}
function boundPackage(prepared) {
    const binding = loadedPackages.get(prepared);
    if (!binding) {
        const error = new Error('Governed import requires a package returned by loadKnowledgePackage'); error.code = 'unbound_package'; throw error;
    }
    if (prepared.digest !== binding.digest || !isDeepStrictEqual(compiledIdentity(prepared), binding.compiled)) {
        const error = new Error('Compiled package changed after source validation'); error.code = 'stale_package'; throw error;
    }
    return binding;
}

export async function loadKnowledgePackage(manifestPath, { limits: overrides } = {}) {
    const limits = knowledgeLimits(overrides), manifestFile = await realpath(resolve(manifestPath)), root = dirname(manifestFile);
    const files = new Map();
    let consumed = 0;
    async function readBounded(path) {
        if (files.has(path)) return files.get(path);
        const remaining = limits.maxBytes - consumed;
        if (remaining < 1) throw new TypeError('Knowledge package byte budget exceeded');
        const handle = await open(path, 'r');
        try {
            const stat = await handle.stat();
            if (!stat.isFile()) throw new TypeError('Knowledge inputs must be regular files');
            if (stat.size > remaining) throw new TypeError('Knowledge package byte budget exceeded');
            // Read at most the remaining budget + one byte even if a file grows after stat.
            const buffer = Buffer.alloc(Math.min(remaining + 1, stat.size + 1));
            let offset = 0;
            while (offset < buffer.length) {
                const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
                if (!bytesRead) break;
                offset += bytesRead;
            }
            if (offset > stat.size) throw new TypeError('Knowledge input changed during reading');
            consumed += offset;
            if (consumed > limits.maxBytes) throw new TypeError('Knowledge package byte budget exceeded');
            const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, offset));
            files.set(path, content); return content;
        } finally { await handle.close(); }
    }
    async function child(path) {
        packageRelativePath(path);
        const absolute = await realpath(resolve(root, path)), delta = relative(root, absolute);
        if (!delta || delta === '..' || delta.startsWith('..' + sep) || isAbsolute(delta)) throw new TypeError('Package path escapes root: ' + path);
        return absolute;
    }
    const manifestText = await readBounded(manifestFile);
    const manifestSop = readInterchangeSop(manifestText, 'knowledge');
    const manifest = parseKnowledgePackage(manifestSop, { limits });
    const catalogText = await readBounded(await child(manifest.catalog)), datasets = new Map();
    for (const dataset of manifest.datasets) datasets.set(dataset.path, await readBounded(await child(dataset.path)));
    const prepared = prepareKnowledgePackage({
        manifestText: manifestSop, catalogText: readInterchangeSop(catalogText, 'catalog'),
        datasets: new Map(manifest.datasets.map(dataset => [dataset.path, dataset.format === 'sop'
            ? readInterchangeSop(datasets.get(dataset.path), 'knowledge') : datasets.get(dataset.path)])), limits,
    });
    const hash = createHash('sha256');
    for (const [name, content] of [['manifest', manifestText], [manifest.catalog, catalogText], ...datasets]) {
        const bytes = Buffer.from(content, 'utf8');
        hash.update(Buffer.byteLength(name) + ':' + name + ':' + bytes.length + ':'); hash.update(bytes);
    }
    const result = freezeTree({ ...prepared, digest: hash.digest('hex'), manifestPath: manifestFile, root });
    loadedPackages.set(result, { digest: result.digest, compiled: freezeTree(structuredClone(compiledIdentity(result))) });
    return result;
}
async function withStore(prepared, options, action) {
    if (options.store) return action(options.store);
    if (typeof options.dbPath !== 'string' || !options.dbPath) throw new TypeError('A database path or store is required');
    const store = await openSqliteFactStore({ path: options.dbPath, catalog: prepared.catalog, clock: options.clock });
    try { return await action(store); } finally { await store.close(); }
}
export async function previewKnowledgePackage(prepared, options = {}) {
    const binding = boundPackage(prepared), compiled = binding.compiled;
    return withStore(compiled, options, async store => ({ ...await store.previewImport(compiled.entries, { policy: compiled.manifest.policy }), digest: binding.digest }));
}
export async function importKnowledgePackage(prepared, options = {}) {
    const binding = boundPackage(prepared), compiled = binding.compiled;
    if (options.expectedDigest !== binding.digest) {
        const error = new Error('Package content differs from the reviewed digest'); error.code = 'stale_package'; throw error;
    }
    if (typeof options.expectedSnapshot !== 'string' || !options.expectedSnapshot) throw new TypeError('Reviewed store snapshot is required');
    return withStore(compiled, options, async store => ({ ...await store.importEntries(compiled.entries, { policy: compiled.manifest.policy, expectedSnapshot: options.expectedSnapshot }), digest: binding.digest }));
}

function invalidStorePage(message) {
    const error = new TypeError('Invalid stored-query page: ' + message); error.code = 'invalid_store_page'; throw error;
}
function validateCheckPage(page, { catalog, pattern, limit, maxExamined, expectedSnapshot, seenIds, seenFacts, seenIdentities, seenCursors }) {
    if (!page || typeof page !== 'object' || !Array.isArray(page.records)) invalidStorePage('records must be an array');
    if (page.records.length > limit) invalidStorePage('returned record limit exceeded');
    if (!Number.isSafeInteger(page.examined) || page.examined < page.records.length || page.examined > maxExamined) invalidStorePage('invalid examined count or examination budget exceeded');
    if (typeof page.snapshot !== 'string' || !page.snapshot.trim()) invalidStorePage('snapshot must be nonempty');
    if (expectedSnapshot !== null && page.snapshot !== expectedSnapshot) invalidStorePage('snapshot changed during package checks');
    if (typeof page.complete !== 'boolean') invalidStorePage('complete must be boolean');
    const hasNext = Object.hasOwn(page, 'nextCursor'), hasAlias = Object.hasOwn(page, 'cursor');
    if (!hasNext && !hasAlias) invalidStorePage('page must declare the next cursor or null');
    if (hasNext && hasAlias && page.nextCursor !== page.cursor) invalidStorePage('cursor aliases disagree');
    const next = hasNext ? page.nextCursor : page.cursor;
    if (page.complete) {
        if (next !== null) invalidStorePage('complete page cannot have a continuation');
    } else {
        if (typeof next !== 'string' || !next.trim() || seenCursors.has(next)) invalidStorePage('partial pagination cursor must advance');
        seenCursors.add(next);
    }
    for (const row of page.records) {
        if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim()) invalidStorePage('record identity must be nonempty');
        if (seenIds.has(row.id)) invalidStorePage('duplicate record identity');
        let fact;
        try { fact = normalizeFact(row.fact); validateFact(fact, catalog); }
        catch (error) { invalidStorePage('invalid fact: ' + error.message); }
        if (!matchRecord(pattern, fact, new Map())) invalidStorePage('record is outside requested pattern');
        const factKey = stableKey(fact), definition = catalog.facts.get(fact.concept);
        const identity = definition.mode !== 'receipt' && definition.keys.length ? stableKey([fact.concept, ...definition.keys.map(key => fact[key])]) : factKey;
        if (seenFacts.has(factKey)) invalidStorePage('duplicate fact');
        if (seenIdentities.has(identity)) invalidStorePage('duplicate canonical state identity');
        seenIds.add(row.id); seenFacts.add(factKey); seenIdentities.add(identity);
    }
    return next;
}

/** Check stored facts only. A satisfied lower bound need not enumerate the source; an upper bound does. */
export async function checkKnowledgePackage(prepared, options = {}) {
    const maxExamined = options.maxExamined ?? 10000, maxPages = options.maxPages ?? 100;
    if (!Number.isSafeInteger(maxExamined) || maxExamined < 1 || !Number.isSafeInteger(maxPages) || maxPages < 1) throw new TypeError('Invalid knowledge check budget');
    const compiled = loadedPackages.has(prepared) ? boundPackage(prepared).compiled : prepared;
    return withStore(compiled, options, async store => {
        const checks = [];
        let checkedSnapshot = null;
        for (const check of compiled.manifest.checks) {
            let cursor = null, snapshot = checkedSnapshot, count = 0, examined = 0, pages = 0, complete = false;
            let status = 'inconclusive', detail = 'Stored-query examination budget exhausted';
            const seenIds = new Set(), seenFacts = new Set(), seenIdentities = new Set(), seenCursors = new Set();
            while (pages < maxPages && examined < maxExamined) {
                const limit = Math.min(100, check.max === undefined ? Math.max(1, check.min - count) : Math.max(1, check.max + 1 - count)), remaining = maxExamined - examined;
                const page = await store.query(check.pattern, { limit, maxExamined: remaining, cursor, snapshot });
                const next = validateCheckPage(page, { catalog: compiled.catalog, pattern: check.pattern, limit, maxExamined: remaining, expectedSnapshot: snapshot, seenIds, seenFacts, seenIdentities, seenCursors });
                pages++; count += page.records.length; examined += page.examined; complete = page.complete; snapshot = page.snapshot; checkedSnapshot ??= snapshot;
                if (check.max !== undefined && count > check.max) { status = 'failed'; detail = 'Stored matches exceed the upper bound'; break; }
                if (complete) { status = count >= check.min ? 'passed' : 'failed'; detail = count >= check.min ? 'Bounds hold in the complete queried scope' : 'Stored matches are below the lower bound'; break; }
                if (check.max === undefined && count >= check.min) { status = 'passed'; detail = 'Lower bound witnessed; source not fully enumerated'; break; }
                cursor = next;
            }
            checks.push({ name: check.name, status, min: check.min, ...(check.max === undefined ? {} : { max: check.max }), count, complete, examined, pages, ...(snapshot === null ? {} : { snapshot }), detail });
        }
        return { ok: checks.every(check => check.status === 'passed'), status: checks.every(check => check.status === 'passed') ? 'ok' : checks.some(check => check.status === 'failed') ? 'failed' : 'inconclusive', digest: prepared.digest, ...(checkedSnapshot === null ? {} : { snapshot: checkedSnapshot }), checks };
    });
}
