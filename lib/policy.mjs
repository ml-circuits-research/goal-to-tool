/** Explicit admissibility and nonnegative preferences over declared tool contracts. */
import { isVar, isRef, isData, subst, matchRecord, stableKey } from './terms.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const policySchemas = {
    'policy.scope': shape({ purpose: 'string', kind: 'string', allowed: 'boolean', description: 'string?' }),
    'policy.forbid': shape({ tool: 'ref', when: 'ref?', purpose: 'string?', description: 'string?' }),
    'policy.penalty': shape({ tool: 'ref', amount: 'number', when: 'ref?', purpose: 'string?', description: 'string?' }),
};
const vars = value => { const out = new Set(); function visit(x) { if (isData(x))
    return; if (isVar(x))
    out.add(x.$var);
else if (x && typeof x === 'object')
    Object.values(x).forEach(visit); } visit(value); return out; };
export function compilePolicies(wires, { catalog, pattern }) {
    const scopes = new Map(), forbids = [], penalties = [];
    for (const wire of wires) {
        if (wire.type === 'policy.scope') {
            if (!['query', 'task'].includes(wire.purpose) || !['pure', 'read', 'write'].includes(wire.kind))
                throw Error('Invalid policy scope');
            const key = wire.purpose + ':' + wire.kind;
            if (scopes.has(key))
                throw Error('Duplicate policy scope ' + key);
            scopes.set(key, wire.allowed);
            continue;
        }
        if (!['policy.forbid', 'policy.penalty'].includes(wire.type))
            continue;
        const tool = catalog.toolById.get(wire.tool.$ref), purpose = wire.purpose ?? 'any';
        if (!tool || !['any', 'query', 'task'].includes(purpose))
            throw Error('Invalid tool policy owner or purpose');
        if (wire.type === 'policy.penalty' && (!Number.isFinite(wire.amount) || wire.amount < 0))
            throw Error('Policy penalty must be finite and nonnegative');
        const condition = wire.when ? pattern(wire.when) : null;
        for (const name of vars(condition)) {
            const param = tool.params.find(p => p.variable === name);
            if (!param || (!param.required && !Object.hasOwn(param, 'default')))
                throw Error('Policy condition must use a required or defaulted input: ?' + name);
        }
        const policy = { id: wire.id.$ref, tool: tool.id, purpose, condition, ...(wire.type === 'policy.penalty' ? { amount: wire.amount } : {}) };
        (wire.type === 'policy.forbid' ? forbids : penalties).push(policy);
    }
    return { scopes, forbids, penalties };
}
export function assessTool(tool, args, state, catalog, purpose = 'task') {
    const policies = catalog.policies ?? { scopes: new Map(), forbids: [], penalties: [] }, kind = purpose === 'query' ? 'query' : 'task';
    const scoped = policies.scopes.get(kind + ':' + tool.kind) ?? !(kind === 'query' && tool.kind === 'write');
    if (!scoped)
        return { allowed: false, cost: tool.cost, reasons: ['scope:' + kind + ':' + tool.kind] };
    const env = new Map(tool.params.filter(p => Object.hasOwn(args, p.name)).map(p => [p.variable, args[p.name]])), reasons = [];
    const applies = policy => {
        if (policy.tool !== tool.id || !['any', kind].includes(policy.purpose))
            return false;
        if (!policy.condition)
            return true;
        for (const name of vars(policy.condition)) {
            const value = env.get(name);
            if (value === undefined || isVar(value) || isRef(value))
                return false;
        }
        const wanted = subst(policy.condition, env);
        return state.candidates(wanted).some(r => matchRecord(wanted, r.fact, new Map()));
    };
    for (const policy of policies.forbids)
        if (applies(policy))
            reasons.push(policy.id);
    if (reasons.length)
        return { allowed: false, cost: tool.cost, reasons };
    let cost = tool.cost;
    for (const policy of policies.penalties)
        if (applies(policy)) {
            cost += policy.amount;
            reasons.push(policy.id);
        }
    if (!Number.isFinite(cost))
        throw Error('Effective tool cost overflow');
    return { allowed: true, cost, reasons };
}
/** Optional, host-supplied registration metadata is an execution admissibility condition. */
export function applyToolAvailability(catalog, availability) {
    if (availability === undefined) return;
    if (!Array.isArray(availability)) throw Error('Invoker availability must be an array');
    const names = new Set(); catalog.unavailableTools = new Map();
    for (const item of availability) {
        const tool = catalog.tools.find(t => t.name === item?.tool);
        if (!tool || names.has(item.tool) || typeof item.available !== 'boolean' || typeof item.reason !== 'string') throw Error('Invalid invoker availability declaration');
        names.add(item.tool);
        if (!item.available) {
            catalog.unavailableTools.set(tool.id, item.reason);
            catalog.policies.forbids.push({ id: 'adapter_unavailable_' + tool.id, tool: tool.id, purpose: 'any', condition: null });
        }
    }
}
/** An observation is reusable until its declared action footprint changes. */
export function actionFingerprint(tool, args, state, catalog) {
    const env = new Map(tool.params.filter(param => Object.hasOwn(args, param.name)).map(param => [param.variable, args[param.name]]));
    const patterns = [...tool.needs, ...tool.provides];
    for (const policy of [...(catalog.policies?.forbids ?? []), ...(catalog.policies?.penalties ?? [])])
        if (policy.tool === tool.id && policy.condition)
            patterns.push(policy.condition);
    const values = [];
    for (const pattern of patterns) {
        const wanted = subst(pattern, env);
        for (const record of state.candidates(wanted))
            if (matchRecord(wanted, record.fact, new Map()))
                values.push(stableKey(record.fact));
    }
    return stableKey([...new Set(values)].sort());
}
