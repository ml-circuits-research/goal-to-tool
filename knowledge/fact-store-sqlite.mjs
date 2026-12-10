/** Persistent indexed fact repository. Fact bytes and HTTP messages are SOP, not JSON. */
import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { normalizeFact, validateFact } from '../lib/contracts.mjs';
import { parseContext, parseObservation } from '../lib/observations.mjs';
import { serializeNativeFacts, parseNativeFacts } from '../lib/native-facts.mjs';
import { parseSop } from '../lib/sop.mjs';
import { stableKey, isGround, isVar, isRef, matchRecord } from '../lib/terms.mjs';
import { createHash, randomUUID } from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
const IMPORT_POLICIES = new Set(['reject-conflict', 'same-source-newer']);

function validateMetadata({ source, observedAt }) {
    if (typeof source !== 'string' || !source.trim() ||
        !(observedAt === null || Number.isFinite(observedAt) && observedAt >= 0))
        throw new TypeError('Import entries require a nonempty source and observedAt as a finite nonnegative time or null');
}

/** Does not treat a later timestamp from another source as authority. */
function decideEntry(incoming, existing, policy) {
    if (!existing)
        return { kind: 'insert', reason: 'new_identity' };
    const sameFact = stableKey(incoming.fact) === stableKey(existing.fact);
    if (incoming.source !== existing.source)
        return { kind: 'reject', reason: 'different_source' };
    const newer = incoming.observedAt !== null &&
        (existing.observedAt === null || incoming.observedAt > existing.observedAt);
    if (sameFact)
        return newer ? { kind: 'refresh', reason: 'newer_same_fact_evidence' } :
            { kind: 'unchanged', reason: 'same_fact_no_newer_evidence' };
    if (policy === 'reject-conflict')
        return { kind: 'reject', reason: 'different_fact' };
    // A known incoming time may refresh an undated identical fact, but cannot
    // establish ordering against an undated, different fact.
    if (incoming.observedAt === null || existing.observedAt === null)
        return { kind: 'reject', reason: 'unknown_observation_order' };
    if (!newer)
        return { kind: 'reject', reason: 'not_strictly_newer' };
    return { kind: 'update', reason: 'newer_same_source_fact' };
}

export async function openSqliteFactStore({ path, catalog, source = 'knowledge', clock = () => Date.now() }) {
    if (typeof path !== 'string' || !path || typeof source !== 'string' || !source || typeof clock !== 'function')
        throw new TypeError('Store path, source and clock are required');
    if (path !== ':memory:')
        await mkdir(dirname(path), { recursive: true });
    const db = new DatabaseSync(path);
    let closed = false;
    db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS metadata (name TEXT PRIMARY KEY, value INTEGER NOT NULL); INSERT OR IGNORE INTO metadata VALUES (\'generation\',0); CREATE TABLE IF NOT EXISTS facts (id INTEGER PRIMARY KEY, identity TEXT UNIQUE NOT NULL, concept TEXT NOT NULL, sop TEXT NOT NULL, observed_at REAL, source TEXT NOT NULL); CREATE INDEX IF NOT EXISTS idx_facts_concept ON facts(concept,id); CREATE TABLE IF NOT EXISTS roles (fact_id INTEGER NOT NULL REFERENCES facts(id) ON DELETE CASCADE, role TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(fact_id,role)); CREATE INDEX IF NOT EXISTS idx_roles_lookup ON roles(role,value,fact_id);');
    db.prepare('INSERT OR IGNORE INTO metadata(name,value) VALUES (\'store-id\',?)').run(randomUUID());
    const storeId = String(db.prepare('SELECT value FROM metadata WHERE name=\'store-id\'').get().value);
    const readClock = () => {
        const now = clock();
        if (!Number.isFinite(now) || now < 0)
            throw new TypeError('Invalid repository clock');
        return now;
    };
    try {
        db.prepare('INSERT OR IGNORE INTO metadata(name,value) VALUES (\'generation-time\',?)').run(readClock());
    }
    catch (error) {
        db.close();
        throw error;
    }
    const assertOpen = () => {
        if (closed)
            throw new Error('Fact store is closed');
    };
    const generation = () => Number(db.prepare('SELECT value FROM metadata WHERE name=\'generation\'').get().value);
    const snapshotOf = value => storeId + ':' + value;
    const identity = fact => {
        const definition = catalog.facts.get(fact.concept);
        return definition.mode !== 'receipt' && definition.keys.length ?
            stableKey([fact.concept, ...definition.keys.map(key => fact[key])]) : stableKey(fact);
    };
    const decode = row => {
        const fact = (/^@[^ ]+ kb\.fact /u.test(row.sop) ?
            parseNativeFacts(row.sop, { catalog }) : parseObservation(row.sop)).facts[0];
        validateFact(fact, catalog);
        return { id: 'stored_' + row.id, fact, observedAt: row.observed_at, source: row.source };
    };
    const upsert = db.prepare('INSERT INTO facts(identity,concept,sop,observed_at,source) VALUES (?,?,?,?,?) ON CONFLICT(identity) DO UPDATE SET concept=excluded.concept,sop=excluded.sop,observed_at=excluded.observed_at,source=excluded.source RETURNING id');
    const removeRoles = db.prepare('DELETE FROM roles WHERE fact_id=?');
    const insertRole = db.prepare('INSERT INTO roles(fact_id,role,value) VALUES (?,?,?)');
    const findIdentity = db.prepare('SELECT * FROM facts WHERE identity=?');

    function normalizeEntries(entries, latestObservation) {
        if (!Array.isArray(entries))
            throw new TypeError('Import entries must be an array');
        return entries.map(entry => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
                !Object.hasOwn(entry, 'fact') || !Object.hasOwn(entry, 'source') || !Object.hasOwn(entry, 'observedAt'))
                throw new TypeError('Each import entry requires fact, source and observedAt');
            validateMetadata(entry);
            if (latestObservation !== undefined && entry.observedAt !== null && entry.observedAt > latestObservation)
                throw new TypeError('Imported evidence cannot be observed in the future');
            const fact = normalizeFact(entry.fact);
            validateFact(fact, catalog);
            if (!isGround(fact) || Object.values(fact).some(isRef))
                throw new TypeError('Imported facts must contain ground values');
            return { fact, source: entry.source, observedAt: entry.observedAt };
        });
    }

    function writeEntry(entry) {
        const { fact, observedAt, source: origin } = entry;
        const id = upsert.get(identity(fact), fact.concept, serializeNativeFacts([fact]), observedAt, origin).id;
        removeRoles.run(id);
        for (const [role, value] of Object.entries(fact))
            if (role !== 'concept')
                insertRole.run(id, role, stableKey(value));
    }

    function advanceGeneration(now) {
        db.exec('UPDATE metadata SET value=value+1 WHERE name=\'generation\'');
        db.prepare('UPDATE metadata SET value=? WHERE name=\'generation-time\'').run(now);
    }

    function checkedOptions({ policy = 'reject-conflict', expectedSnapshot } = {}) {
        if (!IMPORT_POLICIES.has(policy))
            throw new TypeError('Unknown import policy');
        if (expectedSnapshot !== undefined && (typeof expectedSnapshot !== 'string' || !expectedSnapshot))
            throw new TypeError('expectedSnapshot must be a nonempty snapshot identity');
        return { policy, expectedSnapshot };
    }

    function checkExpectedSnapshot(expected, actual) {
        if (expected !== undefined && expected !== actual) {
            const error = new Error('Knowledge store changed after the import preview');
            error.code = 'stale_snapshot';
            throw error;
        }
    }

    /** Called inside the read or write transaction; decisions are shared by both paths. */
    function planImport(entries, { policy, expectedSnapshot }) {
        const current = generation(), snapshot = snapshotOf(current);
        checkExpectedSnapshot(expectedSnapshot, snapshot);
        const groups = new Map();
        for (const [index, entry] of entries.entries()) {
            const key = identity(entry.fact);
            if (!groups.has(key))
                groups.set(key, []);
            groups.get(key).push({ index, entry, content: stableKey(entry) });
        }
        const decisions = new Array(entries.length);
        for (const [key, group] of groups) {
            if (new Set(group.map(item => item.content)).size > 1) {
                for (const item of group)
                    decisions[item.index] = { index: item.index, identity: key, kind: 'reject', reason: 'conflicting_batch_identity' };
                continue;
            }
            const row = findIdentity.get(key), choice = decideEntry(group[0].entry, row ? decode(row) : null, policy);
            decisions[group[0].index] = { index: group[0].index, identity: key, ...choice };
            for (const item of group.slice(1))
                decisions[item.index] = { index: item.index, identity: key, kind: 'unchanged', reason: 'duplicate_batch_entry' };
        }
        const counts = { insert: 0, update: 0, refresh: 0, unchanged: 0, reject: 0 };
        for (const decision of decisions)
            counts[decision.kind]++;
        return { ok: counts.reject === 0, policy, snapshot, generation: current, counts, decisions, source };
    }

    async function previewImport(rawEntries, options = {}) {
        assertOpen();
        const entries = normalizeEntries(rawEntries, readClock()), settings = checkedOptions(options);
        db.exec('BEGIN');
        try {
            const report = planImport(entries, settings);
            db.exec('COMMIT');
            return report;
        }
        catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    async function importEntries(rawEntries, options = {}) {
        assertOpen();
        const now = readClock(), entries = normalizeEntries(rawEntries, now), settings = checkedOptions(options);
        db.exec('BEGIN IMMEDIATE');
        try {
            const report = planImport(entries, settings);
            if (!report.ok) {
                const error = new Error('Knowledge import conflicts with existing evidence or within the batch');
                error.code = 'import_conflict';
                error.report = report;
                throw error;
            }
            let imported = 0;
            for (const decision of report.decisions) {
                if (!['insert', 'update', 'refresh'].includes(decision.kind))
                    continue;
                writeEntry(entries[decision.index]);
                imported++;
            }
            if (imported)
                advanceGeneration(now);
            const current = generation();
            db.exec('COMMIT');
            return { ...report, previousSnapshot: report.snapshot, snapshot: snapshotOf(current), generation: current, imported };
        }
        catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    /** Legacy authoritative replacement. Governed ingestion must use importEntries. */
    async function importUncheckedEntries(rawEntries) {
        assertOpen();
        const incoming = [...new Map(normalizeEntries(rawEntries).map(entry => [stableKey(entry.fact), entry])).values()];
        const identities = new Map();
        for (const entry of incoming) {
            const key = identity(entry.fact), prior = identities.get(key);
            if (prior !== undefined && prior !== stableKey(entry.fact))
                throw new TypeError('Conflicting imported state identities');
            identities.set(key, stableKey(entry.fact));
        }
        const now = readClock();
        db.exec('BEGIN IMMEDIATE');
        try {
            for (const entry of incoming)
                writeEntry(entry);
            if (incoming.length)
                advanceGeneration(now);
            db.exec('COMMIT');
        }
        catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
        return { imported: incoming.length, generation: generation(), source };
    }

    async function importFacts(facts, { observedAt = null, source: origin = source } = {}) {
        if (!Array.isArray(facts))
            throw new TypeError('Imported facts must be an array');
        validateMetadata({ source: origin, observedAt });
        return importUncheckedEntries(facts.map(fact => ({ fact, source: origin, observedAt })));
    }

    async function importSop(text, { observedAt = null, source: origin = source } = {}) {
        validateMetadata({ source: origin, observedAt });
        const native = parseSop(text).wires.some(wire => wire.type === 'kb.fact' || wire.type === 'kb.evidence');
        if (!native)
            return importFacts(parseContext(text), { observedAt, source: origin });
        const parsed = parseNativeFacts(text, { catalog });
        return importUncheckedEntries(parsed.entries.map(entry => ({
            fact: entry.fact,
            source: entry.observedAt === null ? origin : entry.source,
            observedAt: entry.observedAt === null ? observedAt : entry.observedAt,
        })));
    }

    function queryParts(pattern) {
        const wanted = normalizeFact(pattern);
        validateFact(wanted, catalog, { partial: true, variablesAllowed: true });
        const keys = catalog.facts.get(wanted.concept).keys;
        const exact = keys.length && keys.every(key => Object.hasOwn(wanted, key) && isGround(wanted[key])) && catalog.facts.get(wanted.concept).mode !== 'receipt';
        const bound = Object.entries(wanted).filter(([role, value]) => role !== 'concept' && isGround(value)).map(([role, value]) => [role, stableKey(value)]);
        let base = { from: 'facts f INDEXED BY idx_facts_concept', where: 'f.concept=?', params: [wanted.concept], order: 'f.id' };
        if (exact)
            base = { from: 'facts f', where: 'f.identity=?', params: [identity(wanted)], order: 'f.id' };
        else if (bound.length) {
            // Rare anchors are bounded by this sample. If all values are common,
            // a concept-index window avoids walking other concepts' role rows.
            const sample = db.prepare('SELECT COUNT(*) AS n FROM (SELECT fact_id FROM roles INDEXED BY idx_roles_lookup WHERE role=? AND value=? LIMIT 33)');
            const ranked = bound.map(([role, value]) => ({ role, value, n: sample.get(role, value).n })).sort((a, b) => a.n - b.n);
            if (ranked[0].n < 33) {
                const anchor = ranked[0];
                base = { from: 'roles r INDEXED BY idx_roles_lookup JOIN facts f ON f.id=r.fact_id', where: 'r.role=? AND r.value=?', params: [anchor.role, anchor.value], order: 'r.fact_id' };
            }
        }
        const filters = ['c.concept=?'], filterParams = [wanted.concept];
        for (const [role, value] of bound) {
            filters.push('EXISTS (SELECT 1 FROM roles b WHERE b.fact_id=c.id AND b.role=? AND b.value=?)');
            filterParams.push(role, value);
        }
        const variables = new Map();
        for (const [role, value] of Object.entries(wanted)) {
            if (!isVar(value))
                continue;
            const previous = variables.get(value.$var);
            if (previous !== undefined) {
                filters.push('EXISTS (SELECT 1 FROM roles a JOIN roles b ON b.fact_id=a.fact_id AND b.value=a.value WHERE a.fact_id=c.id AND a.role=? AND b.role=?)');
                filterParams.push(previous, role);
            }
            else
                variables.set(value.$var, role);
        }
        const sql = 'WITH candidates AS MATERIALIZED (SELECT f.* FROM ' + base.from +
            ' WHERE ' + base.where + ' AND ' + base.order + '>? ORDER BY ' + base.order +
            ' LIMIT ?) SELECT c.*, (' + filters.join(' AND ') + ') AS matched FROM candidates c ORDER BY c.id';
        return { wanted, sql, baseParams: base.params, filterParams };
    }

    async function query(pattern, { limit = 100, cursor = null, snapshot = null, maxExamined = 10000 } = {}) {
        assertOpen();
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000)
            throw new TypeError('Query page limit must be 1..10000');
        if (!Number.isSafeInteger(maxExamined) || maxExamined < 1 || maxExamined > 1000000)
            throw new TypeError('Query maxExamined must be 1..1000000');
        const { wanted, sql, baseParams, filterParams } = queryParts(pattern), signature = hash(stableKey(wanted));
        db.exec('BEGIN');
        try {
            const current = generation(), currentSnapshot = snapshotOf(current);
            let after = 0;
            if (snapshot !== null && snapshot !== currentSnapshot) {
                const error = new Error('Store snapshot changed');
                error.code = 'stale_cursor';
                throw error;
            }
            if (cursor !== null) {
                if (typeof cursor !== 'string')
                    throw new TypeError('Invalid store cursor');
                const [owner, version, last, queryKey, ...extra] = cursor.split(':');
                if (extra.length || owner !== storeId || !/^\d+$/.test(version) || !/^\d+$/.test(last) || queryKey !== signature)
                    throw new TypeError('Cursor does not belong to this query');
                if (Number(version) !== current) {
                    const error = new Error('Store changed between query pages');
                    error.code = 'stale_cursor';
                    throw error;
                }
                after = Number(last);
                if (!Number.isSafeInteger(after))
                    throw new TypeError('Invalid cursor position');
            }
            // The MATERIALIZED window is capped before residual filters. This
            // bounds candidate work, not the latency of SQLite or the filesystem.
            const rows = db.prepare(sql).iterate(...baseParams, after, maxExamined, ...filterParams), records = [];
            let last = after, examined = 0, hasMore = false;
            for (const row of rows) {
                examined++;
                if (!row.matched) {
                    last = Number(row.id);
                    continue;
                }
                const decoded = decode(row);
                if (!matchRecord(wanted, decoded.fact, new Map())) {
                    last = Number(row.id);
                    continue;
                }
                if (records.length === limit) {
                    hasMore = true;
                    break;
                }
                records.push(decoded);
                last = Number(row.id);
            }
            const budgetExhausted = examined === maxExamined;
            hasMore ||= budgetExhausted;
            // A full candidate window cannot certify the end of the source.
            // If it ended at the final row, the continuation is one empty,
            // complete page. No matched row is skipped at a result-page boundary.
            const nextCursor = hasMore ? storeId + ':' + current + ':' + last + ':' + signature : null;
            const observedAt = Number(db.prepare('SELECT value FROM metadata WHERE name=\'generation-time\'').get().value);
            db.exec('COMMIT');
            return { records, generation: current, source, complete: !hasMore, cursor: nextCursor, nextCursor, snapshot: currentSnapshot, observedAt, from: after, examined, budgetExhausted };
        }
        catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }

    async function explain(pattern) {
        assertOpen();
        const { sql, baseParams, filterParams } = queryParts(pattern);
        return db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...baseParams, 0, 10000, ...filterParams).map(row => row.detail);
    }

    return {
        query, explain, importFacts, importSop, previewImport, importEntries,
        info: async () => {
            assertOpen();
            const current = generation();
            return { backend: 'sqlite', generation: current, snapshot: snapshotOf(current), count: Number(db.prepare('SELECT COUNT(*) AS count FROM facts').get().count), source };
        },
        close: async () => {
            if (!closed) {
                db.close();
                closed = true;
            }
        },
    };
}
