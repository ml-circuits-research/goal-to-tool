/** Bounded retrieval from one indexed fact-store snapshot, followed by neural ranking.
 * The mapper supplies domain semantics. Neither a rank nor an exhausted selector is a proof.
 * Portable to Node and browsers; the store is the only I/O dependency.
 */
import { encodeStorePacket, decodeStorePacket } from './fact-store.mjs';
import { normalizeFact, validateFact } from '../lib/contracts.mjs';
import { stableKey, isGround, isRef, matchRecord } from '../lib/terms.mjs';
import { withDeadline, throwIfAborted } from '../lib/deadline.mjs';
import { assertRankingInput } from '../lib/intuition/features.mjs';
import { loadModel, rankCandidates } from '../lib/intuition/model.mjs';

export const relevanceBudgetDefaults = Object.freeze({
    maxPages: 8, maxExamined: 4096, maxReturned: 1024,
    maxRecords: 1024, maxCandidates: 512, pageSize: 128, pageExamined: 512,
    maxMillis: 200, maxRecordBytes: 65536, maxPoolBytes: 4194304,
    maxCheckpointBytes: 16777216,
});
const caps = Object.freeze({
    maxPages: 10000, maxExamined: 1000000, maxReturned: 1000000,
    maxRecords: 10000, maxCandidates: 10000, pageSize: 10000, pageExamined: 1000000,
    maxMillis: 2147483647, maxRecordBytes: 1048576, maxPoolBytes: 16777216,
    maxCheckpointBytes: 33554432,
});
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));
const clone = value => structuredClone(value);
const encoder = new TextEncoder();
const bytes = text => encoder.encode(text).byteLength;
const number = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const fail = (code, message) => { const error = new TypeError(message); error.code = code; throw error; };

/** Bound depth/shape before canonicalization, conversion or feature construction. */
function finiteValue(value, label, { maxDepth = 16, maxNodes = 16384 } = {}) {
    const ancestors = new Set(); let nodes = 0;
    function visit(item, depth) {
        if (++nodes > maxNodes || depth > maxDepth) fail('relevance_value_bound', label + ' exceeds the structural bound');
        if (item === null || typeof item === 'string' || typeof item === 'boolean' || typeof item === 'number' && Number.isFinite(item)) return;
        if ((!Array.isArray(item) && !plain(item)) || ancestors.has(item)) fail('relevance_invalid_value', label + ' must contain finite, acyclic data');
        ancestors.add(item);
        for (const child of Object.values(item)) visit(child, depth + 1);
        ancestors.delete(item);
    }
    visit(value, 0);
}

function budgetsOf(input = {}) {
    if (!plain(input)) fail('relevance_invalid_budget', 'Budgets must be a record');
    for (const key of Object.keys(input)) if (!Object.hasOwn(caps, key)) fail('relevance_invalid_budget', 'Unknown relevance budget: ' + key);
    const value = { ...relevanceBudgetDefaults, ...input };
    for (const [key, bound] of Object.entries(value)) if (!number(bound, 1, caps[key])) fail('relevance_invalid_budget', key + ' is outside its supported bound');
    if (value.maxCandidates > value.maxRecords) fail('relevance_invalid_budget', 'maxCandidates cannot exceed maxRecords');
    return value;
}

function checkedSelectors(selectors, catalog) {
    if (!Array.isArray(selectors) || selectors.length < 1 || selectors.length > 128) fail('relevance_invalid_selector', 'Provide 1..128 indexed selectors');
    const ids = new Set(), patterns = new Set();
    return selectors.map(selector => {
        if (!plain(selector) || typeof selector.id !== 'string' || !selector.id || selector.id.length > 256 || ids.has(selector.id) || !plain(selector.pattern))
            fail('relevance_invalid_selector', 'Each selector requires a unique ID and a fact pattern');
        finiteValue(selector.pattern, 'Selector', { maxNodes: 1024 });
        if (bytes(stableKey(selector.pattern)) > 65536) fail('relevance_invalid_selector', 'Selector is too large');
        const pattern = normalizeFact(selector.pattern);
        if (!isGround(pattern) || Object.values(pattern).some(isRef)) fail('relevance_invalid_selector', 'Selectors must bind a concept and contain only ground role values');
        if (catalog) validateFact(pattern, catalog, { partial: true });
        const key = stableKey(pattern);
        if (patterns.has(key)) fail('relevance_invalid_selector', 'Duplicate selector pattern');
        ids.add(selector.id); patterns.add(key);
        return { id: selector.id, pattern };
    });
}

async function digest(text) {
    if (!globalThis.crypto?.subtle) fail('relevance_crypto_unavailable', 'Web Crypto SHA-256 is required for continuation binding');
    const value = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(text));
    return Array.from(new Uint8Array(value), item => item.toString(16).padStart(2, '0')).join('');
}

function identityFor(record, catalog) {
    const definition = catalog?.facts.get(record.fact.concept);
    return definition && definition.mode !== 'receipt' && definition.keys.length ?
        stableKey([record.fact.concept, ...definition.keys.map(key => record.fact[key])]) : stableKey(record.fact);
}

function checkRecord(row, pattern, catalog, maxRecordBytes) {
    if (!plain(row) || typeof row.id !== 'string' || !row.id || !plain(row.fact) || typeof row.source !== 'string' || !row.source.trim() ||
        !(row.observedAt === null || Number.isFinite(row.observedAt) && row.observedAt >= 0))
        fail('relevance_store_protocol', 'A fact-store record requires ID, fact, source and observation time');
    finiteValue(row, 'Fact-store record');
    if (bytes(stableKey(row)) > maxRecordBytes) fail('relevance_record_too_large', 'A returned record exceeds maxRecordBytes');
    const record = { id: row.id, fact: normalizeFact(row.fact), source: row.source, observedAt: row.observedAt };
    if (!isGround(record.fact) || Object.values(record.fact).some(isRef)) fail('relevance_store_protocol', 'A fact-store returned a nonground fact');
    if (catalog) validateFact(record.fact, catalog);
    if (!matchRecord(pattern, record.fact, new Map())) fail('relevance_store_protocol', 'A returned fact does not match its indexed selector');
    return record;
}

function checkPage(page, previous, snapshot, limit, maxExamined) {
    if (!plain(page) || !Array.isArray(page.records) || page.records.length > limit ||
        !number(page.examined, page.records.length, maxExamined) || typeof page.complete !== 'boolean' ||
        typeof page.snapshot !== 'string' || !page.snapshot || !Object.hasOwn(page, 'nextCursor'))
        fail('relevance_store_protocol', 'Malformed or over-budget fact-store page');
    if (snapshot !== null && page.snapshot !== snapshot) fail('relevance_snapshot_mismatch', 'A fact-store returned a different snapshot');
    if (page.complete ? page.nextCursor !== null : typeof page.nextCursor !== 'string' || !page.nextCursor || page.nextCursor === previous)
        fail('relevance_cursor_invalid', 'Incomplete pages must advance a cursor; complete pages must close it');
    if (Object.hasOwn(page, 'cursor') && page.cursor !== page.nextCursor) fail('relevance_cursor_invalid', 'Store cursor aliases disagree');
}

/**
 * toCandidate(record, {goal}) returns {id?,concept,roles,...} or null to exclude a
 * known unsupported record. It is synchronous, deterministic, and versioned by mapperId.
 * Without a catalog, deduplication uses full fact content; with one, state keys apply.
 */
export function createStoreRelevanceRetriever({ store, model, toCandidate, mapperId, catalog,
    clock = () => globalThis.performance.now() } = {}) {
    if (typeof store?.query !== 'function' || typeof toCandidate !== 'function' || typeof mapperId !== 'string' || !mapperId || typeof clock !== 'function')
        fail('relevance_invalid_adapter', 'Provide an indexed store, a fact mapper, a versioned mapperId and a clock');
    if (typeof model?.source !== 'string') fail('relevance_invalid_model', 'Provide a model loaded from its SOP source');
    // Own a copy of the trained weights, so later host mutations cannot change a checkpoint's model.
    const rankingModel = loadModel(model.source);
    const schemaIdentity = catalog ? stableKey([...catalog.facts].map(([name, spec]) => [name, spec.mode, spec.keys, spec.slots])) : 'structural-fact-identity';
    let modelDigest, lastClock = -Infinity;
    const readClock = () => {
        const now = clock();
        if (!Number.isFinite(now) || now < 0 || now < lastClock) fail('relevance_invalid_clock', 'Retrieval clock must be finite, nonnegative and monotonic');
        lastClock = now; return now;
    };

    function mappedCandidate(record, goal) {
        const result = toCandidate(clone(record), { goal: clone(goal) });
        if (result === null) return null;
        if (!plain(result) || typeof result.then === 'function') fail('relevance_mapping_error', 'The fact mapper must synchronously return a candidate record or null');
        const candidate = { ...clone(result), id: result.id ?? record.id };
        finiteValue(candidate, 'Mapped candidate', { maxDepth: 8, maxNodes: 4096 });
        assertRankingInput(goal, [candidate]);
        return candidate;
    }

    function checkState(state, binding, selectors, goal, budget) {
        if (!plain(state) || state.format !== 1 || state.binding !== binding || !Array.isArray(state.selectors) || !Array.isArray(state.entries) ||
            state.selectors.length !== selectors.length || !number(state.nextSelector, 0, selectors.length - 1) ||
            !(state.snapshot === null || typeof state.snapshot === 'string' && state.snapshot) || state.entries.length > budget.maxRecords)
            fail('relevance_continuation_mismatch', 'Continuation does not match this goal, selectors, mapper, schema or model');
        const ids = new Set(), candidates = new Set(), rowIds = new Map();
        for (let index = 0; index < selectors.length; index++) {
            const saved = state.selectors[index];
            if (!plain(saved) || saved.id !== selectors[index].id || stableKey(saved.pattern) !== stableKey(selectors[index].pattern) || typeof saved.complete !== 'boolean' ||
                !['pages', 'examined', 'returned'].every(key => number(saved[key], 0, Number.MAX_SAFE_INTEGER)) ||
                !(saved.cursor === null || typeof saved.cursor === 'string' && saved.cursor) || saved.complete && saved.cursor !== null ||
                saved.pages === 0 && (saved.cursor !== null || saved.complete || saved.examined || saved.returned) || saved.pages > 0 && !saved.complete && saved.cursor === null)
                fail('relevance_continuation_invalid', 'Invalid selector checkpoint');
        }
        if (state.snapshot === null && (state.entries.length || state.selectors.some(item => item.pages))) fail('relevance_continuation_invalid', 'A populated checkpoint requires a snapshot');
        for (const entry of state.entries) {
            if (!plain(entry) || !Array.isArray(entry.selectors) || !entry.selectors.length || new Set(entry.selectors).size !== entry.selectors.length ||
                entry.selectors.some(id => !selectors.some(selector => selector.id === id))) fail('relevance_continuation_invalid', 'Invalid retained record provenance');
            let record;
            for (const id of entry.selectors) record = checkRecord(entry.record, selectors.find(selector => selector.id === id).pattern, catalog, budget.maxRecordBytes);
            const identity = identityFor(record, catalog);
            if (identity !== entry.identity || ids.has(identity)) fail('relevance_continuation_invalid', 'Duplicate or invalid fact identity in checkpoint');
            ids.add(identity);
            if (rowIds.has(record.id)) fail('relevance_continuation_invalid', 'Duplicate store ID in checkpoint');
            rowIds.set(record.id, identity);
            const expected = mappedCandidate(record, goal);
            if (stableKey(expected) !== stableKey(entry.candidate)) fail('relevance_continuation_invalid', 'A checkpoint candidate disagrees with its fact mapper');
            if (expected !== null) {
                if (candidates.has(expected.id)) fail('relevance_continuation_invalid', 'Candidate ID collision in checkpoint');
                candidates.add(expected.id);
            }
        }
        if (candidates.size > budget.maxCandidates || bytes(stableKey(state.entries)) > budget.maxPoolBytes)
            fail('relevance_continuation_budget', 'The retained pool exceeds the supplied cumulative budget');
        return state;
    }

    async function retrieve({ goal, selectors: inputSelectors, budgets, rankLimit = 32, continuationText, signal } = {}) {
        const budget = budgetsOf(budgets), started = readClock();
        throwIfAborted(signal);
        if (!plain(goal)) fail('relevance_invalid_goal', 'Relevance requires a goal record');
        finiteValue(goal, 'Goal', { maxDepth: 8, maxNodes: 4096 });
        if (bytes(stableKey(goal)) > 65536) fail('relevance_invalid_goal', 'Goal is too large');
        if (!number(rankLimit, 0, 10000)) fail('relevance_invalid_budget', 'rankLimit must be 0..10000');
        const selectors = checkedSelectors(inputSelectors, catalog), ownedGoal = clone(goal);
        modelDigest ??= await digest(rankingModel.source);
        const binding = await digest(stableKey({ goal: ownedGoal, selectors, mapperId, schemaIdentity, model: modelDigest }));
        let state;
        if (continuationText !== undefined && continuationText !== null) {
            if (typeof continuationText !== 'string' || bytes(continuationText) > budget.maxCheckpointBytes) fail('relevance_continuation_budget', 'Continuation exceeds maxCheckpointBytes');
            state = checkState(decodeStorePacket(continuationText, { operation: 'relevance-continuation', status: 'ok' }).payload, binding, selectors, ownedGoal, budget);
        } else state = { format: 1, binding, snapshot: null, nextSelector: 0,
            selectors: selectors.map(selector => ({ ...selector, cursor: null, complete: false, pages: 0, examined: 0, returned: 0 })), entries: [] };

        const accounting = { pages: 0, reportedPages: 0, examined: 0, returned: 0, unreportedExaminedUpperBound: 0, unreportedReturnedUpperBound: 0,
            duplicates: 0, excluded: 0, queryMilliseconds: 0, conversionMilliseconds: 0, rankingMilliseconds: 0, checkpointMilliseconds: 0 };
        let reason = null, snapshotValidated = false, rankingComplete = false;
        const visitedCursors = new Map(state.selectors.map(selector => [selector.id, new Set(selector.cursor === null ? [] : [selector.cursor])]));
        const elapsed = () => Math.max(0, readClock() - started);
        const candidateCount = () => state.entries.reduce((count, entry) => count + (entry.candidate !== null ? 1 : 0), 0);
        const unfinished = () => state.selectors.some(selector => !selector.complete);
        while (unfinished()) {
            throwIfAborted(signal);
            if (elapsed() >= budget.maxMillis) { reason = 'time_budget'; break; }
            if (accounting.pages >= budget.maxPages) { reason = 'page_budget'; break; }
            if (accounting.examined >= budget.maxExamined) { reason = 'examined_budget'; break; }
            if (accounting.returned >= budget.maxReturned) { reason = 'returned_budget'; break; }
            if (state.entries.length >= budget.maxRecords) { reason = 'record_budget'; break; }
            if (candidateCount() >= budget.maxCandidates) { reason = 'candidate_budget'; break; }
            let index = state.nextSelector;
            while (state.selectors[index].complete) index = (index + 1) % state.selectors.length;
            const selector = state.selectors[index];
            const limit = Math.min(budget.pageSize, budget.maxReturned - accounting.returned, budget.maxRecords - state.entries.length, budget.maxCandidates - candidateCount());
            const examinedLimit = Math.min(budget.pageExamined, budget.maxExamined - accounting.examined);
            let page;
            const queryStarted = readClock();
            accounting.pages++;
            try {
                page = await withDeadline(localSignal => store.query(clone(selector.pattern), {
                    limit, maxExamined: examinedLimit, cursor: selector.cursor, snapshot: state.snapshot, signal: localSignal,
                }), { timeoutMs: Math.max(1, Math.ceil(budget.maxMillis - elapsed())), signal, label: 'Relevance fact-store page' });
            } catch (error) {
                accounting.queryMilliseconds += Math.max(0, readClock() - queryStarted);
                if (error.code === 'operation_timeout') {
                    accounting.unreportedExaminedUpperBound = examinedLimit;
                    accounting.unreportedReturnedUpperBound = limit;
                    reason = 'time_budget'; break;
                }
                throw error;
            }
            accounting.queryMilliseconds += Math.max(0, readClock() - queryStarted);
            checkPage(page, selector.cursor, state.snapshot, limit, examinedLimit);
            if (page.nextCursor !== null && visitedCursors.get(selector.id).has(page.nextCursor)) fail('relevance_cursor_invalid', 'A cursor cycled within this retrieval window');
            if (page.nextCursor !== null) visitedCursors.get(selector.id).add(page.nextCursor);
            accounting.reportedPages++;
            accounting.examined += page.examined;
            accounting.returned += page.records.length;
            snapshotValidated = true;
            // Even a page rolled back for local memory/time limits pins the observed snapshot.
            state.snapshot = page.snapshot;
            const conversionStarted = readClock(), staged = clone(state.entries), identities = new Map(staged.map(entry => [entry.identity, entry])),
                rowIds = new Map(staged.map(entry => [entry.record.id, entry.identity])), candidateIds = new Set(staged.filter(entry => entry.candidate).map(entry => entry.candidate.id));
            let poolFits = true, duplicates = 0, excluded = 0;
            for (const raw of page.records) {
                if (elapsed() >= budget.maxMillis) { reason = 'time_budget'; poolFits = false; break; }
                const record = checkRecord(raw, selector.pattern, catalog, budget.maxRecordBytes), identity = identityFor(record, catalog), prior = identities.get(identity);
                if (rowIds.has(record.id) && rowIds.get(record.id) !== identity) fail('relevance_identity_conflict', 'One store ID changed its fact identity within a snapshot');
                if (prior) {
                    if (stableKey(prior.record.fact) !== stableKey(record.fact)) fail('relevance_identity_conflict', 'One fact identity has conflicting values within a snapshot');
                    if (!prior.selectors.includes(selector.id)) prior.selectors.push(selector.id);
                    rowIds.set(record.id, identity); duplicates++;
                    continue;
                }
                const candidate = mappedCandidate(record, ownedGoal);
                if (candidate !== null && candidateIds.has(candidate.id)) fail('relevance_candidate_collision', 'Distinct facts mapped to the same candidate ID');
                if (candidate !== null) candidateIds.add(candidate.id); else excluded++;
                const entry = { identity, record, candidate, selectors: [selector.id] };
                staged.push(entry); identities.set(identity, entry); rowIds.set(record.id, identity);
            }
            if (poolFits && bytes(stableKey(staged)) > budget.maxPoolBytes) { reason = 'pool_byte_budget'; poolFits = false; }
            accounting.conversionMilliseconds += Math.max(0, readClock() - conversionStarted);
            // A page commits atomically. Its cursor never skips a tail discarded by a local budget.
            if (!poolFits) break;
            state.snapshot = page.snapshot;
            state.entries = staged;
            selector.cursor = page.nextCursor; selector.complete = page.complete;
            selector.pages++; selector.examined += page.examined; selector.returned += page.records.length;
            state.nextSelector = (index + 1) % state.selectors.length;
            accounting.duplicates += duplicates; accounting.excluded += excluded;
        }

        throwIfAborted(signal);
        const pool = state.entries.filter(entry => entry.candidate !== null);
        let ranked = [];
        if (reason !== 'time_budget' && elapsed() < budget.maxMillis) {
            const rankingStarted = readClock();
            const result = rankCandidates({ goal: ownedGoal, candidates: pool.map(entry => entry.candidate), model: rankingModel, limit: rankLimit });
            const byCandidate = new Map(pool.map(entry => [entry.candidate.id, entry]));
            ranked = result.candidates.map(item => ({ ...item, record: clone(byCandidate.get(item.candidate.id).record), identity: byCandidate.get(item.candidate.id).identity,
                selectors: [...byCandidate.get(item.candidate.id).selectors] }));
            accounting.rankingMilliseconds = Math.max(0, readClock() - rankingStarted);
            rankingComplete = true;
        } else reason ??= 'time_budget';

        const checkpointStarted = readClock();
        let next = encodeStorePacket('relevance-continuation', state, 'ok');
        let resumable = true;
        if (bytes(next) > budget.maxCheckpointBytes) { next = null; resumable = false; reason ??= 'checkpoint_byte_budget'; }
        accounting.checkpointMilliseconds = Math.max(0, readClock() - checkpointStarted);
        accounting.milliseconds = elapsed();
        if (accounting.milliseconds > budget.maxMillis) reason ??= 'time_budget';
        const selectorsComplete = !unfinished();
        return {
            status: reason || !selectorsComplete || !rankingComplete ? 'partial' : 'ok', complete: false,
            scope: 'bounded-indexed-selector-pool', modelId: rankingModel.id, mapperId, snapshot: state.snapshot,
            candidates: clone(ranked), records: ranked.map(item => clone(item.record)),
            coverage: {
                globalComplete: false, selectorsComplete, rankingComplete, returnedAllCandidates: rankingComplete && rankLimit >= pool.length,
                snapshotValidated, retainedRecords: state.entries.length, retainedCandidates: pool.length,
                excludedRecords: state.entries.length - pool.length, poolBytes: bytes(stableKey(state.entries)),
                selectors: clone(state.selectors),
            },
            accounting, budgets: budget, stopReason: reason, resumable, continuationText: next,
            widening: [
                ...(!resumable ? [{ kind: 'restart-with-larger-checkpoint-budget', requires: 'No continuation was exported. Raise maxCheckpointBytes and restart acquisition.' }] : []),
                ...(!selectorsComplete && resumable ? [{ kind: 'continue-selectors', reason: reason ?? 'unfinished-selectors', requires: 'Retain this snapshot and raise the exhausted budget; reduce pageSize if one page exceeds the pool byte budget.' }] : []),
                ...(rankLimit < pool.length ? [{ kind: 'increase-rank-limit', available: pool.length, requires: 'Use the same retained pool and independently check the proposed proof or plan.' }] : []),
                { kind: 'add-symbolic-selectors', requires: 'Derive new concept/role anchors from missing premises; start a new retrieval with an expanded selector set.' },
            ],
            summary: 'The retriever retained ' + pool.length + ' candidates from ' + state.entries.length + ' distinct facts. ' +
                (selectorsComplete ? 'The specified selectors ended at one snapshot. ' : 'The specified selectors are not exhausted. ') +
                (rankingComplete ? 'The returned ranks compare the retained candidates. ' : 'Ranking did not finish within the budget. ') +
                'The result does not establish global coverage or prove the goal.',
        };
    }

    return Object.freeze({
        retrieve,
        async retrieveText(text, { signal } = {}) {
            if (typeof text !== 'string' || bytes(text) > caps.maxCheckpointBytes + 1048576) fail('relevance_request_budget', 'Relevance request exceeds the SOP request bound');
            const packet = decodeStorePacket(text, { operation: 'relevance-query', status: 'request' });
            if (!plain(packet.payload)) fail('relevance_invalid_request', 'A relevance-query packet requires a record payload');
            return encodeStorePacket('relevance-query', await retrieve({ ...packet.payload, signal }), 'ok');
        },
    });
}
