/** Read-only live view with incremental eligibility changes and deadline scheduling. */
import { stableKey } from './terms.mjs';
import { PriorityQueue } from './priority-queue.mjs';
export function createFreshnessView(state, controls, { clock = () => Date.now(), startedAt = clock() } = {}) {
    let rawRevision = -1, cursor = 0, lastTime = -Infinity, expirationRevision = 0;
    let deadlines = new PriorityQueue(compareDeadline);
    const visible = new Map(), journal = [], scheduled = new Map();
    const metrics = { initializations: 0, examined: 0, expirations: 0, synchronizations: 0 };
    function compareDeadline(a, b) { return a.at - b.at || Number(a.expire) - Number(b.expire); }
    function fromSource(record, source, seen = new Set()) {
        if (!record || seen.has(record.id))
            return false;
        seen.add(record.id);
        if (record.mode === 'derived' && record.support.length)
            return record.support.every(id => fromSource(state.getRecord(id), source, new Set(seen)));
        return record.source === source;
    }
    function eligibleAt(record, concept, query, now, seen = new Set()) {
        if (!record?.active || seen.has(record.id))
            return false;
        seen.add(record.id);
        const age = controls.get('knowledge.max-age', concept, query), after = controls.get('knowledge.observed-after', concept, query);
        const current = controls.get('knowledge.freshness', concept, query) === 'current-run', source = controls.get('knowledge.source', concept, query), time = record.observedAt;
        if (time !== null && time > now)
            return false;
        if ((age !== null || after !== null || current) && (time === null || age !== null && now - time > age || after !== null && time < after || current && time < startedAt))
            return false;
        if (record.mode === 'derived' && record.support.length) {
            for (const id of record.support) {
                const support = state.getRecord(id);
                if (!support?.active || record.source === 'inference' && !eligibleAt(support, support.fact.concept, undefined, now, new Set(seen)))
                    return false;
            }
            if (source !== null && !fromSource(record, source))
                return false;
        }
        else if (source !== null && record.source !== source)
            return false;
        return true;
    }
    const eligible = (record, concept = record?.fact?.concept, query) => eligibleAt(record, concept, query, clock());
    function schedule(record, now) {
        if (!record?.active || record.observedAt === null) {
            if (record)
                scheduled.delete(record.id);
            return;
        }
        if (scheduled.get(record.id) === record)
            return;
        scheduled.set(record.id, record);
        const age = controls.get('knowledge.max-age', record.fact.concept);
        if (record.observedAt > now)
            deadlines.push({ id: record.id, record, at: record.observedAt, expire: false });
        if (age !== null && record.observedAt + age >= now)
            deadlines.push({ id: record.id, record, at: record.observedAt + age, expire: true });
    }
    function sync() {
        const now = clock();
        metrics.synchronizations++;
        const affected = new Set();
        let reset = rawRevision < 0 || now < lastTime;
        if (!reset && rawRevision !== state.revision) {
            const delta = state.changesSince(rawRevision);
            reset = delta.reset;
            if (!reset)
                for (const record of [...delta.added, ...delta.updated, ...delta.removed])
                    affected.add(record.id);
        }
        if (reset) {
            metrics.initializations++;
            deadlines = new PriorityQueue(compareDeadline);
            scheduled.clear();
            for (const id of visible.keys())
                affected.add(id);
            for (const record of state.active())
                affected.add(record.id);
        }
        let expired = false;
        while (deadlines.size) {
            const item = deadlines.peek();
            if (item.at > now || item.expire && item.at === now)
                break;
            deadlines.pop();
            if (scheduled.get(item.id) !== item.record || state.getRecord(item.id) !== item.record)
                continue;
            affected.add(item.id);
            expired = true;
            metrics.expirations++;
        }
        if (expired || now < lastTime)
            expirationRevision++;
        // Eligibility depends on the entire support chain, even if timestamps are unchanged.
        for (const id of affected)
            for (const child of state.dependentIds(id))
                affected.add(child);
        const delta = { added: [], removed: [], updated: [] };
        for (const id of affected) {
            metrics.examined++;
            const record = state.getRecord(id), old = visible.get(id);
            schedule(record, now);
            const ok = eligibleAt(record, record?.fact?.concept, undefined, now);
            if (ok) {
                visible.set(id, record);
                if (!old)
                    delta.added.push(record);
                else if (old !== record)
                    delta.updated.push(record);
            }
            else if (old) {
                visible.delete(id);
                delta.removed.push(old);
            }
        }
        rawRevision = state.revision;
        lastTime = now;
        if (reset || delta.added.length || delta.removed.length || delta.updated.length)
            journal.push({ revision: ++cursor, ...delta });
        return { cursor, expirationRevision };
    }
    function inferenceChangesSince(since) {
        sync();
        const added = new Map(), removed = new Map(), updated = new Map();
        let lo = 0, hi = journal.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (journal[mid].revision <= since)
                lo = mid + 1;
            else
                hi = mid;
        }
        for (let i = lo; i < journal.length; i++) {
            const event = journal[i];
            for (const r of event.removed) {
                removed.set(r.id, r);
                added.delete(r.id);
                updated.delete(r.id);
            }
            for (const r of event.added) {
                added.set(r.id, r);
                removed.delete(r.id);
            }
            for (const r of event.updated)
                updated.set(r.id, r);
        }
        return { revision: cursor, reset: false, added: [...added.values()], removed: [...removed.values()], updated: [...updated.values()] };
    }
    const active = () => state.active().filter(record => eligible(record));
    const candidates = pattern => state.candidates(pattern).filter(record => eligible(record, pattern?.concept ?? record.fact.concept));
    const snapshot = () => { const value = state.exportSnapshot(); for (const record of value.records)
        if (record.active && !eligible(record))
            record.active = false; return value; };
    return { ...state, get revision() { return state.revision; }, active, candidates, rawCandidates: state.candidates, eligible, sync, inferenceChangesSince,
        get inferenceRevision() { return sync().cursor; },
        freshnessMetrics: () => ({ ...metrics, pendingDeadlines: deadlines.size, visible: visible.size }),
        findExact: fact => { const record = state.findExact(fact); return eligible(record) ? record : null; },
        getByIdentity: fact => { const record = state.getByIdentity(fact); return eligible(record) ? record : null; },
        exportSnapshot: snapshot, snapshot,
        changesSince: revision => { const delta = state.changesSince(revision); return { ...delta, added: delta.added.filter(record => eligible(record)), updated: delta.updated.filter(record => eligible(record)) }; },
        fingerprint: () => stableKey(active().map(record => stableKey(record.fact)).sort()),
        evidenceFingerprint: () => String(sync().cursor),
    };
}
