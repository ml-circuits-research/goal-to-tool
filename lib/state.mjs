/** Indexed confirmed beliefs, atomic replacement, support invalidation and restorable metadata. */
import { normalizeFact, validateFact } from './contracts.mjs';
import { stableKey, matchRecord, isGround } from './terms.mjs';
import { OverlayMap, OverlaySet } from './persistent-index.mjs';
const copy = value => structuredClone(value);
// Owned records are immutable; replacement preserves references held by readers.
function freezeTree(value) { if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value))
        freezeTree(child);
    Object.freeze(value);
} return value; }
const validTime = value => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
export function createBeliefState(catalog, initial = [], options = {}) {
    const clock = options.clock ?? (() => Date.now());
    if (typeof clock !== 'function')
        throw new TypeError('Belief clock must be a function');
    const base = options.base;
    let sealed = false;
    let serial = base?.serial ?? 0, revision = base?.revision ?? 0;
    const map = parent => parent ? new OverlayMap(parent) : new Map();
    const records = [], byId = map(base?.byId), activeIds = base ? new OverlaySet(base.activeIds) : new Set(), byConcept = map(base?.byConcept), byRole = map(base?.byRole), byIdentity = map(base?.byIdentity), byFact = map(base?.byFact), dependents = map(base?.dependents), journal = [];
    const owned = new WeakSet();
    const historyIds = () => base ? [...base.historyIds(), ...records] : records;
    const historyLength = () => (base?.historyLength() ?? 0) + records.length;
    const counters = { candidateCalls: 0, indexLookups: 0, candidateScans: 0, fullScans: 0, activeReads: 0, activeRows: 0, snapshotRows: 0 };
    const keyOf = f => { const s = catalog.facts.get(f.concept); return s.keys.length ? stableKey([f.concept, ...s.keys.map(k => f[k])]) : stableKey(f); };
    function writableBucket(map, key) { let set = map.get(key); if (!set) {
        set = new Set();
        owned.add(set);
        map.set(key, set);
    }
    else if (base && !owned.has(set)) {
        set = new OverlaySet(set);
        owned.add(set);
        map.set(key, set);
    } return set; }
    const addTo = (map, key, id) => writableBucket(map, key).add(id);
    const removeFrom = (map, key, id) => { if (!map.has(key))
        return; const set = writableBucket(map, key); set.delete(id); if (!set.size)
        map.delete(key); };
    function index(record, add) {
        const action = add ? addTo : removeFrom, method = add ? 'add' : 'delete', fact = record.fact;
        activeIds[method](record.id);
        action(byConcept, fact.concept, record.id);
        for (const [role, value] of Object.entries(fact)) {
            let map = byRole.get(role);
            if (!map && add) {
                map = new Map();
                owned.add(map);
                byRole.set(role, map);
            }
            else if (map && base && !owned.has(map)) {
                map = new OverlayMap(map);
                owned.add(map);
                byRole.set(role, map);
            }
            if (map)
                action(map, stableKey(value), record.id);
        }
        const identity = keyOf(fact), exact = stableKey(fact);
        if (add) {
            byFact.set(exact, record.id);
            if (record.mode !== 'receipt')
                byIdentity.set(identity, record.id);
        }
        else {
            if (byFact.get(exact) === record.id)
                byFact.delete(exact);
            if (byIdentity.get(identity) === record.id)
                byIdentity.delete(identity);
        }
        for (const parent of record.support)
            action(dependents, parent, record.id);
    }
    function candidateIds(pattern, { count = true } = {}) {
        if (count)
            counters.candidateCalls++;
        if (options.indexed === false) {
            if (count)
                counters.fullScans++;
            return [...activeIds];
        }
        const buckets = [];
        if (typeof pattern?.concept === 'string') {
            if (count)
                counters.indexLookups++;
            buckets.push(byConcept.get(pattern.concept) ?? new Set());
            const definition = catalog.facts.get(pattern.concept);
            if (definition?.mode !== 'receipt' && definition?.keys.length && definition.keys.every(key => Object.hasOwn(pattern, key) && isGround(pattern[key]))) {
                if (count)
                    counters.indexLookups++;
                const found = byIdentity.get(keyOf(pattern));
                buckets.push(new Set(found ? [found] : []));
            }
        }
        if (options.indexed !== false)
            for (const [role, value] of Object.entries(pattern ?? {}))
                if (role !== 'concept' && isGround(value)) {
                    if (count)
                        counters.indexLookups++;
                    buckets.push(byRole.get(role)?.get(stableKey(value)) ?? new Set());
                }
        if (!buckets.length) {
            if (count)
                counters.fullScans++;
            return [...activeIds];
        }
        buckets.sort((a, b) => a.size - b.size);
        const [smallest, ...rest] = buckets;
        return [...smallest].filter(id => rest.every(set => set.has(id)));
    }
    const active = () => { counters.activeReads++; counters.activeRows += activeIds.size; return [...activeIds].map(id => byId.get(id)); };
    const candidates = pattern => { const ids = candidateIds(pattern); counters.candidateScans += ids.length; return ids.map(id => byId.get(id)); };
    const getRecord = id => byId.get(id) ?? null;
    const findExact = fact => { const id = byFact.get(stableKey(normalizeFact(fact))); return id ? getRecord(id) : null; };
    const getByIdentity = fact => { const id = byIdentity.get(keyOf(fact)); return id ? getRecord(id) : null; };
    function metadata(fact, settings, support) {
        const explicit = settings.metadataByFact?.get(stableKey(fact)) ?? {}, source = explicit.source ?? settings.source ?? 'observation';
        let observedAt = Object.hasOwn(explicit, 'observedAt') ? explicit.observedAt : Object.hasOwn(settings, 'observedAt') ? settings.observedAt : clock();
        if (source === 'inference' && !Object.hasOwn(explicit, 'observedAt') && !Object.hasOwn(settings, 'observedAt')) {
            const times = support.map(id => byId.get(id)?.observedAt ?? null);
            observedAt = times.length && times.every(time => time !== null) ? Math.min(...times) : null;
        }
        if (!validTime(observedAt) || typeof source !== 'string' || !source.trim())
            throw new TypeError('Invalid observation metadata');
        return { observedAt, source };
    }
    function integrate(facts, settings = {}) {
        if (sealed)
            throw new Error('Cannot mutate a belief state after forking it');
        const { support = [], supportByFact, invalidate = [], metadataByFact } = settings;
        if (!Array.isArray(facts) || !Array.isArray(support) || support.some(id => typeof id !== 'string'))
            throw new TypeError('Facts and support must be arrays');
        if (supportByFact !== undefined && !(supportByFact instanceof Map))
            throw new TypeError('supportByFact must be a map from normalized fact keys to support IDs');
        if (metadataByFact !== undefined && !(metadataByFact instanceof Map))
            throw new TypeError('metadataByFact must be a map');
        for (const [key, ids] of supportByFact ?? [])
            if (typeof key !== 'string' || !Array.isArray(ids) || ids.some(id => typeof id !== 'string'))
                throw new TypeError('Each supportByFact value must contain fact identity strings');
        const incoming = [...new Map(facts.map(normalizeFact).map(fact => [stableKey(fact), fact])).values()];
        incoming.forEach(fact => validateFact(fact, catalog));
        const batchKeys = new Map();
        for (const fact of incoming) {
            if (catalog.facts.get(fact.concept).mode === 'receipt')
                continue;
            const key = keyOf(fact), value = stableKey(fact);
            if (batchKeys.has(key) && batchKeys.get(key) !== value)
                throw new TypeError('Conflicting facts for one state identity in the same observation: ' + key);
            batchKeys.set(key, value);
        }
        const removed = new Set(), pending = [], refreshes = new Map();
        for (const pattern of invalidate)
            for (const id of candidateIds(pattern, { count: false })) {
                const record = byId.get(id);
                if (matchRecord(pattern, record.fact, new Map()))
                    removed.add(id);
            }
        for (const fact of incoming) {
            const prior = byIdentity.get(keyOf(fact));
            if (prior && stableKey(byId.get(prior).fact) !== stableKey(fact))
                removed.add(prior);
        }
        const queue = [...removed];
        for (let i = 0; i < queue.length; i++)
            for (const child of dependents.get(queue[i]) ?? [])
                if (!removed.has(child)) {
                    removed.add(child);
                    queue.push(child);
                }
        for (const fact of incoming) {
            const definition = catalog.facts.get(fact.concept), factSupport = definition.mode === 'derived' ? [...new Set(supportByFact?.get(stableKey(fact)) ?? support)] : [];
            const meta = metadata(fact, settings, factSupport), same = byFact.get(stableKey(fact));
            if (same && !removed.has(same)) {
                const current = byId.get(same);
                if (meta.source === 'inference' && definition.mode === 'derived') {
                    if (factSupport.some(id => !byId.get(id)?.active || removed.has(id)))
                        throw new TypeError('An inferred replacement proof needs active supports');
                    const descendants = new Set([same]), visit = [same];
                    for (let at = 0; at < visit.length; at++)
                        for (const child of dependents.get(visit[at]) ?? [])
                            if (!descendants.has(child)) {
                                descendants.add(child);
                                visit.push(child);
                            }
                    if (factSupport.some(id => descendants.has(id)))
                        throw new TypeError('An inferred replacement proof would create a support cycle');
                    if (stableKey(factSupport) !== stableKey(current.support) || meta.observedAt !== current.observedAt || meta.source !== current.source)
                        refreshes.set(same, { ...meta, support: factSupport });
                }
                else if (meta.observedAt !== current.observedAt || meta.source !== current.source)
                    refreshes.set(same, meta);
                continue;
            }
            pending.push({ fact, mode: definition.mode, support: factSupport, ...meta });
        }
        if (!removed.size && !pending.length && !refreshes.size)
            return { revision, added: [], removed: [], updated: [] };
        revision++;
        for (const id of removed) {
            const record = byId.get(id);
            index(record, false);
            byId.set(id, freezeTree({ ...record, active: false, removedRevision: revision }));
        }
        const added = [];
        for (const item of pending) {
            const alive = !item.support.some(id => removed.has(id)), record = { id: 'fact_' + (++serial), active: alive, revision, ...item, ...(!alive ? { removedRevision: revision } : {}) };
            freezeTree(record);
            records.push(record.id);
            byId.set(record.id, record);
            if (alive)
                index(record, true);
            else
                removed.add(record.id);
            added.push(record.id);
        }
        const updated = new Set();
        for (const [id, meta] of refreshes) {
            const record = byId.get(id);
            if (meta.support) {
                for (const parent of record.support)
                    removeFrom(dependents, parent, id);
                for (const parent of meta.support)
                    addTo(dependents, parent, id);
            }
            byId.set(id, freezeTree({ ...record, ...meta, observedRevision: revision }));
            updated.add(id);
        }
        const refreshQueue = [...updated];
        for (let i = 0; i < refreshQueue.length; i++)
            for (const child of dependents.get(refreshQueue[i]) ?? []) {
                const record = byId.get(child);
                if (!record?.active || record.mode !== 'derived' || record.source !== 'inference')
                    continue;
                const times = record.support.map(id => byId.get(id)?.observedAt ?? null), observedAt = times.length && times.every(time => time !== null) ? Math.min(...times) : null;
                if (observedAt !== record.observedAt) {
                    byId.set(child, freezeTree({ ...record, observedAt, observedRevision: revision }));
                    updated.add(child);
                    refreshQueue.push(child);
                }
            }
        const delta = { revision, added, removed: [...removed], updated: [...updated] };
        journal.push(delta);
        return copy(delta);
    }
    function exportSnapshot() { counters.snapshotRows += historyLength(); return { format: 3, serial, revision, records: copy(historyIds().map(id => byId.get(id))) }; }
    function changesSince(since) {
        if (!Number.isSafeInteger(since) || since < 0 || since > revision)
            throw new TypeError('Invalid change cursor');
        const changed = { added: new Set(), removed: new Set(), updated: new Set() };
        let lower = 0, upper = journal.length;
        while (lower < upper) {
            const middle = (lower + upper) >>> 1;
            if (journal[middle].revision <= since)
                lower = middle + 1;
            else
                upper = middle;
        }
        for (let index = lower; index < journal.length; index++) {
            const event = journal[index];
            for (const name of Object.keys(changed))
                for (const id of event[name] ?? [])
                    changed[name].add(id);
        }
        return { revision, reset: journal.length ? since < journal[0].revision - 1 : since < revision, added: [...changed.added].filter(id => byId.get(id)?.active).map(id => byId.get(id)), removed: [...changed.removed].map(id => byId.get(id)), updated: [...changed.updated].filter(id => byId.get(id)?.active).map(id => byId.get(id)) };
    }
    if (options.snapshot !== undefined) {
        if (initial.length)
            throw new TypeError('Snapshot restore cannot also supply initial facts');
        const snapshot = copy(options.snapshot);
        if (snapshot?.format !== 3 || !Number.isSafeInteger(snapshot.serial) || snapshot.serial < 0 || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 || !Array.isArray(snapshot.records))
            throw new TypeError('Invalid belief snapshot header');
        serial = snapshot.serial;
        revision = snapshot.revision;
        for (const row of snapshot.records) {
            const fact = normalizeFact(row.fact);
            validateFact(fact, catalog);
            if (!/^fact_[1-9]\d*$/.test(row.id ?? '') || Number(row.id.slice(5)) > serial || byId.has(row.id) || typeof row.active !== 'boolean' || row.mode !== catalog.facts.get(fact.concept).mode || !Array.isArray(row.support) || row.support.some(id => typeof id !== 'string') || !Number.isSafeInteger(row.revision) || row.revision < 1 || row.revision > revision || !validTime(row.observedAt) || typeof row.source !== 'string')
                throw new TypeError('Invalid belief snapshot record');
            const record = freezeTree({ ...row, fact });
            records.push(record.id);
            byId.set(record.id, record);
        }
        for (const recordId of records) {
            const row = byId.get(recordId);
            if (row.support.some(id => !byId.has(id)))
                throw new TypeError('Snapshot support refers to missing record');
            if (row.active) {
                if (row.mode === 'derived' && row.support.some(id => !byId.get(id).active))
                    throw new TypeError('Active derived snapshot fact has inactive support');
                if (byFact.has(stableKey(row.fact)) || (row.mode !== 'receipt' && byIdentity.has(keyOf(row.fact))))
                    throw new TypeError('Conflicting active snapshot identities');
                index(row, true);
            }
        }
    }
    else if (!base)
        integrate(initial, { observedAt: options.initialObservedAt ?? null, source: options.initialSource ?? 'context' });
    else if (initial.length)
        throw new TypeError('Fork must start without initial facts');
    function fork() { sealed = true; return createBeliefState(catalog, [], { clock, indexed: options.indexed, base: { serial, revision, byId, activeIds, byConcept, byRole, byIdentity, byFact, dependents, historyIds, historyLength } }); }
    return { active, candidates, integrate, fork, getRecord, findExact, getByIdentity, identityOf: keyOf, exportSnapshot, snapshot: exportSnapshot, changesSince, get revision() { return revision; }, history: () => historyIds().map(id => byId.get(id)), dependentIds: id => [...(dependents.get(id) ?? [])], activeCount: () => activeIds.size, fingerprint: () => stableKey([...new Set([...activeIds].map(id => stableKey(byId.get(id).fact)))].sort()), metrics: () => ({ ...counters, active: activeIds.size, history: historyLength(), roleIndexes: byRole.size, identities: byIdentity.size }), resetMetrics: () => { for (const key of Object.keys(counters))
            counters[key] = 0; } };
}
