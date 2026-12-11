/** Versioned, checksummed SOP checkpoints. Data fields never become executable SOP. */
import { parseSop, serializeCircuit, validateWires } from './sop.mjs';
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const checkpointSchemas = {
    'checkpoint.snapshot': shape({ format: 'number', execution: 'string', generation: 'number', identity: 'string', checksum: 'string', root: 'ref' }),
    'checkpoint.value': shape({ kind: 'string', value: 'term?', size: 'number?' }),
    'checkpoint.field': shape({ owner: 'ref', name: 'string', value: 'ref' }),
    'checkpoint.item': shape({ owner: 'ref', order: 'number', value: 'ref' }),
};
const fail = (message, status = 'invalid_checkpoint') => { const error = new TypeError(message); error.status = status; throw error; };
export function assertExecutionId(id) { if (typeof id !== 'string' || !NAME.test(id))
    fail('Invalid execution identity'); return id; }
const ref = id => ({ $ref: id });
export async function sha256(text) {
    if (typeof text !== 'string')
        throw new TypeError('Hash input must be text');
    if (!globalThis.crypto?.subtle)
        throw new Error('Checkpoint hashing requires Web Crypto');
    return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(n => n.toString(16).padStart(2, '0')).join('');
}
export async function fingerprintExecution({ catalogText, requestText, contextText = '', domainContextText = '', readOnly = false }) {
    for (const value of [catalogText, requestText, contextText, domainContextText])
        if (typeof value !== 'string')
            throw new TypeError('Execution identity requires exact catalog, request and context text');
    return sha256('sop-symbolic-react/checkpoint/v3\n' + (readOnly ? 'host-read-only\n' : '') + [catalogText, requestText, contextText, ...(domainContextText ? [domainContextText] : [])].map(value => value.length + ':' + value).join(''));
}
function signingText(header, body) { const signing = { ...header }; delete signing.checksum; return serializeCircuit([signing, ...body]); }
export async function encodeCheckpoint({ executionId, generation, identity, snapshot }, { maxDepth = 128, maxNodes = 1000000 } = {}) {
    assertExecutionId(executionId);
    if (!Number.isSafeInteger(generation) || generation < 1)
        fail('Checkpoint generation must be a positive integer');
    if (typeof identity !== 'string' || !/^([a-f0-9]{64})$/.test(identity))
        fail('Checkpoint identity must be a SHA-256 fingerprint');
    const body = [], active = new Set();
    let serial = 0;
    const next = () => { if (++serial > maxNodes)
        fail('Checkpoint node limit exceeded'); return 'checkpoint_value_' + serial; };
    function visit(value, depth) {
        if (depth > maxDepth)
            fail('Checkpoint nesting limit exceeded');
        const id = next(), wire = { id: ref(id), type: 'checkpoint.value' };
        body.push(wire);
        if (value === null)
            wire.kind = 'null';
        else if (value === undefined)
            wire.kind = 'undefined';
        else if (['string', 'boolean'].includes(typeof value)) {
            wire.kind = typeof value;
            wire.value = value;
        }
        else if (typeof value === 'number') {
            if (!Number.isFinite(value))
                fail('Checkpoint numbers must be finite');
            wire.kind = 'number';
            wire.value = value;
        }
        else if (value && typeof value === 'object') {
            if (active.has(value))
                fail('Cyclic checkpoint data');
            const array = Array.isArray(value), proto = Object.getPrototypeOf(value);
            if (!array && proto !== Object.prototype && proto !== null)
                fail('Checkpoint data must use plain records and lists; convert Map and Set explicitly');
            active.add(value);
            const entries = array ? Array.from(value, (_item, index) => [index, value[index]]) : Object.entries(value);
            wire.kind = array ? 'list' : 'record';
            wire.size = entries.length;
            for (const [key, item] of entries) {
                const child = visit(item, depth + 1);
                body.push({ id: ref(next()), type: array ? 'checkpoint.item' : 'checkpoint.field', owner: ref(id), ...(array ? { order: key + 1 } : { name: key }), value: child });
            }
            active.delete(value);
        }
        else
            fail('Unsupported checkpoint data value');
        return ref(id);
    }
    const root = visit(snapshot, 0), header = { id: ref('checkpoint'), type: 'checkpoint.snapshot', format: 3, execution: executionId, generation, identity, root };
    header.checksum = await sha256(signingText(header, body));
    return serializeCircuit([header, ...body]);
}
export async function decodeCheckpoint(source, { executionId, identity, maxDepth = 128, maxNodes = 1000000, maxBytes = 128 * 1024 * 1024 } = {}) {
    if (typeof source !== 'string' || source.length > maxBytes)
        fail('Invalid or oversized checkpoint source');
    const wires = parseSop(source).wires;
    if (wires.length > maxNodes + 1)
        fail('Checkpoint node limit exceeded');
    const errors = validateWires(wires, checkpointSchemas);
    if (errors.length)
        fail(errors.join('; '));
    const headers = wires.filter(w => w.type === 'checkpoint.snapshot');
    if (headers.length !== 1)
        fail('Checkpoint must contain exactly one snapshot');
    const header = headers[0];
    assertExecutionId(header.execution);
    if (header.format !== 3 || !Number.isSafeInteger(header.generation) || header.generation < 1 || !/^([a-f0-9]{64})$/.test(header.identity) || !/^([a-f0-9]{64})$/.test(header.checksum))
        fail('Invalid checkpoint header');
    if (executionId !== undefined && header.execution !== executionId)
        fail('Checkpoint belongs to another execution');
    if (identity !== undefined && header.identity !== identity)
        fail('Checkpoint catalog, request or initial context differs from the resumed execution');
    const body = wires.filter(w => w !== header);
    if (await sha256(signingText(header, body)) !== header.checksum)
        fail('Checkpoint checksum mismatch');
    const byId = new Map(body.map(w => [w.id.$ref, w])), members = new Map();
    for (const row of body)
        if (row.type !== 'checkpoint.value') {
            const owner = byId.get(row.owner.$ref);
            if (!owner || owner.type !== 'checkpoint.value')
                fail('Checkpoint entry has no value owner');
            const group = members.get(row.owner.$ref) ?? [];
            group.push(row);
            members.set(row.owner.$ref, group);
        }
    const visited = new Set(), active = new Set();
    function visit(reference, depth) {
        if (depth > maxDepth)
            fail('Checkpoint nesting limit exceeded');
        const id = reference?.$ref, wire = byId.get(id);
        if (!wire || wire.type !== 'checkpoint.value')
            fail('Checkpoint value reference is unresolved');
        if (active.has(id))
            fail('Cyclic checkpoint reference');
        if (visited.has(id))
            fail('Checkpoint values must form a tree, not aliases');
        active.add(id);
        visited.add(id);
        let value;
        const entries = members.get(id) ?? [];
        if (wire.kind === 'record' || wire.kind === 'list') {
            if (Object.hasOwn(wire, 'value') || !Number.isSafeInteger(wire.size) || wire.size < 0 || entries.length !== wire.size)
                fail('Malformed checkpoint collection');
            const array = wire.kind === 'list', parts = new Map();
            for (const row of entries) {
                if (row.type !== (array ? 'checkpoint.item' : 'checkpoint.field'))
                    fail('Checkpoint collection has wrong entry kind');
                const key = array ? row.order : row.name;
                if (array && (!Number.isSafeInteger(key) || key < 1 || key > wire.size))
                    fail('Invalid checkpoint list position');
                if (parts.has(key))
                    fail('Duplicate checkpoint entry');
                visited.add(row.id.$ref);
                parts.set(key, visit(row.value, depth + 1));
            }
            value = array ? Array.from({ length: wire.size }, (_, index) => parts.get(index + 1)) : Object.fromEntries(parts);
        }
        else {
            if (entries.length || Object.hasOwn(wire, 'size'))
                fail('Scalar checkpoint value has collection members');
            if (wire.kind === 'null' || wire.kind === 'undefined') {
                if (Object.hasOwn(wire, 'value'))
                    fail('Malformed empty checkpoint scalar');
                value = wire.kind === 'null' ? null : undefined;
            }
            else if (['string', 'number', 'boolean'].includes(wire.kind) && typeof wire.value === wire.kind && (wire.kind !== 'number' || Number.isFinite(wire.value)))
                value = wire.value;
            else
                fail('Malformed checkpoint scalar');
        }
        active.delete(id);
        return value;
    }
    const snapshot = visit(header.root, 0);
    if (visited.size !== body.length)
        fail('Checkpoint contains unreachable values');
    return { executionId: header.execution, generation: header.generation, identity: header.identity, snapshot };
}
export function persistenceError(message, code = 'PERSISTENCE_ERROR') {
    const error = new Error(message);
    error.code = code;
    error.status = code === 'CHECKPOINT_CONFLICT' ? 'persistence_conflict' : 'persistence_error';
    return error;
}
export function createMemoryJournal() {
    const records = new Map();
    return {
        kind: 'memory', durable: false,
        async load(executionId) { assertExecutionId(executionId); const entry = records.get(executionId); return entry ? { ...entry } : null; },
        async save(executionId, text, { expectedGeneration = 0 } = {}) {
            const decoded = await decodeCheckpoint(text, { executionId });
            if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0 || decoded.generation !== expectedGeneration + 1)
                throw persistenceError('Invalid checkpoint generation transition', 'CHECKPOINT_CONFLICT');
            if ((records.get(executionId)?.generation ?? 0) !== expectedGeneration)
                throw persistenceError('Checkpoint changed since it was read', 'CHECKPOINT_CONFLICT');
            records.set(executionId, { generation: decoded.generation, text });
            return { generation: decoded.generation };
        },
    };
}
