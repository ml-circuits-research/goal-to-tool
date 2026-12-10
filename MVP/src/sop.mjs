/** Executable, intentionally small SOP-Lang surface syntax. No eval. */
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const RESERVED = new Set(['__proto__', 'prototype', 'constructor', 'id', 'type']);
export class SopError extends Error {
    constructor(message, line = null) {
        super(line === null ? message : `Line ${line}: ${message}`);
        this.name = 'SopError';
        this.line = line;
    }
}
function tokenize(line, number) {
    const out = [];
    let i = 0;
    while (i < line.length) {
        while (/\s/.test(line[i] ?? '') && i < line.length)
            i++;
        if (i === line.length || line[i] === '#')
            break;
        const begin = i;
        let quoted = false;
        let escaped = false;
        while (i < line.length) {
            const c = line[i];
            if (quoted) {
                if (escaped)
                    escaped = false;
                else if (c === '\\')
                    escaped = true;
                else if (c === '"')
                    quoted = false;
            }
            else {
                if (c === '"')
                    quoted = true;
                else if (/\s/.test(c) || c === '#')
                    break;
            }
            i++;
        }
        if (quoted)
            throw new SopError('Unclosed quoted value', number);
        out.push(line.slice(begin, i));
        if (line[i] === '#')
            break;
    }
    return out;
}
function value(token, line) {
    if (token.startsWith('"')) {
        try {
            const s = JSON.parse(token);
            if (typeof s !== 'string')
                throw 0;
            return s;
        }
        catch {
            throw new SopError(`Invalid quoted value ${token}`, line);
        }
    }
    if (token.startsWith('$') || token.startsWith('?')) {
        if (!NAME.test(token.slice(1)))
            throw new SopError(`Invalid reference/variable ${token}`, line);
        return token[0] === '$' ? { $ref: token.slice(1) } : { $var: token.slice(1) };
    }
    if (token === 'true')
        return true;
    if (token === 'false')
        return false;
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
        const n = Number(token);
        if (!Number.isFinite(n))
            throw new SopError('Non-finite number', line);
        return n;
    }
    if (!token || /[="\[\]{}]/.test(token))
        throw new SopError(`Unsupported value ${token}`, line);
    return token;
}
export function parseSop(text) {
    if (typeof text !== 'string')
        throw new SopError('SOP source must be text');
    const wires = [], sourceLocations = {}, ids = new Set();
    for (const [offset, line] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
        const n = offset + 1, ts = tokenize(line, n);
        if (!ts.length)
            continue;
        if (!ts[0].startsWith('@') || !NAME.test(ts[0].slice(1)))
            throw new SopError('Expected @wireId', n);
        if (!NAME.test(ts[1] ?? ''))
            throw new SopError('Expected wire type', n);
        const id = ts[0].slice(1);
        if (ids.has(id))
            throw new SopError(`Duplicate wire ID ${id}`, n);
        ids.add(id);
        const wire = { id: { $ref: id }, type: ts[1] };
        for (const token of ts.slice(2)) {
            const at = token.indexOf('=');
            if (at < 1)
                throw new SopError(`Expected key=value, got ${token}`, n);
            const key = token.slice(0, at);
            if (!NAME.test(key) || RESERVED.has(key))
                throw new SopError(`Invalid/reserved key ${key}`, n);
            const parsedValue = value(token.slice(at + 1), n);
            if (Object.hasOwn(wire, key))
                wire[key] = Array.isArray(wire[key]) ? [...wire[key], parsedValue] : [wire[key], parsedValue];
            else
                wire[key] = parsedValue;
        }
        wires.push(wire);
        sourceLocations[id] = n;
    }
    return { wires, sourceLocations };
}
export function validateWires(wires, schemas, { allowVariables = false } = {}) {
    const errors = [];
    for (const wire of wires) {
        const name = wire.id?.$ref ?? '?', schema = schemas[wire.type];
        if (!schema) {
            errors.push(`@${name}: unknown wire type ${wire.type}`);
            continue;
        }
        const fields = schema.fields ?? {};
        for (const [key, rule] of Object.entries(fields)) {
            if (rule.required && !Object.hasOwn(wire, key))
                errors.push(`@${name}: missing ${key}`);
        }
        for (const [key, val] of Object.entries(wire)) {
            if (key === 'id' || key === 'type')
                continue;
            const rule = fields[key];
            if (!rule) {
                if (!schema.open)
                    errors.push(`@${name}: undeclared field ${key}`);
                continue;
            }
            if (val && typeof val === 'object' && '$var' in val) {
                if (!allowVariables)
                    errors.push(`@${name}: variable ${key} in a ground knowledge record`);
                continue;
            }
            const t = rule.type ?? 'any';
            const valid = t === 'any' || t === 'term' || (t === 'ref' ? val && typeof val === 'object' && typeof val.$ref === 'string' : typeof val === t);
            if (!valid)
                errors.push(`@${name}: ${key} must have type ${t}`);
            if (rule.enum && !rule.enum.some(x => JSON.stringify(x) === JSON.stringify(val)))
                errors.push(`@${name}: invalid enum value for ${key}`);
        }
    }
    return errors;
}
export function encodeValue(x) {
    if (x && typeof x === 'object' && typeof x.$ref === 'string' && Object.keys(x).length === 1)
        return `$${x.$ref}`;
    if (x && typeof x === 'object' && typeof x.$var === 'string' && Object.keys(x).length === 1)
        return `?${x.$var}`;
    if (typeof x === 'string')
        return JSON.stringify(x);
    if (typeof x === 'number' && Number.isFinite(x))
        return String(x);
    if (typeof x === 'boolean')
        return String(x);
    throw new SopError('Composite value must be lowered to an explicit literal wire');
}
export function serializeWire(wire) {
    const id = wire.id?.$ref;
    if (!NAME.test(id ?? '') || !NAME.test(wire.type ?? ''))
        throw new SopError('Invalid emitted wire identity');
    return `@${id} ${wire.type}` + Object.entries(wire).filter(([k]) => k !== 'id' && k !== 'type').flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map(item => ` ${k}=${encodeValue(item)}`)).join('');
}
export function serializeCircuit(wires) { return wires.map(serializeWire).join('\n') + (wires.length ? '\n' : ''); }
