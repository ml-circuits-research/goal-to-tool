/** SOP-only remote fact-store transport; this module works in Node and browsers. */
import { parseSop, serializeCircuit, validateWires } from '../lib/sop.mjs';
import { createValueWriter, decodeValueReference, emitSemantic } from '../lib/values.mjs';
import { data, unboxData, stableKey } from '../lib/terms.mjs';
import { checkSemanticGoal } from '../lib/semantic-goal.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const storeSchemas = {
    'store.packet': shape({ operation: 'string', status: 'string', payload: 'ref' }),
    'store.environment': shape({ node: 'string', platform: 'string', arch: 'string', facts: 'number' }),
    'store.benchmark': shape({ name: 'string', facts: 'number', milliseconds: 'number', returned: 'number?', examined: 'number?', matches: 'number?', bytes: 'number?', equal: 'boolean?' }),
};
export function encodeStorePacket(operation, payload, status = 'request') {
    if (!['request', 'ok', 'error'].includes(status) || typeof operation !== 'string' || !operation)
        throw new TypeError('Invalid store packet envelope');
    const writer = createValueWriter('store_value'), value = writer.write(data(payload));
    return serializeCircuit([{ id: { $ref: 'packet' }, type: 'store.packet', operation, status, payload: value }]) + emitSemantic(writer.wires);
}
export function decodeStorePacket(text, { operation, status } = {}) {
    const wires = parseSop(text).wires, root = wires[0];
    if (root?.type !== 'store.packet')
        throw new TypeError('Expected a store.packet');
    const errors = validateWires([root], storeSchemas);
    if (errors.length)
        throw new TypeError(errors.join('; '));
    if (operation !== undefined && root.operation !== operation)
        throw new TypeError('Store operation mismatch');
    if (status !== undefined && root.status !== status)
        throw new TypeError('Store status mismatch');
    if (!['request', 'ok', 'error'].includes(root.status))
        throw new TypeError('Invalid store status');
    const carriers = wires.slice(1), checked = checkSemanticGoal(emitSemantic(carriers), { mode: 'context' });
    if (!checked.ok)
        throw new TypeError('Invalid store value circuit');
    const used = new Set(), decoded = decodeValueReference(root.payload, new Map(carriers.map(w => [w.id.$ref, w])), { used });
    if (!decoded.handled || carriers.some(w => !used.has(w.id.$ref)))
        throw new TypeError('Unbound store payload values');
    return { operation: root.operation, status: root.status, payload: unboxData(decoded.value) };
}
export function createRemoteFactStore({ url, fetch: request = globalThis.fetch }) {
    if (typeof request !== 'function' || typeof url !== 'string' || !url)
        throw new TypeError('A fact-store URL and fetch implementation are required');
    async function exchange(operation, payload, signal) {
        const response = await request(url.replace(/\/$/, '') + '/' + operation, { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: encodeStorePacket(operation, payload), signal });
        const packet = decodeStorePacket(await response.text(), { operation });
        if (!response.ok || packet.status !== 'ok') {
            const error = new Error(packet.payload.message ?? 'Fact-store request failed');
            error.code = packet.payload.code ?? 'store_error';
            throw error;
        }
        return packet.payload;
    }
    return { query: (pattern, options = {}) => { const { signal, ...queryOptions } = options; return exchange('query', { pattern, options: queryOptions }, signal); }, importSop: (text, options = {}) => exchange('import', { text, options }), info: () => exchange('info', {}), close: async () => { } };
}
export async function hydrateFromStore(state, store, pattern, options = {}) {
    const page = await store.query(pattern, options), metadataByFact = new Map(page.records.map(row => [stableKey(row.fact), { observedAt: row.observedAt, source: row.source }]));
    const update = state.integrate(page.records.map(row => row.fact), { metadataByFact });
    return { ...page, update };
}
