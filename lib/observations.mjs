/** Semantic-goal is the observation boundary. Attachment bytes never become instructions. */
import { parseSop } from './sop.mjs';
import { checkSemanticGoal } from './semantic-goal.mjs';
import { isRef, unboxData } from './terms.mjs';
import { normalizeFact } from './contracts.mjs';
import { emitSemantic, decodeValueReference, createValueWriter } from './values.mjs';
export { emitSemantic, decodeValueReference } from './values.mjs';
const ref = id => ({ $ref: id });
const validTimestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
function checked(text, mode) {
    const result = checkSemanticGoal(text, { mode });
    if (!result.ok) {
        const error = new Error('Invalid semantic-goal ' + mode + ': ' + result.findings.map(f => [f.code, f.wire, f.key].filter(Boolean).join(' ')).join('; '));
        error.code = 'invalid_observation';
        error.findings = result.findings;
        throw error;
    }
    return parseSop(text).wires;
}
function normalizeWires(wires, { rootId, excluded = new Set(), used = new Set() } = {}) {
    const byId = new Map(wires.map(w => [w.id.$ref, w])), carriers = used, candidate = [];
    function literal(value) {
        if (Array.isArray(value))
            throw Error('Repeated state roles need an explicit list value carrier');
        if (!isRef(value))
            return value;
        const decoded = decodeValueReference(value, byId, { used: carriers });
        if (!decoded.handled)
            throw Error('Observation value references must name literal carriers');
        return decoded.value;
    }
    for (const wire of wires) {
        if (wire.id.$ref === rootId || excluded.has(wire.id.$ref))
            continue;
        if (!['semantic-goal.info', 'semantic-goal.attachment'].includes(wire.type))
            throw Error('Observations and context cannot introduce executable tasks or queries');
        if (wire.type === 'semantic-goal.attachment')
            continue;
        if (['value-record', 'value-list', 'value-field', 'value-item', 'value-null'].includes(wire.concept))
            continue;
        const fact = {};
        for (const [key, value] of Object.entries(wire)) {
            if (['id', 'type'].includes(key))
                continue;
            if (['given', 'depends', 'text'].includes(key))
                throw Error('A state fact cannot contain control links or attachment text');
            fact[key] = literal(value);
        }
        candidate.push({ id: wire.id.$ref, fact });
    }
    const entries = candidate.filter(x => !carriers.has(x.id)).map(x => ({ id: x.id, fact: normalizeFact(x.fact) })), facts = entries.map(x => x.fact);
    for (const wire of wires)
        if (wire.id.$ref !== rootId && (wire.type === 'semantic-goal.attachment' || ['value-record', 'value-list', 'value-field', 'value-item', 'value-null'].includes(wire.concept)) && !carriers.has(wire.id.$ref))
            throw Error('Unbound literal carrier in observation/context');
    return { facts, entries, carriers: [...carriers] };
}
export function makeObservation({ operation, tool, outcome, facts = [], coverage }) {
    for (const [label, value] of Object.entries({ operation, tool, outcome }))
        if (typeof value !== 'string' || !value.trim() || /\s/u.test(value))
            throw Error('Observation ' + label + ' must be one token');
    const rows = [], children = [], writer = createValueWriter('observation_value');
    let serial = 0;
    for (const source of facts) {
        const fact = normalizeFact(source), identity = 'observation_fact_' + (++serial), wire = { id: ref(identity), type: 'semantic-goal.info' };
        children.push(ref(identity));
        for (const [key, value] of Object.entries(fact))
            wire[key] = writer.lower(key, value);
        rows.push(wire);
    }
    if (coverage) {
        const scope = Object.fromEntries(Object.entries(normalizeFact(coverage.scope)).map(([key, value]) => [key, unboxData(value)]));
        const page = { id: ref('observation_page'), type: 'semantic-goal.info', concept: 'search-page', source: coverage.source, topic: scope.concept, theme: writer.write(scope), name: coverage.snapshot, property: coverage.complete ? 'complete' : 'partial', location: coverage.cursor ?? 'start', quantity: coverage.count ?? facts.filter(f => f.concept === scope.concept).length, ...(coverage.nextCursor !== null && coverage.nextCursor !== undefined ? { destination: coverage.nextCursor } : {}), ...(coverage.observedAt !== undefined ? { time: new Date(coverage.observedAt).toISOString() } : {}) };
        rows.push(page);
        children.push(page.id);
    }
    const root = { id: ref('observation'), type: 'semantic-goal.info', concept: 'tool-result', name: operation, property: outcome, agent: tool, ...(children.length ? { given: children } : {}) };
    const text = emitSemantic([root, ...rows, ...writer.wires]);
    checked(text, 'circuit');
    return text;
}
export function parseObservation(text, { operation, tool } = {}) {
    const wires = checked(text, 'circuit'), root = wires[0];
    if (root?.type !== 'semantic-goal.info' || root.concept !== 'tool-result' || typeof root.name !== 'string' || typeof root.property !== 'string' || typeof root.agent !== 'string')
        throw Error('Expected a tool-result semantic observation root');
    for (const key of Object.keys(root))
        if (!['id', 'type', 'concept', 'name', 'property', 'agent', 'given'].includes(key))
            throw Error('Unexpected observation envelope role ' + key);
    if (operation !== undefined && root.name !== operation)
        throw Error('Observation operation identity mismatch');
    if (tool !== undefined && root.agent !== tool)
        throw Error('Observation tool identity mismatch');
    const used = new Set(), excluded = new Set(), byId = new Map(wires.map(w => [w.id.$ref, w])), pages = [];
    for (const wire of wires.filter(w => w.type === 'semantic-goal.info' && w.concept === 'search-page')) {
        if (!Object.keys(wire).every(key => ['id', 'type', 'concept', 'source', 'topic', 'theme', 'name', 'property', 'location', 'quantity', 'destination', 'time'].includes(key)))
            throw Error('Unexpected search-page role');
        if (typeof wire.source !== 'string' || typeof wire.name !== 'string' || typeof wire.location !== 'string' || !['complete', 'partial'].includes(wire.property) || !Number.isSafeInteger(wire.quantity) || wire.quantity < 0 || !isRef(wire.theme))
            throw Error('Malformed search-page receipt');
        const value = decodeValueReference(wire.theme, byId, { used });
        if (!value.handled)
            throw Error('Search scope must be a literal record');
        const scope = normalizeFact(unboxData(value.value));
        if (wire.topic !== scope.concept)
            throw Error('Search-page topic does not match its scope');
        const complete = wire.property === 'complete';
        if (complete && wire.destination !== undefined || !complete && (typeof wire.destination !== 'string' || !wire.destination.length))
            throw Error('Search-page continuation contradicts its completion flag');
        const observedAt = wire.time === undefined ? undefined : Date.parse(wire.time);
        if (wire.time !== undefined && !validTimestamp(wire.time))
            throw Error('Invalid search-page observation time');
        pages.push({ source: wire.source, snapshot: wire.name, scope, cursor: wire.location, nextCursor: wire.destination ?? null, complete, count: wire.quantity, ...(observedAt !== undefined ? { observedAt } : {}) });
        excluded.add(wire.id.$ref);
    }
    if (pages.length > 1)
        throw Error('An observation has at most one search-page receipt');
    const normalized = normalizeWires(wires, { rootId: root.id.$ref, excluded, used });
    return { outcome: root.property, operation: root.name, tool: root.agent, facts: normalized.facts, coverage: pages[0] ?? null, root, wires, source: text };
}
export function parseContext(text) {
    return parseContextDetailed(text).facts;
}
export function parseContextDetailed(text) {
    const wires = checked(text, 'context'), byId = new Map(wires.map(w => [w.id.$ref, w])), excluded = new Set(), used = new Set(), metadata = new Map();
    for (const wire of wires) {
        if (wire.type === 'semantic-goal.preference') {
            excluded.add(wire.id.$ref);
            if (isRef(wire.theme))
                decodeValueReference(wire.theme, byId, { used });
            continue;
        }
        if (wire.type !== 'semantic-goal.info' || wire.concept !== 'evidence')
            continue;
        if (!Object.keys(wire).every(key => ['id', 'type', 'concept', 'theme', 'time', 'source'].includes(key)) || !isRef(wire.theme) || !validTimestamp(wire.time) || typeof wire.source !== 'string' || !wire.source.length)
            throw Error('Evidence metadata requires a fact reference, ISO time and source');
        if (metadata.has(wire.theme.$ref))
            throw Error('Duplicate evidence metadata');
        metadata.set(wire.theme.$ref, { observedAt: Date.parse(wire.time), source: wire.source });
        excluded.add(wire.id.$ref);
    }
    const normalized = normalizeWires(wires, { excluded, used });
    for (const id of metadata.keys())
        if (!normalized.entries.some(entry => entry.id === id))
            throw Error('Evidence must reference a domain fact');
    return { facts: normalized.facts, entries: normalized.entries.map(entry => ({ ...entry, ...(metadata.get(entry.id) ?? { observedAt: null, source: 'context' }) })) };
}
