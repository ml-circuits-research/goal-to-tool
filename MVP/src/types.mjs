/** Named finite data types. Definitions are SOP metadata, never executable predicates. */
import { isData, unboxData, isRef, isVar } from './terms.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const typeSchemas = {
    'type.spec': shape({ name: 'string', kind: 'string', base: 'string?', item: 'string?', closed: 'boolean?', minimum: 'number?', maximum: 'number?', description: 'string?' }),
    'type.enum': shape({ of: 'ref', value: 'term' }),
    'type.field': shape({ of: 'ref', name: 'string', datatype: 'string', required: 'boolean', description: 'string?' }),
    'type.option': shape({ of: 'ref', datatype: 'string' }),
};
export const BUILTIN_TYPES = new Map(['string', 'text', 'path', 'number', 'integer', 'boolean', 'null'].map(name => [name, Object.freeze({ name, kind: 'primitive' })]));
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const fail = message => { throw new TypeError(message); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const equal = (a, b) => Object.is(a, b) || (typeof a === 'number' && typeof b === 'number' && a === b);
const registryOf = types => types?.types ?? types ?? BUILTIN_TYPES;
function dataTree(value, { maxDepth = 64, maxNodes = 100000 } = {}) {
    const seen = new Set();
    let visited = 0;
    function visit(item, depth) {
        if (++visited > maxNodes || depth > maxDepth)
            return false;
        if (item === null || typeof item === 'string' || typeof item === 'boolean')
            return true;
        if (typeof item === 'number')
            return Number.isFinite(item);
        if (!Array.isArray(item) && !plain(item))
            return false;
        if (seen.has(item))
            return false;
        seen.add(item);
        const valid = Object.values(item).every(child => visit(child, depth + 1));
        seen.delete(item);
        return valid;
    }
    return visit(value, 0);
}
export function matchesDatatype(value, name, types = BUILTIN_TYPES) {
    const registry = registryOf(types);
    if (!registry.has(name))
        fail('Unknown datatype ' + name);
    if (!isData(value) && (isRef(value) || isVar(value)))
        return false;
    const native = unboxData(value);
    if (!dataTree(native))
        return false;
    function match(item, typeName, depth) {
        if (depth > 64)
            return false;
        const type = registry.get(typeName);
        if (!type)
            fail('Unknown datatype ' + typeName);
        if (type.kind === 'primitive') {
            if (['string', 'text', 'path'].includes(type.name))
                return typeof item === 'string';
            if (type.name === 'number')
                return typeof item === 'number' && Number.isFinite(item);
            if (type.name === 'integer')
                return Number.isSafeInteger(item);
            if (type.name === 'boolean')
                return typeof item === 'boolean';
            return item === null;
        }
        if (type.kind === 'scalar')
            return match(item, type.base, depth + 1) && (type.minimum === undefined || item >= type.minimum) && (type.maximum === undefined || item <= type.maximum) && (!type.values.length || type.values.some(value => equal(value, item)));
        if (type.kind === 'union')
            return type.options.some(option => match(item, option, depth + 1));
        if (type.kind === 'list')
            return Array.isArray(item) && item.length >= type.minimum && item.length <= type.maximum && item.every(child => match(child, type.item, depth + 1));
        if (!plain(item))
            return false;
        for (const [key, field] of type.fields)
            if ((field.required && !Object.hasOwn(item, key)) || (Object.hasOwn(item, key) && !match(item[key], field.datatype, depth + 1)))
                return false;
        return !type.closed || Object.keys(item).every(key => type.fields.has(key));
    }
    return match(native, name, 0);
}
export function loadTypes(wires) {
    const registry = new Map(BUILTIN_TYPES), definitions = new Map();
    for (const wire of wires.filter(w => w.type === 'type.spec')) {
        if (!NAME.test(wire.name) || registry.has(wire.name) || !['scalar', 'record', 'list', 'union'].includes(wire.kind))
            fail('Invalid or duplicate datatype ' + wire.name);
        const type = { name: wire.name, kind: wire.kind, id: wire.id.$ref, description: wire.description };
        registry.set(type.name, type);
        definitions.set(type.id, { wire, type });
    }
    const children = (id, kind) => wires.filter(w => w.type === kind && w.of?.$ref === id);
    for (const wire of wires.filter(w => ['type.enum', 'type.field', 'type.option'].includes(w.type)))
        if (!definitions.has(wire.of?.$ref))
            fail('Unknown datatype owner');
    for (const { wire, type } of definitions.values()) {
        const enums = children(type.id, 'type.enum'), fields = children(type.id, 'type.field'), options = children(type.id, 'type.option');
        const allowed = { scalar: ['base', 'minimum', 'maximum'], record: ['closed'], list: ['item', 'minimum', 'maximum'], union: [] }[type.kind];
        for (const key of ['base', 'item', 'closed', 'minimum', 'maximum'])
            if (Object.hasOwn(wire, key) && !allowed.includes(key))
                fail('Datatype ' + type.name + ' cannot declare ' + key);
        if ((enums.length && type.kind !== 'scalar') || (fields.length && type.kind !== 'record') || (options.length && type.kind !== 'union'))
            fail('Datatype child does not match its kind');
        if (type.kind === 'scalar') {
            if (typeof wire.base !== 'string')
                fail('Scalar datatype requires base');
            type.base = wire.base;
            type.values = [];
            for (const row of enums) {
                if (row.value !== null && !['string', 'number', 'boolean'].includes(typeof row.value))
                    fail('Enum members must be scalar literals');
                if (type.values.some(v => equal(v, row.value)))
                    fail('Duplicate enum member');
                type.values.push(row.value);
            }
            for (const key of ['minimum', 'maximum'])
                if (Object.hasOwn(wire, key)) {
                    if (!Number.isFinite(wire[key]))
                        fail('A scalar range must be finite');
                    type[key] = wire[key];
                }
            if (type.minimum !== undefined && type.maximum !== undefined && type.minimum > type.maximum)
                fail('Invalid scalar range');
        }
        else if (type.kind === 'record') {
            type.closed = wire.closed ?? true;
            type.fields = new Map();
            for (const row of fields) {
                if (typeof row.name !== 'string' || type.fields.has(row.name))
                    fail('Invalid or duplicate record field');
                type.fields.set(row.name, { datatype: row.datatype, required: row.required, ...(row.description ? { description: row.description } : {}) });
            }
        }
        else if (type.kind === 'list') {
            if (typeof wire.item !== 'string')
                fail('List datatype requires item');
            type.item = wire.item;
            type.minimum = wire.minimum ?? 0;
            type.maximum = wire.maximum ?? Infinity;
            if (!Number.isSafeInteger(type.minimum) || type.minimum < 0 || (type.maximum !== Infinity && !Number.isSafeInteger(type.maximum)) || type.maximum < type.minimum)
                fail('Invalid list length range');
        }
        else {
            type.options = options.map(row => row.datatype);
            if (!type.options.length || new Set(type.options).size !== type.options.length)
                fail('A union needs distinct alternatives');
        }
    }
    const done = new Set(), active = new Set();
    function check(name) {
        const type = registry.get(name);
        if (!type)
            fail('Unknown datatype ' + name);
        if (done.has(name))
            return;
        if (active.has(name))
            fail('Recursive datatype definitions are not supported');
        active.add(name);
        const references = type.kind === 'scalar' ? [type.base] : type.kind === 'list' ? [type.item] : type.kind === 'record' ? [...type.fields.values()].map(field => field.datatype) : type.kind === 'union' ? type.options : [];
        references.forEach(check);
        if (type.kind === 'scalar') {
            let base = registry.get(type.base);
            while (base.kind === 'scalar')
                base = registry.get(base.base);
            if (base.kind !== 'primitive')
                fail('A scalar refinement requires a primitive base');
            if ((type.minimum !== undefined || type.maximum !== undefined) && !['integer', 'number'].includes(base.name))
                fail('Numeric bounds require a numeric base');
            for (const value of type.values)
                if (!matchesDatatype(value, type.base, registry) || (type.minimum !== undefined && value < type.minimum) || (type.maximum !== undefined && value > type.maximum))
                    fail('Enum member violates its base datatype or range');
            if (!typesCompatible([name], registry))
                fail('Datatype has an empty value range: ' + name);
        }
        active.delete(name);
        done.add(name);
    }
    for (const name of registry.keys())
        check(name);
    return registry;
}
/** Decide whether finite, nonrecursive datatype constraints admit a shared value. */
export function typesCompatible(names, types = BUILTIN_TYPES) {
    const registry = registryOf(types);
    let branches = 0;
    const scalarInfo = name => { const t = registry.get(name); if (t.kind === 'primitive')
        return { primitive: t.name, minimum: -Infinity, maximum: Infinity, values: [] }; if (t.kind !== 'scalar')
        return null; const base = scalarInfo(t.base); return { ...base, minimum: Math.max(base.minimum, t.minimum ?? -Infinity), maximum: Math.min(base.maximum, t.maximum ?? Infinity), values: t.values.length ? t.values : base.values }; };
    function possible(group, depth = 0) {
        if (depth > 64 || ++branches > 4096)
            fail('Datatype compatibility budget exhausted');
        const descriptors = group.map(name => { const t = registry.get(name); if (!t)
            fail('Unknown datatype ' + name); return t; });
        const choice = descriptors.findIndex(t => t.kind === 'union');
        if (choice >= 0)
            return descriptors[choice].options.some(option => possible(group.map((name, index) => index === choice ? option : name), depth + 1));
        const family = t => t.kind === 'primitive' || t.kind === 'scalar' ? 'scalar' : t.kind;
        if (!descriptors.every(t => family(t) === family(descriptors[0])))
            return false;
        if (family(descriptors[0]) === 'scalar') {
            const info = group.map(scalarInfo), kind = t => ['string', 'text', 'path'].includes(t.primitive) ? 'string' : ['integer', 'number'].includes(t.primitive) ? 'number' : t.primitive;
            if (!info.every(t => kind(t) === kind(info[0])))
                return false;
            const enumeration = info.find(t => t.values.length);
            if (enumeration)
                return enumeration.values.some(value => group.every(name => matchesDatatype(value, name, registry)));
            if (kind(info[0]) !== 'number')
                return true;
            let minimum = Math.max(...info.map(t => t.minimum)), maximum = Math.min(...info.map(t => t.maximum));
            if (info.some(t => t.primitive === 'integer')) {
                minimum = Math.max(Math.ceil(minimum), -Number.MAX_SAFE_INTEGER);
                maximum = Math.min(Math.floor(maximum), Number.MAX_SAFE_INTEGER);
            }
            return minimum <= maximum;
        }
        if (family(descriptors[0]) === 'list') {
            const minimum = Math.max(...descriptors.map(t => t.minimum)), maximum = Math.min(...descriptors.map(t => t.maximum));
            return minimum <= maximum && (minimum === 0 || possible(descriptors.map(t => t.item), depth + 1));
        }
        const required = new Set(descriptors.flatMap(t => [...t.fields].filter(([, f]) => f.required).map(([name]) => name)));
        for (const key of required) {
            if (descriptors.some(t => t.closed && !t.fields.has(key)))
                return false;
            const fieldTypes = descriptors.filter(t => t.fields.has(key)).map(t => t.fields.get(key).datatype);
            if (!possible(fieldTypes, depth + 1))
                return false;
        }
        return true;
    }
    return names.length ? possible([...new Set(names)]) : true;
}
