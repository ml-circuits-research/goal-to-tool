/** Lossless finite literal values carried by ordinary semantic-goal wires. */
import { semanticGoalSchema, checkSemanticGoal } from './semantic-goal.mjs';
import { isRef, isVar, isData, unboxData, clone } from './terms.mjs';
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const ref = id => ({ $ref: id });
const asId = value => typeof value === 'string' ? value : value?.$ref;
const atomSet = key => new Set(key === 'quantity' ? ['all', 'some', 'none', 'several', 'more', 'less', 'asked'] : key === 'speaker' ? ['assistant', 'system', 'user'] : ['user', 'assistant', 'asked']);
function encode(key, value, literal = false) {
    const slot = semanticGoalSchema.slots[key];
    if (!slot)
        throw Error('Unknown semantic-goal slot ' + key);
    if (isRef(value)) {
        if (!slot.kinds.includes('ref') || !NAME.test(value.$ref))
            throw Error('Invalid semantic reference for ' + key);
        return '$' + value.$ref;
    }
    if (isVar(value))
        throw Error('An observed semantic-goal circuit must be ground');
    if (slot.options.length) {
        if (!slot.options.includes(value))
            throw Error('Invalid semantic enum ' + key);
        return value;
    }
    if (typeof value === 'number') {
        if (!Number.isSafeInteger(value) || !slot.kinds.includes('integer'))
            throw Error('Semantic role ' + key + ' cannot encode this number');
        return String(value);
    }
    if (typeof value === 'string') {
        if (key === 'inferred' && /^[a-z_]+$/u.test(value)) return value;
        if (!literal && slot.kinds.includes('atom') && atomSet(key).has(value))
            return value;
        if (!slot.kinds.includes('string'))
            throw Error('Semantic role ' + key + ' cannot encode this string');
        return JSON.stringify(value);
    }
    throw Error('Unsupported semantic value at ' + key);
}
export function emitSemantic(wires, { sourceText = '' } = {}) {
    const rows = [];
    // Rewrites preserve lexical content, notably name="asked" versus name=asked.
    // New literal values should be lowered through createValueWriter.lower.
    const lexical = new Map(sourceText ? checkSemanticGoal(sourceText, { mode: 'context' }).wires.map(w => [w.id, w.slots]) : []);
    for (const original of wires) {
        const wire = clone(original), identity = asId(wire.id), type = wire.type ?? 'semantic-goal.info';
        if (!NAME.test(identity ?? '') || !semanticGoalSchema.types.includes(type))
            throw Error('Invalid semantic wire identity/type');
        if (wire.polarity === 'positive')
            delete wire.polarity;
        for (const key of Object.keys(wire))
            if (!['id', 'type'].includes(key) && !semanticGoalSchema.order.includes(key))
                throw Error('Undeclared semantic role ' + key);
        const pieces = [];
        for (const key of semanticGoalSchema.order)
            if (Object.hasOwn(wire, key)) {
                const values = Array.isArray(wire[key]) ? wire[key] : [wire[key]];
                if (values.length > 1 && !semanticGoalSchema.slots[key].many)
                    throw Error('Repeated scalar semantic role ' + key);
                const prior = (lexical.get(identity) ?? []).filter(slot => slot.key === key);
                pieces.push(...values.map((value, index) => key + '=' + encode(key, value, prior[index]?.kind === 'string')));
            }
        rows.push('@' + identity + ' ' + type + (pieces.length ? ' ' + pieces.join(' ') : ''));
    }
    return rows.join('\n') + (rows.length ? '\n' : '');
}
export function createValueWriter(prefix = 'value', { maxDepth = 48, maxNodes = 100000 } = {}) {
    if (!NAME.test(prefix))
        throw Error('Invalid value prefix');
    const wires = [], active = new Set();
    let serial = 0;
    const fresh = () => { if (++serial > maxNodes)
        throw Error('Literal value node budget exhausted'); return prefix + '_' + serial; };
    function visit(value, depth, literal = false) {
        if (depth > maxDepth)
            throw Error('Literal value depth budget exhausted');
        if (isData(value) && !literal) {
            value = unboxData(value);
            literal = true;
        }
        if (!literal && (isRef(value) || isVar(value)))
            throw Error('Values must contain ground normalized data');
        const id = fresh(), wire = { id: ref(id), type: 'semantic-goal.info' };
        wires.push(wire);
        if (value === null)
            wire.concept = 'value-null';
        else if (typeof value === 'string')
            Object.assign(wire, value.length ? { type: 'semantic-goal.attachment', concept: 'text', text: value } : { concept: 'text', quantity: 0 });
        else if (typeof value === 'boolean')
            Object.assign(wire, { concept: 'boolean', property: String(value) });
        else if (typeof value === 'number' && Number.isFinite(value))
            Object.assign(wire, { concept: 'number', property: String(value) });
        else if (value && typeof value === 'object') {
            if (active.has(value))
                throw Error('Cyclic literal value');
            active.add(value);
            const array = Array.isArray(value), entries = array ? value.map((item, index) => [index, item]) : Object.entries(value);
            if (!array && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
                throw Error('Literal records must be plain records');
            Object.assign(wire, { concept: array ? 'value-list' : 'value-record', quantity: entries.length });
            const children = [];
            for (const [key, item] of entries) {
                const childId = fresh(), child = { id: ref(childId), type: 'semantic-goal.info', concept: array ? 'value-item' : 'value-field' };
                wires.push(child);
                children.push(ref(childId));
                if (array)
                    child.quantity = key + 1;
                else
                    child.property = lower('property', String(key), depth + 1, true);
                child.theme = lower('theme', item, depth + 1, true);
            }
            if (children.length)
                wire.theme = children;
            active.delete(value);
        }
        else
            throw Error('Unsupported literal value');
        return ref(id);
    }
    function lower(role, value, depth = 0, literal = false) {
        const slot = semanticGoalSchema.slots[role];
        if (!slot)
            throw Error('Unknown semantic-goal slot ' + role);
        const directString = typeof value === 'string' && value.length > 0 && !/\s/u.test(value) && !(slot.kinds.includes('atom') && atomSet(role).has(value));
        const directNumber = typeof value === 'number' && Number.isSafeInteger(value) && slot.kinds.includes('integer');
        if (directString || directNumber)
            return value;
        if (!slot.kinds.includes('ref'))
            throw Error('Typed value needs a reference-capable semantic role: ' + role);
        return visit(value, depth, literal);
    }
    return { wires, write: value => visit(value, 0), lower: (role, value) => lower(role, value) };
}
/** Decode only literal carriers; ordinary domain entities return handled=false. */
export function decodeValueReference(reference, wires, { used = new Set(), maxDepth = 48, maxNodes = 100000, maxValueCells = 100000 } = {}) {
    const identity = asId(reference);
    if (typeof identity !== 'string' || !NAME.test(identity))
        throw Error('Expected a value reference');
    const byId = wires instanceof Map ? wires : new Map(wires.map(w => [asId(w.id), w])), active = new Set(), memo = new Map();
    let visited = 0;
    const allowed = (wire, keys) => { if (!Object.keys(wire).every(key => ['id', 'type', 'concept', ...keys].includes(key)))
        throw Error('Malformed literal value carrier'); };
    const many = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
    function value(item, depth) { if (Array.isArray(item))
        throw Error('A literal field has exactly one value'); if (isRef(item)) {
        const result = visit(item.$ref, depth + 1);
        if (!result.handled)
            throw Error('Literal values cannot reference domain facts or executable goals');
        return result;
    } if (item === null || ['string', 'number', 'boolean'].includes(typeof item))
        return { handled: true, value: item, cells: 1 }; throw Error('Malformed literal field'); }
    function visit(id, depth) {
        if (depth > maxDepth || ++visited > maxNodes)
            throw Error('Literal value decoding budget exhausted');
        if (active.has(id))
            throw Error('Cyclic literal value references');
        if (memo.has(id))
            return memo.get(id);
        const wire = byId.get(id);
        if (!wire)
            throw Error('Missing value reference ' + id);
        let result;
        if (wire.type === 'semantic-goal.attachment') {
            if (typeof wire.text !== 'string')
                throw Error('Malformed attachment value');
            result = { handled: true, value: wire.text, cells: 1 };
        }
        else if (wire.type !== 'semantic-goal.info')
            return { handled: false };
        else if (wire.concept === 'text' && wire.quantity === 0) {
            allowed(wire, ['quantity']);
            result = { handled: true, value: '', cells: 1 };
        }
        else if (['boolean', 'number'].includes(wire.concept) && Object.hasOwn(wire, 'property')) {
            allowed(wire, ['property']);
            if (typeof wire.property !== 'string')
                throw Error('Malformed typed value carrier');
            if (wire.concept === 'boolean') {
                if (!['true', 'false'].includes(wire.property))
                    throw Error('Invalid Boolean value carrier');
                result = { handled: true, value: wire.property === 'true', cells: 1 };
            }
            else {
                if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(wire.property) || !Number.isFinite(Number(wire.property)))
                    throw Error('Invalid numeric value carrier');
                result = { handled: true, value: Number(wire.property), cells: 1 };
            }
        }
        else if (wire.concept === 'value-null') {
            allowed(wire, []);
            result = { handled: true, value: null, cells: 1 };
        }
        else if (['value-list', 'value-record'].includes(wire.concept)) {
            allowed(wire, ['quantity', 'theme']);
            const links = many(wire.theme), array = wire.concept === 'value-list';
            if (!Number.isSafeInteger(wire.quantity) || wire.quantity < 0 || wire.quantity !== links.length)
                throw Error('Literal collection count mismatch');
            active.add(id);
            const entries = new Map();
            let cells = 1;
            for (const link of links) {
                if (!isRef(link))
                    throw Error('Literal collections require entry references');
                const entry = byId.get(link.$ref);
                if (!entry || entry.type !== 'semantic-goal.info' || entry.concept !== (array ? 'value-item' : 'value-field'))
                    throw Error('Malformed literal collection entry');
                allowed(entry, array ? ['quantity', 'theme'] : ['property', 'theme']);
                if (!Object.hasOwn(entry, 'theme'))
                    throw Error('Literal entry lacks a value');
                let key;
                if (array) {
                    key = entry.quantity;
                    if (!Number.isSafeInteger(key) || key < 1 || key > wire.quantity)
                        throw Error('Invalid literal list position');
                }
                else {
                    if (!Object.hasOwn(entry, 'property'))
                        throw Error('Literal record field lacks a key');
                    const decoded = value(entry.property, depth + 1);
                    key = unboxData(decoded.value);
                    cells += decoded.cells;
                    if (typeof key !== 'string')
                        throw Error('Literal record keys must be text');
                }
                if (entries.has(key))
                    throw Error('Duplicate literal collection key');
                used.add(link.$ref);
                const decoded = value(entry.theme, depth + 1);
                entries.set(key, unboxData(decoded.value));
                cells += decoded.cells;
                if (cells > maxValueCells)
                    throw Error('Expanded literal value budget exhausted');
            }
            active.delete(id);
            const native = array ? Array.from({ length: wire.quantity }, (_, index) => entries.get(index + 1)) : Object.fromEntries(entries);
            result = { handled: true, value: { $data: native }, cells };
        }
        else if (['value-field', 'value-item'].includes(wire.concept))
            throw Error('A literal entry must belong to a collection');
        else
            return { handled: false };
        used.add(id);
        memo.set(id, result);
        return result;
    }
    const result = visit(identity, 0);
    return result.handled ? { handled: true, value: result.value } : { handled: false };
}
