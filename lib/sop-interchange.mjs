/** Lossless wire conversion between executable profiles and single-module SOP. */
import { catalogSchemas } from './contracts.mjs';
import { nativeSchemas } from './native-facts.mjs';
import { semanticGoalSchema } from './semantic-goal.mjs';
import { encodeValue, parseSop, serializeCircuit, validateWires } from './sop.mjs';
import { packageSchemas } from '../knowledge/knowledge-package.mjs';

const reference = id => ({ $ref: id });
// Core classifies fractional literals as decimal and exponent notation as atom.
const numericKinds = 'kind=integer kind=decimal kind=atom';
const scalarKinds = 'kind=string ' + numericKinds;
const semanticFields = Object.fromEntries(semanticGoalSchema.order.map(key => [key, { type: 'term', required: false, many: semanticGoalSchema.slots[key].many }]));
const valueCarriers = Object.fromEntries(['info', 'attachment'].map(name => ['semantic-goal.' + name, { open: false, fields: semanticFields }]));
const profiles = {
    catalog: catalogSchemas,
    knowledge: { ...packageSchemas, ...nativeSchemas, ...valueCarriers },
};

function layout(profile) {
    if (!Object.hasOwn(profiles, profile)) throw new TypeError('Unknown SOP interchange profile: ' + profile);
    const namespace = 'gtt-' + profile;
    const legacy = profiles[profile];
    const types = new Map(Object.keys(legacy).map(name => [name, namespace + '.' + name.replaceAll('.', '-')]));
    const extensionType = namespace + '.field';
    const keys = legacyType => Object.fromEntries(Object.keys(legacy[legacyType].fields).map(key => [key, key.replace(/[A-Z]/g, char => '_' + char.toLowerCase())]));
    return { namespace, legacy, types, keys, extensionType };
}

export function interchangeSchemaText(profile) {
    const { namespace, legacy, types, keys, extensionType } = layout(profile);
    const targetNames = 'type=' + namespace + '.wire';
    const openNames = 'type=' + namespace + '.extensible';
    const rows = ['@' + namespace + ' core.module name=' + namespace + ' version=1 ' + [...types.values(), extensionType].map(type => 'exports=' + type.slice(namespace.length + 1)).join(' ')];
    rows.push('@' + namespace + '.wire core.type of=' + namespace + '.wire');
    rows.push('@' + namespace + '.extensible core.type of=' + namespace + '.extensible extends=' + namespace + '.wire');
    function slot(type, key, kinds, required, many) {
        rows.push('@' + type + '.' + key + ' core.slot of=' + type + ' key=' + key + ' ' + kinds + (required ? ' present=true' : '') + (many ? ' many=true' : ''));
    }
    for (const [original, type] of types) {
        rows.push('@' + type + ' core.type of=' + type + ' extends=' + namespace + (legacy[original].open ? '.extensible' : '.wire') + ' closed=true');
        for (const [key, name] of Object.entries(keys(original))) {
            const field = legacy[original].fields[key];
            const kinds = {
                string: 'kind=string',
                number: numericKinds,
                boolean: 'enum=true enum=false',
                ref: 'kind=ref ' + targetNames,
                term: scalarKinds + ' kind=ref ' + targetNames,
            }[field.type];
            if (!kinds) throw new TypeError('Unsupported SOP field kind: ' + field.type);
            slot(type, name, kinds, field.required, field.many ?? field.type === 'term');
        }
    }
    rows.push('@' + extensionType + ' core.type of=' + extensionType + ' closed=true');
    slot(extensionType, 'owner', 'kind=ref ' + openNames, true, false);
    slot(extensionType, 'role', 'kind=string', true, false);
    slot(extensionType, 'value', scalarKinds + ' kind=ref ' + targetNames, true, true);
    return rows.join('\n') + '\n';
}

function validate(wires, schemas) {
    const errors = validateWires(wires, schemas, { allowVariables: true });
    if (errors.length) throw new TypeError(errors.join('; '));
}

export function encodeInterchangeSop(source, profile) {
    const { legacy, types, keys, extensionType } = layout(profile);
    const { wires } = parseSop(source);
    validate(wires, legacy);
    const ids = new Set(wires.map(wire => wire.id.$ref));
    let next = 0;
    const fresh = () => {
        let id;
        do { id = 'gtt_field_' + ++next; } while (ids.has(id));
        return reference(id);
    };
    const rows = [];
    for (const wire of wires) {
        const known = keys(wire.type);
        const row = { id: wire.id, type: types.get(wire.type) };
        rows.push(row);
        for (const [role, value] of Object.entries(wire)) {
            if (role === 'id' || role === 'type') continue;
            if (Object.hasOwn(known, role)) row[known[role]] = value;
            else rows.push({ id: fresh(), type: extensionType, owner: wire.id, role, value });
        }
    }
    return serializeCircuit(rows);
}

export function decodeInterchangeSop(source, profile) {
    const { legacy, types, keys, extensionType } = layout(profile);
    const { wires } = parseSop(source);
    const originalTypes = new Map([...types].map(([legacyName, interchangeName]) => [interchangeName, legacyName]));
    const decoded = new Map();
    const extensions = [];
    for (const wire of wires) {
        if (wire.type === extensionType) {
            extensions.push(wire);
            continue;
        }
        const type = originalTypes.get(wire.type);
        if (!type) throw new TypeError('Unknown SOP interchange type: ' + wire.type);
        const allowed = new Map(Object.entries(keys(type)).map(([role, key]) => [key, role]));
        const row = { id: wire.id, type };
        for (const [key, value] of Object.entries(wire)) {
            if (key === 'id' || key === 'type') continue;
            const role = allowed.get(key);
            if (!role) throw new TypeError('Unknown interchange field ' + key + ' on ' + wire.type);
            row[role] = value;
        }
        decoded.set(wire.id.$ref, row);
    }
    for (const { owner, role, value, ...rest } of extensions) {
        const parent = decoded.get(owner?.$ref);
        if (Object.keys(rest).length !== 2 || !parent || !legacy[parent.type].open || typeof role !== 'string' ||
            !/^[A-Za-z_][A-Za-z0-9_.-]*$/u.test(role) || ['__proto__', 'constructor', 'prototype'].includes(role) ||
            Object.hasOwn(parent, role) || Object.hasOwn(legacy[parent.type].fields, role) || value === undefined)
            throw new TypeError('Invalid interchange field for ' + String(role));
        parent[role] = value;
    }
    const rows = [...decoded.values()];
    validate(rows, legacy);
    for (const row of rows) for (const value of Object.values(row)) {
        for (const item of Array.isArray(value) ? value : [value]) {
            if (item?.$ref && !decoded.has(item.$ref)) throw new TypeError('Unknown wire reference ' + encodeValue(item));
        }
    }
    return serializeCircuit(rows);
}

/** Recognize an interchange file at a boundary that also accepts legacy SOP. */
export function readInterchangeSop(source, profile) {
    const first = source.split('\n').find(line => line.trim() && !line.trimStart().startsWith('#'));
    const namespace = 'gtt-' + profile + '.';
    const type = first?.trim().split(/\s+/, 2)[1];
    return type?.startsWith(namespace) ? decodeInterchangeSop(source, profile) : source;
}
