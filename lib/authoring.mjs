/** Conservative authoring sugar: no semantics inferred from handler names. */
import { parseSop, serializeCircuit } from './sop.mjs';
import { loadCatalog } from './contracts.mjs';
import { isRef } from './terms.mjs';
const ref = id => ({ $ref: id });
const many = v => v === undefined ? [] : Array.isArray(v) ? v : [v];
/** author.tool is a shorthand only for pure/read tools with a single success outcome.
 * Existing tool.param/output wires may reference its id. Writes and failures
 * must be supplied in the full vocabulary; no implicit idempotency claim. */
export function compileAuthorCatalog(text) {
    const wires = parseSop(text).wires, rows = [], ids = new Set(wires.map(w => w.id.$ref));
    function add(id, type, fields) { if (ids.has(id))
        throw Error('Generated authoring id collision ' + id); ids.add(id); rows.push({ id: ref(id), type, ...fields }); }
    for (const wire of wires) {
        if (wire.type !== 'author.tool') {
            rows.push(wire);
            continue;
        }
        const { id, type, name, handler, kind, cost, needs, provides, ...extra } = wire;
        if (Object.keys(extra).length || typeof name !== 'string' || typeof handler !== 'string' || !['pure', 'read'].includes(kind) || typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0)
            throw Error('Invalid author.tool; writes and nonstandard outcomes require full contracts');
        const input = many(needs), output = many(provides);
        if (!output.length || [...input, ...output].some(x => !isRef(x)))
            throw Error('author.tool requires referenced patterns');
        const prefix = id.$ref, ok = ref(prefix + '_ok');
        rows.push({ id, type: 'tool.spec', name, handler, kind, cost, retries: 0, idempotent: true });
        add(ok.$ref, 'tool.outcome', { tool: id, name: 'ok', action: 'continue', applied: 'none' });
        input.forEach((pattern, i) => add(prefix + '_need_' + i, 'tool.need', { tool: id, order: i + 1, pattern }));
        output.forEach((pattern, i) => { add(prefix + '_provide_' + i, 'tool.provide', { tool: id, pattern }); add(prefix + '_observe_' + i, 'tool.observe', { outcome: ok, pattern, required: true }); });
    }
    const result = serializeCircuit(rows);
    loadCatalog(result);
    return result;
}
