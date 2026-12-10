/** Scope-bound, snapshot-consistent evidence that a query source has been exhausted. */
import { isVar, isData, isGround, subst, matchRecord, stableKey, data } from './terms.mjs';
import { normalizeFact } from './contracts.mjs';
import { assessTool } from './policy.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const searchSchemas = { 'tool.search': shape({ tool: 'ref', pattern: 'ref', source: 'string', cursor: 'string?', pageSize: 'string?', description: 'string?' }) };
const vars = (value, out = new Set()) => { if (isData(value))
    return out; if (isVar(value))
    out.add(value.$var);
else if (value && typeof value === 'object')
    Object.values(value).forEach(item => vars(item, out)); return out; };
const error = (status, message) => { const value = new Error(message); value.status = status; throw value; };
export function compileSearch(wires, { catalog, pattern }) {
    for (const wire of wires.filter(w => w.type === 'tool.search')) {
        const tool = catalog.toolById.get(wire.tool.$ref);
        if (!tool || tool.kind === 'write' || tool.search)
            throw Error('Search requires a unique pure/read tool contract');
        const scope = pattern(wire.pattern);
        if (typeof wire.source !== 'string' || !wire.source.trim())
            throw Error('Search source must be a stable nonempty identity');
        for (const name of vars(scope))
            if (!tool.params.some(p => p.variable === name))
                throw Error('Search scope can use only input parameters');
        const cursor = wire.cursor ? tool.params.find(p => p.name === wire.cursor) : null, pageSize = wire.pageSize ? tool.params.find(p => p.name === wire.pageSize) : null;
        if (wire.cursor && (!cursor || cursor.datatype !== 'string' || typeof cursor.default !== 'string'))
            throw Error('Search cursor needs an optional string input with explicit initial default');
        if (wire.pageSize && (!pageSize || pageSize.datatype !== 'integer' || !Number.isSafeInteger(pageSize.default) || pageSize.default < 1))
            throw Error('Search page size needs an optional positive integer input default');
        if (cursor && vars(scope).has(cursor.variable) || pageSize && vars(scope).has(pageSize.variable))
            throw Error('Cursor and page size cannot change the logical search scope');
        tool.search = { id: wire.id.$ref, pattern: scope, source: wire.source, cursor: wire.cursor ?? null, start: cursor?.default ?? 'start', pageSize: wire.pageSize ?? null };
    }
}
const keyOf = (source, scope) => stableKey([source, normalizeFact(scope)]);
const matches = (pattern, fact) => matchRecord(pattern, fact, new Map());
const covers = (scope, pattern) => Object.entries(scope).every(([role, value]) => Object.hasOwn(pattern, role) && stableKey(pattern[role]) === stableKey(value));
export function validateCoverage(observation, call, { now = Date.now() } = {}) {
    const page = observation.coverage, search = call.tool.search;
    if (!page) {
        if (search && call.tool.outcomes.get(observation.outcome)?.action === 'continue')
            throw Error('A search continuation must report its coverage');
        return null;
    }
    if (!search)
        throw Error('Tool has no declared search coverage capability');
    const scope = normalizeFact(subst(search.pattern, call.bindings)), cursor = search.cursor ? call.args[search.cursor] : search.start;
    if (!isGround(scope) || page.source !== search.source || stableKey(page.scope) !== stableKey(scope) || page.cursor !== cursor)
        throw Error('Search receipt does not match source, scope or requested cursor');
    if (!page.snapshot.length || page.nextCursor === cursor || !search.cursor && !page.complete)
        throw Error('Search pagination cannot make progress');
    if (page.count !== observation.facts.filter(fact => matches(scope, fact)).length)
        throw Error('Search page count does not match its facts');
    const observedAt = page.observedAt ?? now;
    if (!Number.isFinite(observedAt) || observedAt < 0 || observedAt > now)
        throw Error('Invalid or future search observation time');
    return { ...page, observedAt, explicitTime: page.observedAt !== undefined, start: search.start };
}
export function createCoverageLedger({ snapshot } = {}) {
    const entries = new Map(snapshot?.entries ?? []);
    let pages = snapshot?.pages ?? 0;
    const get = (source, scope) => entries.get(keyOf(source, scope));
    function accept(page, facts, state) {
        pages++;
        const key = keyOf(page.source, page.scope), previous = entries.get(key), start = page.start ?? 'start';
        const selected = facts.map(normalizeFact).filter(fact => matches(page.scope, fact)), oldFacts = () => state.candidates(page.scope).filter(record => record.source === page.source && matches(page.scope, record.fact));
        if (page.cursor !== start && (!previous || previous.snapshot !== page.snapshot)) {
            entries.delete(key);
            return { restart: true, invalidate: oldFacts().map(record => record.fact), source: page.source, observedAt: page.observedAt };
        }
        if (page.cursor !== start && !page.explicitTime && previous)
            page = { ...page, observedAt: previous.observedAt };
        let entry = page.cursor === start ? { source: page.source, scope: page.scope, snapshot: page.snapshot, authority: page.authority ?? 'tool', start, cursors: [], seen: [], identities: [], complete: false, nextCursor: start, observedAt: page.observedAt } : structuredClone(previous);
        if (entry.complete || entry.nextCursor !== page.cursor || entry.cursors.includes(page.cursor) || entry.observedAt !== page.observedAt)
            throw Error('Search pages are out of order or have inconsistent snapshot time');
        const identities = new Map(entry.identities ?? []);
        for (const fact of selected) {
            const identity = state.identityOf(fact), value = stableKey(fact);
            if (identities.has(identity) && identities.get(identity) !== value)
                throw Error('Conflicting fact identity across pages of one search snapshot');
            identities.set(identity, value);
        }
        entry.identities = [...identities];
        entry.cursors.push(page.cursor);
        entry.seen = [...new Set([...entry.seen, ...selected.map(stableKey)])];
        entry.complete = page.complete;
        entry.nextCursor = page.nextCursor;
        entries.set(key, entry);
        const invalidate = page.complete ? oldFacts().filter(record => !entry.seen.includes(stableKey(record.fact))).map(record => record.fact) : [];
        return { restart: false, invalidate, source: page.source, observedAt: page.observedAt };
    }
    function completed(pattern, controls, query, now, startedAt) {
        const source = controls.get('knowledge.source', pattern.concept, query), age = controls.get('knowledge.max-age', pattern.concept, query), after = controls.get('knowledge.observed-after', pattern.concept, query), fresh = controls.get('knowledge.freshness', pattern.concept, query) === 'current-run';
        return [...entries.values()].filter(entry => entry.complete && covers(entry.scope, pattern) && (source === null || entry.source === source) && entry.observedAt <= now && (age === null || now - entry.observedAt <= age) && (after === null || entry.observedAt >= after) && (!fresh || entry.observedAt >= startedAt));
    }
    function invalidateAffected(update, state, { except } = {}) {
        const keep = except ? keyOf(except.source, except.scope) : null, changed = [...new Set([...(update.added ?? []), ...(update.removed ?? [])])].map(id => state.getRecord(id)).filter(Boolean), invalidated = [];
        for (const [key, entry] of entries)
            if (key !== keep && changed.some(record => matches(entry.scope, record.fact))) {
                entries.delete(key);
                invalidated.push(key);
            }
        return invalidated;
    }
    return { get, accept, completed, invalidateAffected, exportSnapshot: () => ({ entries: [...entries], pages }), get pages() { return pages; } };
}
export function createQueryGuard({ catalog, state, controls, coverage, clock = () => Date.now(), startedAt = clock(), retrievalSeen = new Set() }) {
    return ({ wire, pattern, role, candidates, support }) => {
        const id = wire.id.$ref, selection = controls.get('query.selection', pattern.concept, id), requireComplete = controls.get('knowledge.coverage', pattern.concept, id) === 'complete';
        for (const [key, candidate] of candidates) {
            candidate.support = candidate.support.filter(fact => state.eligible(state.getRecord(fact), pattern.concept, id));
            if (!candidate.support.length)
                candidates.delete(key);
        }
        const derivedByRules = catalog.rules.some(rule => rule.head.concept === pattern.concept);
        const completed = coverage.completed(pattern, controls, id, clock(), startedAt).filter(entry => !derivedByRules || entry.authority === 'tool');
        if (requireComplete && completed.length) {
            const seen = new Set(completed.flatMap(entry => entry.seen));
            for (const [key, candidate] of candidates) {
                candidate.support = candidate.support.filter(id => seen.has(stableKey(state.getRecord(id)?.fact)));
                if (!candidate.support.length)
                    candidates.delete(key);
            }
        }
        if (requireComplete && !completed.length) {
            if (coverage.pages >= controls.get('retrieval.max-pages'))
                error('budget', 'Search page budget exhausted before complete coverage');
            const wantedSource = controls.get('knowledge.source', pattern.concept, id), options = [];
            for (const tool of catalog.tools) {
                if (!tool.search || wantedSource !== null && tool.search.source !== wantedSource)
                    continue;
                const env = new Map();
                if (!matchRecord(tool.search.pattern, pattern, env))
                    continue;
                const args = {};
                let valid = true;
                for (const param of tool.params) {
                    const value = subst({ $var: param.variable }, env);
                    if (!isVar(value))
                        args[param.name] = value;
                    else if (param.default !== undefined)
                        args[param.name] = param.default;
                    else if (param.required)
                        valid = false;
                }
                if (!valid)
                    continue;
                const scope = normalizeFact(subst(tool.search.pattern, new Map(tool.params.filter(p => Object.hasOwn(args, p.name)).map(p => [p.variable, args[p.name]]))));
                if (!isGround(scope))
                    continue;
                const entry = coverage.get(tool.search.source, scope);
                if (tool.search.cursor)
                    args[tool.search.cursor] = entry && !entry.complete ? entry.nextCursor : tool.search.start;
                if (tool.search.pageSize)
                    args[tool.search.pageSize] = controls.get('retrieval.page-size');
                const policy = assessTool(tool, args, state, catalog, 'query');
                if (policy.allowed)
                    options.push({ tool, args, scope, cost: policy.cost });
            }
            options.sort((a, b) => a.cost - b.cost || a.tool.id.localeCompare(b.tool.id));
            if (options.length)
                return { ready: false, goal: { ...pattern, [role]: { $var: 'query_' + id } }, support, reason: 'complete_query', query: id, search: options[0] };
            const signature = stableKey(pattern);
            if (controls.get('knowledge.store') === 'external' && !retrievalSeen.has(signature))
                return { ready: false, goal: { ...pattern, [role]: { $var: 'query_' + id } }, pattern, support, reason: 'retrieve_query', query: id };
            error('needs_coverage', 'No admissible tool or source can certify complete coverage for query @' + id);
        }
        if (!candidates.size) {
            if (requireComplete) {
                const seen = new Set(completed.flatMap(entry => entry.seen));
                if ((state.rawCandidates ?? state.candidates)(pattern).some(record => record.active && seen.has(stableKey(record.fact)) && matches(pattern, record.fact) && !state.eligible(record, pattern.concept, id)))
                    error('needs_observation', 'Matching source records exist but do not satisfy the requested evidence freshness or origin');
                if (selection === 'all')
                    return { ready: true, value: data([]), support };
                error('not_found', 'The complete source has no matching value for query @' + id);
            }
            return undefined;
        }
        const ordered = [...candidates.values()].sort((a, b) => stableKey(a.value).localeCompare(stableKey(b.value)));
        if (selection === 'first')
            return { ready: true, value: ordered[0].value, support: [...support, ...ordered[0].support] };
        if (selection === 'all')
            return { ready: true, value: data(ordered.map(item => item.value?.$data ?? item.value)), support: [...new Set([...support, ...ordered.flatMap(item => item.support)])] };
        return undefined;
    };
}
