/** Explicit finite transition models for conjunctive planning. Models never commit beliefs. */
import { isVar, isData, matchRecord, stableKey } from './terms.mjs';
import { typesCompatible } from './types.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const transitionSchemas = {
    'tool.transition': shape({ tool: 'ref', outcome: 'string', complete: 'boolean', description: 'string?' }),
    'tool.effect': shape({ transition: 'ref', action: 'string', pattern: 'ref' }),
};
const vars = (value, out = new Set()) => { if (isData(value))
    return out; if (isVar(value))
    out.add(value.$var);
else if (value && typeof value === 'object')
    Object.values(value).forEach(item => vars(item, out)); return out; };
const fail = message => { throw new TypeError(message); };
export function compileTransitions(wires, { catalog, pattern }) {
    const transitions = new Map(), byId = new Map();
    for (const wire of wires.filter(wire => wire.type === 'tool.transition')) {
        const tool = catalog.toolById.get(wire.tool.$ref), outcome = tool?.outcomes.get(wire.outcome);
        if (!tool || !outcome || outcome.action !== 'continue' || outcome.applied === 'unknown')
            fail('Transition must name one declared, confirmed continuation outcome');
        if (!wire.complete)
            fail('A global transition must explicitly declare complete=true');
        if (transitions.has(tool.id))
            fail('Only one optimistic transition model is allowed per tool');
        const model = { id: wire.id.$ref, tool: tool.id, outcome: outcome.name, complete: true, add: [], remove: [], description: wire.description ?? '' };
        transitions.set(tool.id, model);
        byId.set(wire.id.$ref, { model, tool, outcome });
    }
    for (const wire of wires.filter(wire => wire.type === 'tool.effect')) {
        const owner = byId.get(wire.transition.$ref);
        if (!owner || !['add', 'delete'].includes(wire.action))
            fail('Invalid transition effect owner or action');
        const { model, tool, outcome } = owner, effect = pattern(wire.pattern), definition = catalog.facts.get(effect.concept);
        if (!definition || definition.mode !== 'state')
            fail('Transition effects must address mutable state concepts; derived facts are recomputed');
        const available = new Map([...tool.params, ...tool.locals].map(port => [port.variable, port.datatype]));
        for (const name of vars(effect))
            if (!available.has(name))
                fail('Transition effect must use input or precondition variables, not outputs: ?' + name);
        for (const [role, value] of Object.entries(effect))
            if (isVar(value) && definition.slots[role] && !typesCompatible([available.get(value.$var), definition.slots[role].datatype], catalog.types))
                fail('Incompatible transition variable type ?' + value.$var);
        if (wire.action === 'add') {
            for (const [role, slot] of Object.entries(definition.slots))
                if (slot.required && !Object.hasOwn(effect, role))
                    fail('Transition add must declare complete state fact: ' + role);
            for (const role of definition.keys)
                if (!Object.hasOwn(effect, role))
                    fail('Transition add is missing state identity ' + role);
            // A predictable constant may refine an existential observation output. The executive still
            // validates the real observation and replans; this model never fabricates a confirmed fact.
            if (!outcome.observe.some(spec => spec.required && matchRecord(spec.pattern, effect, new Map())))
                fail('Transition addition must satisfy a required observation of its modeled outcome');
            model.add.push(effect);
        }
        else
            model.remove.push(effect);
    }
    for (const { model, tool, outcome } of byId.values()) {
        if (!model.add.length && !model.remove.length)
            fail('A transition must declare at least one effect');
        const seen = new Set();
        for (const [action, effects] of [['add', model.add], ['delete', model.remove]])
            for (const effect of effects) {
                const key = action + stableKey(effect);
                if (seen.has(key))
                    fail('Duplicate transition effect');
                seen.add(key);
            }
        for (const removed of model.remove)
            if (!outcome.invalidate.some(selector => stableKey(selector) === stableKey(removed)) && !model.add.some(add => add.concept === removed.concept && catalog.facts.get(add.concept).keys.every(key => stableKey(add[key]) === stableKey(removed[key]))))
                fail('Transition deletion must be observable through a declared invalidation or state replacement');
        // Every mutable success observation must be represented, otherwise the model hides interfering effects.
        for (const spec of outcome.observe) {
            if (typeof spec.pattern.concept !== 'string')
                fail('A complete transition cannot use a wildcard observation concept');
            const definition = catalog.facts.get(spec.pattern.concept);
            if (definition?.mode === 'state' && !model.add.some(effect => matchRecord(spec.pattern, effect, new Map())))
                fail('Transition omits a mutable observation effect');
        }
        for (const selector of outcome.invalidate)
            if (!model.remove.some(effect => stableKey(effect) === stableKey(selector)) && !model.add.some(effect => effect.concept === selector.concept && catalog.facts.get(effect.concept).keys.every(key => Object.hasOwn(selector, key) && stableKey(selector[key]) === stableKey(effect[key]))))
                fail('Transition omits a declared invalidation effect');
    }
    return transitions;
}
