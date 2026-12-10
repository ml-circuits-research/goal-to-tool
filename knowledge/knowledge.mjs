/** Range-restricted Horn rules over declared semantic facts. Guards never bind variables. */
import { isVar, isRef, subst, stableKey, clone } from '../lib/terms.mjs';
import { validateWires } from '../lib/sop.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const knowledgeSchemas = {
    'rule.spec': shape({ name: 'string', description: 'string?' }),
    'rule.when': shape({ rule: 'ref', order: 'number', pattern: 'ref' }),
    'rule.then': shape({ rule: 'ref', pattern: 'ref' }),
    'rule.guard': shape({ rule: 'ref', order: 'number', operator: 'string', left: 'term', right: 'term' }),
};
const operators = new Set(['eq', 'ne', 'lt', 'le', 'gt', 'ge', 'member']);
const fail = message => { throw new TypeError(message); };
const opaque = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 && Object.hasOwn(value, '$data');
function variables(value, out = new Set()) {
    if (isVar(value))
        out.add(value.$var);
    else if (value && typeof value === 'object' && !opaque(value))
        Object.values(value).forEach(item => variables(item, out));
    return out;
}
function ruleTerm(value, { compound = false } = {}) {
    if (isVar(value))
        return;
    if (isRef(value))
        fail('Rule terms use variables or literal values, not wire references');
    if (opaque(value)) {
        if (!compound)
            fail('Guard constants must be scalar; bind structured values through a body fact');
        return;
    }
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))
        return;
    if (compound && Array.isArray(value)) {
        value.forEach(item => ruleTerm(item, { compound: true }));
        return;
    }
    fail('Rule terms cannot construct functions or structured values');
}
export function compileRules(wires, { catalog, pattern, ordered, own, target }) {
    const ruleWires = wires.filter(wire => wire.type.startsWith('rule.'));
    const errors = validateWires(ruleWires, knowledgeSchemas, { allowVariables: true });
    if (errors.length)
        fail(errors.join('; '));
    for (const wire of ruleWires)
        for (const [key, value] of Object.entries(wire)) {
            if (['id', 'type'].includes(key))
                continue;
            if (Array.isArray(value))
                fail('@' + wire.id.$ref + ': repeated rule field ' + key);
            if (isVar(value) && !(wire.type === 'rule.guard' && ['left', 'right'].includes(key)))
                fail('@' + wire.id.$ref + ': variable in rule metadata ' + key);
        }
    const rules = [], names = new Set();
    for (const wire of ruleWires.filter(wire => wire.type === 'rule.spec')) {
        if (typeof wire.name !== 'string' || !wire.name.trim() || /\s/u.test(wire.name) || names.has(wire.name))
            fail('Invalid or duplicate rule name ' + String(wire.name));
        names.add(wire.name);
        const id = wire.id.$ref;
        const needs = ordered(own('rule.when', 'rule', id), 'rule body ' + id).map(row => pattern(row.pattern));
        if (!needs.length)
            fail('Rule ' + wire.name + ' needs at least one confirmed body fact');
        const conclusions = own('rule.then', 'rule', id);
        if (conclusions.length !== 1)
            fail('Rule ' + wire.name + ' must have exactly one head');
        const head = pattern(conclusions[0].pattern), definition = catalog.facts.get(head.concept);
        if (!definition || definition.mode !== 'derived')
            fail('Rule head ' + head.concept + ' must have fact mode derived');
        for (const key of definition.keys)
            if (!Object.hasOwn(head, key))
                fail('Rule ' + wire.name + ' head is missing identity ' + key);
        for (const [key, slot] of Object.entries(definition.slots))
            if (slot.required && !Object.hasOwn(head, key))
                fail('Rule ' + wire.name + ' head is missing required role ' + key);
        for (const fact of [...needs, head])
            for (const value of Object.values(fact))
                ruleTerm(value, { compound: true });
        const guards = ordered(own('rule.guard', 'rule', id), 'rule guards ' + id).map(row => {
            if (!operators.has(row.operator))
                fail('Unknown rule guard operator ' + String(row.operator));
            ruleTerm(row.left);
            ruleTerm(row.right);
            return { operator: row.operator, left: clone(row.left), right: clone(row.right) };
        });
        const bound = variables(needs);
        for (const variable of variables([head, ...guards]))
            if (!bound.has(variable))
                fail('Rule ' + wire.name + ' has an unbound head/guard variable ?' + variable);
        rules.push({ id, name: wire.name, needs, head, guards, ...(wire.description ? { description: wire.description } : {}) });
    }
    for (const wire of ruleWires)
        if (wire.type !== 'rule.spec')
            target(wire.rule, 'rule.spec', 'Rule owner');
    return rules;
}
function unknown(value) {
    if (isVar(value) || isRef(value))
        return true;
    if (opaque(value))
        return false;
    return value !== null && typeof value === 'object' && Object.values(value).some(unknown);
}
const native = value => opaque(value) ? value.$data : value;
const equal = (left, right) => stableKey(native(left)) === stableKey(native(right));
/** Numeric comparisons never coerce text. Explicitly absent premises are not synthesized. */
export function guardsHold(guards, env = new Map(), { optimistic = false } = {}) {
    for (const guard of guards) {
        if (!operators.has(guard.operator))
            fail('Unknown rule guard operator ' + String(guard.operator));
        const left = subst(guard.left, env), right = subst(guard.right, env);
        if (unknown(left) || unknown(right)) {
            if (optimistic)
                continue;
            return false;
        }
        const a = native(left), b = native(right);
        let holds;
        if (guard.operator === 'eq')
            holds = equal(left, right);
        else if (guard.operator === 'ne')
            holds = !equal(left, right);
        else if (guard.operator === 'member')
            holds = Array.isArray(b) && b.some(item => equal(left, item));
        else if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b))
            holds = false;
        else if (guard.operator === 'lt')
            holds = a < b;
        else if (guard.operator === 'le')
            holds = a <= b;
        else if (guard.operator === 'gt')
            holds = a > b;
        else
            holds = a >= b;
        if (!holds)
            return false;
    }
    return true;
}
