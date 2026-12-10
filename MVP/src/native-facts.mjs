/** Native, nominal SOP facts. Domain schemas are closed by fact.spec/slot/key,
 * not by the linguistic semantic-goal role inventory. Never interprets data as code. */
import { parseSop, serializeCircuit, validateWires } from './sop.mjs';
import { normalizeFact, validateFact } from './contracts.mjs';
import { createValueWriter, decodeValueReference, emitSemantic } from './values.mjs';
import { checkSemanticGoal, semanticGoalSchema } from './semantic-goal.mjs';
import { isData, isRef, isVar, unboxData, isGround, stableKey } from './terms.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const nativeSchemas = {
    'kb.fact': { open: true, fields: { concept: { type: 'string', required: true }, polarity: { type: 'string', required: false } } },
    'kb.observation': shape({ operation: 'string', tool: 'string', outcome: 'string' }),
    'kb.evidence': shape({ fact: 'ref', observedAt: 'number', source: 'string' }),
    'kb.page': shape({ source: 'string', snapshot: 'string', scope: 'ref', cursor: 'string', nextCursor: 'string?', complete: 'boolean', count: 'number', observedAt: 'number?' }),
};
const ref = id => ({ $ref: id });
export function requiresNative(facts) { return facts.some(f => Object.keys(f).some(key => !semanticGoalSchema.order.includes(key))); }
/** One declared role map is shared by semantic queries, assertions and corrections. */
export function projectSemanticInfo(fact, catalog) {
    const projected = {};
    for (const [key, value] of Object.entries(fact)) {
        const target = ['concept', 'polarity'].includes(key) ? key : catalog.queryRoles.get(fact.concept + '|' + key) ?? key;
        if (Object.hasOwn(projected, target) && stableKey(projected[target]) !== stableKey(value))
            throw Error('Conflicting semantic info projections for ' + target);
        projected[target] = value;
    }
    return projected;
}
export function projectSemanticContext(context, catalog) {
    const entries = context.entries.map(entry => ({ ...entry, fact: projectSemanticInfo(entry.fact, catalog) }));
    return { ...context, entries, facts: entries.map(entry => entry.fact) };
}
function build(facts, { envelope, coverage, catalog, metadata } = {}) {
    const rows = [], writer = createValueWriter('native_value');
    if (envelope)
        rows.push({ id: ref('observation'), type: 'kb.observation', ...envelope });
    const lower = value => value === null || isData(value) ? writer.write(value) : value;
    for (const [index, raw] of facts.entries()) {
        const fact = normalizeFact(raw);
        if (catalog)
            validateFact(fact, catalog);
        if (!isGround(fact) || Object.values(fact).some(isRef))
            throw Error('Native facts must be ground');
        const id = 'fact_' + (index + 1);
        rows.push({ id: ref(id), type: 'kb.fact', ...Object.fromEntries(Object.entries(fact).map(([k, v]) => [k, lower(v)])) });
        if (metadata?.[index]?.observedAt != null)
            rows.push({ id: ref('evidence_' + (index + 1)), type: 'kb.evidence', fact: ref(id), observedAt: metadata[index].observedAt, source: metadata[index].source });
    }
    if (coverage)
        rows.push({ id: ref('page'), type: 'kb.page', source: coverage.source, snapshot: coverage.snapshot, scope: writer.write(Object.fromEntries(Object.entries(normalizeFact(coverage.scope)).map(([k, v]) => [k, unboxData(v)]))), cursor: coverage.cursor ?? 'start', complete: coverage.complete, count: coverage.count ?? facts.length, ...(coverage.nextCursor != null ? { nextCursor: coverage.nextCursor } : {}), ...(coverage.observedAt !== undefined ? { observedAt: coverage.observedAt } : {}) });
    return serializeCircuit(rows) + emitSemantic(writer.wires);
}
export function makeNativeObservation({ operation, tool, outcome, facts = [], coverage, catalog }) {
    for (const x of [operation, tool, outcome])
        if (typeof x !== 'string' || !x.length || /\s/u.test(x))
            throw Error('Invalid native observation envelope');
    return build(facts, { envelope: { operation, tool, outcome }, coverage, catalog });
}
export const serializeNativeFacts = (facts, options = {}) => build(facts, options);
function decode(text, { catalog, operation, tool, observation = false } = {}) {
    const wires = parseSop(text).wires, root = wires[0], byId = new Map(wires.map(w => [w.id.$ref, w]));
    if (observation && (root?.type !== 'kb.observation' || operation !== undefined && root.operation !== operation || tool !== undefined && root.tool !== tool))
        throw Error('Native observation identity mismatch');
    const carriers = wires.filter(w => w.type.startsWith('semantic-goal.')), meta = wires.filter(w => !w.type.startsWith('semantic-goal.'));
    const errors = validateWires(meta, nativeSchemas);
    if (errors.length)
        throw Error(errors.join('; '));
    if (carriers.length) {
        const checked = checkSemanticGoal(emitSemantic(carriers), { mode: 'context' });
        if (!checked.ok)
            throw Error('Invalid native literal carriers');
    }
    const used = new Set(), entries = [], metadata = new Map();
    let coverage = null;
    function literal(v) { if (isVar(v) || Array.isArray(v))
        throw Error('Native fields require one ground value'); if (!isRef(v))
        return v; const d = decodeValueReference(v, byId, { used }); if (!d.handled)
        throw Error('Native reference must name a literal value'); return d.value; }
    for (const row of meta) {
        if (row === root && observation)
            continue;
        if (row.type === 'kb.fact') {
            const fact = normalizeFact(Object.fromEntries(Object.entries(row).filter(([key]) => !['id', 'type'].includes(key)).map(([key, value]) => [key, literal(value)])));
            if (catalog)
                validateFact(fact, catalog);
            entries.push({ id: row.id.$ref, fact });
        }
        else if (row.type === 'kb.evidence' && !observation) {
            if (metadata.has(row.fact.$ref) || !Number.isFinite(row.observedAt) || row.observedAt < 0 || !row.source)
                throw Error('Invalid native evidence');
            metadata.set(row.fact.$ref, { observedAt: row.observedAt, source: row.source });
        }
        else if (row.type === 'kb.page' && observation && !coverage) {
            const scope = normalizeFact(unboxData(literal(row.scope)));
            if (catalog)
                validateFact(scope, catalog, { partial: true });
            if (!Number.isSafeInteger(row.count) || row.count < 0 || !row.snapshot || !row.source || !row.cursor || row.complete && row.nextCursor !== undefined || !row.complete && !row.nextCursor)
                throw Error('Invalid native page');
            coverage = { scope, source: row.source, snapshot: row.snapshot, cursor: row.cursor, nextCursor: row.nextCursor ?? null, complete: row.complete, count: row.count, ...(row.observedAt !== undefined ? { observedAt: row.observedAt } : {}) };
        }
        else
            throw Error('Native context/observation contains an unexpected wire ' + row.type);
    }
    for (const id of metadata.keys())
        if (!entries.some(entry => entry.id === id))
            throw Error('Native evidence must refer to a fact');
    if (carriers.some(w => !used.has(w.id.$ref)))
        throw Error('Unbound native literal carrier');
    return { facts: entries.map(e => e.fact), entries: entries.map(e => ({ ...e, ...(metadata.get(e.id) ?? { source: 'context', observedAt: null }) })), ...(observation ? { operation: root.operation, tool: root.tool, outcome: root.outcome, coverage, root, wires, source: text } : {}) };
}
export const parseNativeFacts = (text, options = {}) => decode(text, options);
export const parseNativeObservation = (text, options = {}) => decode(text, { ...options, observation: true });
export function isNativeObservation(text) { return /^\s*@[A-Za-z_][\w.-]*\s+kb\.observation(?:\s|$)/u.test(text); }
