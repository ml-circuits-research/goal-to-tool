/** Internal terms used by the SOP synthesis kernel. No string is code. */
const own = (x, key) => Object.prototype.hasOwnProperty.call(x, key);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
/** Structured application data is opaque to symbolic variable/reference operations. */
export const isData = x => object(x) && Object.keys(x).length === 1 && own(x, '$data');
export function data(value) {
    if (value === null || typeof value !== 'object')
        return value;
    const seen = new Set();
    function literal(item) {
        if (item === null || typeof item === 'string' || typeof item === 'boolean')
            return item;
        if (typeof item === 'number' && Number.isFinite(item))
            return item;
        if (!item || typeof item !== 'object')
            throw new TypeError('Unsupported application data value');
        if (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null)
            throw new TypeError('Application data must use plain records, not class instances');
        if (seen.has(item))
            throw new TypeError('Cyclic application data');
        seen.add(item);
        const result = Array.isArray(item) ? item.map(literal) : Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, literal(entry)]));
        seen.delete(item);
        return result;
    }
    return { $data: literal(value) };
}
export const unboxData = value => isData(value) ? clone(value.$data) : value;
export const v = name => ({ $var: String(name) });
export const ref = id => ({ $ref: String(id) });
export const call = (name, args = {}) => ({ $call: String(name), args });
export const isVar = x => object(x) && Object.keys(x).length === 1 && own(x, '$var') && typeof x.$var === 'string';
export const isRef = x => object(x) && Object.keys(x).length === 1 && own(x, '$ref') && typeof x.$ref === 'string';
export const isCall = x => object(x) && typeof x.$call === 'string' && object(x.args);
export function walk(x, env = new Map()) {
    const seen = new Set();
    while (isVar(x) && env.has(x.$var)) {
        if (seen.has(x.$var))
            throw new Error('Cyclic variable environment');
        seen.add(x.$var);
        x = env.get(x.$var);
    }
    return x;
}
export function subst(x, env = new Map()) {
    x = walk(x, env);
    if (isData(x))
        return clone(x);
    if (isVar(x))
        return v(x.$var);
    if (Array.isArray(x))
        return x.map(value => subst(value, env));
    if (object(x))
        return Object.fromEntries(Object.entries(x).map(([key, value]) => [key, subst(value, env)]));
    return x;
}
function occurs(name, x, env) {
    x = walk(x, env);
    if (isData(x))
        return false;
    if (isVar(x))
        return x.$var === name;
    if (Array.isArray(x))
        return x.some(value => occurs(name, value, env));
    if (object(x))
        return Object.values(x).some(value => occurs(name, value, env));
    return false;
}
/** Mutates env; callers must discard that branch's environment on failure. */
export function unify(a, b, env = new Map()) {
    a = walk(a, env);
    b = walk(b, env);
    if (Object.is(a, b) || (typeof a === 'number' && typeof b === 'number' && a === b))
        return true;
    if (isVar(a)) {
        if (isVar(b) && a.$var === b.$var)
            return true;
        if (occurs(a.$var, b, env))
            return false;
        env.set(a.$var, b);
        return true;
    }
    if (isVar(b))
        return unify(b, a, env);
    if (isData(a) || isData(b))
        return isData(a) && isData(b) && stableKey(a.$data) === stableKey(b.$data);
    if (Array.isArray(a) || Array.isArray(b)) {
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => unify(value, b[i], env));
    }
    if (object(a) && object(b)) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every(key => own(b, key) && unify(a[key], b[key], env));
    }
    return false;
}
/** Record projection is deliberately directional; nested values unify exactly. */
export function matchRecord(goal, provider, env = new Map()) {
    if (!object(goal) || !object(provider) || isVar(goal) || isVar(provider))
        return false;
    return Object.keys(goal).every(key => own(provider, key) && unify(goal[key], provider[key], env));
}
export function freshen(x, suffix) {
    if (isData(x))
        return clone(x);
    if (isVar(x))
        return v(`${x.$var}@${suffix}`);
    if (Array.isArray(x))
        return x.map(value => freshen(value, suffix));
    if (object(x))
        return Object.fromEntries(Object.entries(x).map(([key, value]) => [key, freshen(value, suffix)]));
    return x;
}
export function isGround(x) {
    if (isData(x))
        return true;
    if (isVar(x))
        return false;
    if (Array.isArray(x))
        return x.every(isGround);
    return !object(x) || Object.values(x).every(isGround);
}
/** Canonical keys are structural, never based on printed variable names alone. */
export function stableKey(x) {
    if (x === undefined)
        return 'undefined';
    if (x === null)
        return 'null';
    if (typeof x === 'number') {
        if (!Number.isFinite(x))
            throw new Error('Non-finite term value');
        return JSON.stringify(x === 0 ? 0 : x);
    }
    if (typeof x === 'string' || typeof x === 'boolean')
        return JSON.stringify(x);
    if (Array.isArray(x))
        return `[${x.map(stableKey).join(',')}]`;
    if (object(x))
        return `{${Object.keys(x).sort().map(key => `${JSON.stringify(key)}:${stableKey(x[key])}`).join(',')}}`;
    throw new Error(`Unsupported term value: ${typeof x}`);
}
/** Alpha-equivalence key: variable aliases are retained, names are normalized. */
export function variantKey(x) {
    const variables = new Map();
    function normalize(value) {
        if (isData(value))
            return clone(value);
        if (isVar(value)) {
            if (!variables.has(value.$var))
                variables.set(value.$var, variables.size);
            return v(`v${variables.get(value.$var)}`);
        }
        if (Array.isArray(value))
            return value.map(normalize);
        if (object(value))
            return Object.fromEntries(Object.keys(value).sort().map(key => [key, normalize(value[key])]));
        return value;
    }
    return stableKey(normalize(x));
}
export function clone(x) {
    if (Array.isArray(x))
        return x.map(clone);
    if (object(x)) {
        if (Object.getPrototypeOf(x) !== Object.prototype && Object.getPrototypeOf(x) !== null)
            throw new TypeError('Terms and application data must use plain records');
        return Object.fromEntries(Object.entries(x).map(([key, value]) => [key, clone(value)]));
    }
    return x;
}
