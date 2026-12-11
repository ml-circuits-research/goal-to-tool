/** Pure invocation preparation, observation validation and circuit encoding. */
import { matchesDatatype } from './contracts.mjs';
import { parseObservation, emitSemantic } from './observations.mjs';
import { parseNativeObservation, isNativeObservation } from './native-facts.mjs';
import { matchRecord, subst, walk, isRef, isData, isGround } from './terms.mjs';
import { serializeCircuit } from './sop.mjs';
import { createValueWriter } from './values.mjs';
import { validateOutcomeFacts, matchObserved } from './outcomes.mjs';
const ref = id => ({ $ref: id });

/** Decode a structured tool receipt using its declared native or semantic wire format. */
export function parseToolObservation(source, scope) {
    return (isNativeObservation(source) ? parseNativeObservation : parseObservation)(source, scope);
}
export function inputBindings(tool, args) {
    const env = new Map();
    for (const p of tool.params) {
        const value = args[p.name];
        if (value === undefined) {
            if (p.required)
                throw Error('Missing required argument ' + p.name);
            continue;
        }
        if (!matchesDatatype(value, p.datatype, tool.types))
            throw Error('Invalid argument ' + p.name);
        env.set(p.variable, value);
    }
    for (const name of Object.keys(args))
        if (!tool.params.some(p => p.name === name))
            throw Error('Undeclared argument ' + name);
    return env;
}
export function actualNeeds(tool, args, state) {
    function search(index, env, support) { if (index === tool.needs.length) {
        for (const local of tool.locals ?? []) {
            const value = walk({ $var: local.variable }, env);
            if (!isGround(value) || !matchesDatatype(value, local.datatype, tool.types)) return null;
        }
        return { bindings: env, support };
    } const wanted = subst(tool.needs[index], env); for (const r of state.candidates(wanted)) {
        const next = new Map(env);
        if (matchRecord(wanted, r.fact, next)) {
            const result = search(index + 1, next, [...support, r.id]);
            if (result)
                return result;
        }
    } return null; }
    return search(0, inputBindings(tool, args), []);
}
export function observationChecked(source, call, catalog, options) {
    const observation = parseToolObservation(source, { operation: call.operation, tool: call.tool.name, catalog }), outcome = call.tool.outcomes.get(observation.outcome);
    if (!outcome)
        throw Error('Undeclared outcome ' + observation.outcome);
    const base = call.bindings ?? inputBindings(call.tool, call.args), checked = validateOutcomeFacts(observation.facts, call.tool, outcome, catalog, base, options);
    return { observation, outcome, ...checked };
}
export function confirmedOriginalOutcome(facts, original, reconciler, catalog) {
    const base = original.bindings ?? inputBindings(original.tool, original.args), receipt = original.tool.reconcile.receipt;
    const isReceipt = receipt ? fact => Boolean(matchObserved(receipt, fact, reconciler.tool, reconciler.bindings)) : () => false;
    if (receipt && !facts.some(isReceipt))
        return null;
    const data = facts.filter(fact => !isReceipt(fact));
    for (const outcome of original.tool.outcomes.values()) {
        const required = outcome.observe.filter(spec => spec.required);
        if (outcome.action !== 'continue' || outcome.applied !== 'yes' || !required.length)
            continue;
        try {
            return { ...validateOutcomeFacts(data, original.tool, outcome, catalog, base), support: original.support };
        }
        catch { }
    }
    return null;
}
export function compiledText(plan, execution, revision, beliefRevision, reason, operation) {
    const root = 'plan_' + revision, rows = [{ id: ref(root), type: 'agent.plan', execution, revision, beliefRevision, complete: plan.complete, cost: plan.cost, reason }], renamed = new Map(plan.nodes.map(n => [n.id, 'p' + revision + '_' + n.id]));
    const outputs = new Map(plan.nodes.flatMap(n => n.outputs.map(o => [o.id, 'p' + revision + '_' + o.id])));
    const values = createValueWriter('p' + revision + '_value'), term = value => isRef(value) ? ref(outputs.get(value.$ref) ?? value.$ref) : (isData(value) || value === null ? values.write(value) : value);
    for (const node of plan.nodes) {
        const id = renamed.get(node.id), selected = node === plan.first;
        rows.push({ id: ref(id), type: 'agent.call', plan: ref(root), tool: node.tool.name, contract: node.tool.id, ready: !node.depends.length && Object.values(node.args).every(value => !isRef(value) && isGround(value)), selected, ...(selected ? { operation } : {}), ...(node.tool.executable ? { executable: node.tool.executable } : {}) });
        for (const [name, value] of Object.entries(node.args))
            rows.push({ id: ref(id + '_arg_' + name), type: 'agent.argument', call: ref(id), name, value: term(value) });
        for (const o of node.outputs)
            rows.push({ id: ref(outputs.get(o.id)), type: 'agent.output', call: ref(id), name: o.name, datatype: o.datatype });
        node.depends.forEach((before, index) => rows.push({ id: ref(id + '_depends_' + index), type: 'agent.dependency', before: ref(renamed.get(before)), after: ref(id) }));
        const env = new Map(node.tool.params.filter(p => node.args[p.name] !== undefined).map(p => [p.variable, node.args[p.name]]));
        node.tool.argv.forEach((v, index) => { const value = subst(v, env); rows.push({ id: ref(id + '_argv_' + index), type: 'agent.argv', call: ref(id), order: index + 1, value: term(value) }); });
    }
    return serializeCircuit(rows) + emitSemantic(values.wires);
}
