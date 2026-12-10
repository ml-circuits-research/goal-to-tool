import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {isRef, stableKey, unify} from '../../lib/terms.mjs';
import {readZipFiles} from '../../knowledge/zip-files.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';

const query = 'semantic-goal.query';
const tool = 'knowledge.lookup-world-fact';
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const normalized = value => typeof value === 'string' ? value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ') : '';
const identity = (domain, entity) => stableKey([domain, entity]);
const propertyKey = (domain, key) => domain + '.' + key;
const valuesBy = (map, key) => map.get(key) ?? [];
const zipEntries = ['registry.sop', 'projection.sop', 'facts.sop', 'aliases.sop', 'ATTRIBUTION.txt'];
const revision = '3b2deebd85aa6ca070b7dc2ce94ff775fc891658';
const scopes = new Set(['typical', 'class', 'definition', 'convention']);
const licenses = Object.freeze({license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/'});
const pin = 'https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/' + revision + '/';
const backend = new WeakMap();
function sourceField(row, current, legacy) {
    if (row[current] !== undefined && row[legacy] !== undefined && row[current] !== row[legacy])
        throw Error('Conflicting world fact metadata ' + current);
    return row[current] ?? row[legacy];
}

function add(map, key, value) {
    if (!map.has(key)) map.set(key, []);
    const bucket = map.get(key);
    if (!bucket.includes(value)) bucket.push(value);
}

function tree(wires) {
    if (!wires.length || wires.length > 12) return null;
    const wiresById = new Map(wires.map(wire => [wire.id.$ref, wire]));
    const seen = new Set();
    function visit(wire) {
        if (wire?.type !== query || seen.has(wire.id.$ref)) throw new Error('Expected one plain semantic query tree');
        seen.add(wire.id.$ref);
        const node = {};
        for (const [role, term] of Object.entries(wire)) {
            if (role === 'id' || role === 'type' || role === 'tense' && term === 'present') continue;
            function resolve(value) {
                return isRef(value) ? visit(wiresById.get(value.$ref)) : value;
            }
            node[role] = Array.isArray(term) ? term.map(resolve) : resolve(term);
        }
        return node;
    }
    const root = visit(wires[0]);
    return seen.size === wires.length ? root : null;
}

function entityName(value) {
    if (typeof value === 'string') return normalized(value);
    if (!value || Array.isArray(value) || typeof value !== 'object' ||
        !Object.keys(value).every(key => ['name', 'concept', 'quantity'].includes(key)) ||
        value.quantity !== undefined && ![1, 'several'].includes(value.quantity) ||
        value.name !== undefined && value.concept !== undefined) return '';
    if (value.name !== undefined && !list(value.name).every(term => typeof term === 'string')) return '';
    return normalized(value.name === undefined ? value.concept : list(value.name).join(' '));
}

function readGoal(sop) {
    if (typeof sop !== 'string' || sop.length > 8192) return null;
    try {
        if (!checkSemanticGoal(sop).ok) return null;
        return tree(parseSop(sop).wires);
    } catch {
        return null;
    }
}

function matchingSlotDatatype(policy, value) {
    if (policy.allowed.length && !policy.allowed.includes(value) ||
        policy.minimum !== undefined && !(value >= policy.minimum)) return false;
    return policy.datatype.some(kind =>
        kind === 'integer' ? Number.isSafeInteger(value) :
            kind === 'boolean' ? typeof value === 'boolean' :
                ['atom', 'string'].includes(kind) && typeof value === 'string' && value.length > 0);
}

export async function loadWorldFactsZip(bytes) {
    const files = await readZipFiles(bytes, {maxBytes: 2_000_000, maxFiles: zipEntries.length});
    if (files.size !== zipEntries.length || zipEntries.some(name => !files.has(name))) throw Error('Invalid world facts ZIP');
    const read = name => parseSop(files.get(name)).wires;
    const registry = new Map(read('registry.sop').map(row => [row.id.$ref, row]));
    const projection = read('projection.sop');
    const policies = new Map(), slots = new Map(), frames = [], entities = new Map(), attributeNames = new Map(), facts = new Map();
    for (const row of projection.filter(row => row.type === 'world.slot')) {
        const schema = registry.get(row.id.$ref);
        const datatype = list(schema?.datatype);
        const key = propertyKey(row.domain, row.key);
        if (schema?.type !== 'world.schema-slot' || row.domain !== schema.domain || row.key !== schema.key ||
            !datatype.length || !datatype.every(kind => ['atom', 'string', 'integer', 'boolean'].includes(kind)) ||
            typeof row.label !== 'string' || !scopes.has(row.scope) || policies.has(key)) throw Error('Invalid world slot declaration');
        const declaredBy = sourceField(schema, 'declared_by', 'declaredBy');
        if (typeof declaredBy !== 'string') throw Error('Missing source schema slot declaration');
        const policy = Object.freeze({...row, datatype, declaredBy, many: schema.many === true,
            allowed: list(schema.allowed), minimum: schema.minimum});
        policies.set(key, policy);
        slots.set(row.id.$ref, policy);
        add(attributeNames, normalized(row.key), policy);
    }

    const statements = read('facts.sop');
    for (const row of statements) {
        if (row.type !== 'world.entity') continue;
        const id = identity(row.domain, row.entity);
        if (!normalized(row.entity) || entities.has(id)) throw Error('Invalid duplicate or empty entity name');
        const entity = Object.freeze({domain: row.domain, name: row.entity});
        entities.set(id, entity);
    }
    const aliases = new Map();
    for (const entity of entities.values()) add(aliases, normalized(entity.name), entity);

    for (const row of read('aliases.sop')) {
        if (row.type !== 'world.lexeme' || typeof row.url !== 'string' || !row.url.startsWith(pin) || typeof row.meaning !== 'string') throw Error('Invalid world lexeme');
        const targets = row.via
            ? [entities.get(identity(row.via.replace(/\.name$/u, ''), row.meaning))]
            : [policies.get(row.meaning)];
        for (const target of targets.filter(Boolean)) for (const name of list(row.label)) {
            if (!normalized(name)) throw Error('Invalid world alias');
            add(row.via ? aliases : attributeNames, normalized(name), target);
        }
    }
    for (const row of projection) {
        if (row.type === 'world.slot') continue;
        const slot = slots.get(row.slot?.$ref);
        if (row.type === 'world.term' && slot) {
            for (const alias of list(row.alias)) add(attributeNames, normalized(alias), slot);
        } else if (row.type === 'world.frame' && Boolean(slot) !== Boolean(row.attribute)) {
            const goal = tree(parseSop(row.pattern).wires);
            if (!goal) throw Error('Invalid world semantic frame');
            if (row.kind && !['integer', 'boolean', 'noncount'].includes(row.kind))
                throw Error('Invalid world frame result kind');
            frames.push({id: row.id.$ref, goal, slot, attribute: row.attribute, kind: row.kind});
        } else throw Error('Unknown world projection declaration');
    }

    let valueCount = 0, derivedCount = 0;
    for (const row of statements) {
        if (row.type === 'world.entity') continue;
        const entity = entities.get(identity(row.domain, row.entity));
        const policy = policies.get(propertyKey(row.domain, row.slot));
        const values = list(row.value);
        const upstreamId = sourceField(row, 'upstream_id', 'upstreamId');
        const ruleUrl = sourceField(row, 'rule_url', 'ruleUrl');
        if (row.type !== 'world.fact' || !entity || !policy || typeof upstreamId !== 'string' ||
            typeof row.url !== 'string' || !row.url.startsWith(pin) || typeof row.derived !== 'boolean' ||
            !values.length || !policy.many && values.length > 1 ||
            !values.every(value => matchingSlotDatatype(policy, value)) ||
            (row.derived ? !/^rule [\w.]+$/u.test(row.source) || (typeof ruleUrl !== 'string' || !ruleUrl.startsWith(pin)) : row.source !== 'hand-core 1'))
            throw Error('Invalid source fact ' + upstreamId);
        for (const value of values) {
            add(facts, stableKey([entity.domain, entity.name, policy.key]), Object.freeze({
                value, id: upstreamId, url: row.url, source: 'SOP Knowledge Worlds · ' + row.source,
                title: 'SOP Knowledge Worlds · ' + entity.domain, sourceRevision: revision, derived: row.derived, ...licenses,
                ...(row.named && {named: row.named}), ...(ruleUrl && {ruleUrl}),
            }));
            valueCount++;
            if (row.derived) derivedCount++;
        }
    }

    function resolve(goal) {
        const matches = new Map();
        for (const frame of frames) {
            const bindings = new Map();
            if (!unify(frame.goal, goal, bindings)) continue;
            const name = entityName(bindings.get('entity'));
            if (!name || ['user', 'assistant', 'asked'].includes(name)) continue;
            const relevant = frame.slot ? [frame.slot] : valuesBy(attributeNames, normalized(bindings.get(frame.attribute)));
            for (const policy of relevant) {
                if (frame.kind === 'noncount' ? policy.datatype.includes('integer') :
                    frame.kind && !policy.datatype.includes(frame.kind)) continue;
                for (const entity of valuesBy(aliases, name)) {
                    if (policy.domain !== entity.domain) continue;
                    matches.set(stableKey([entity.domain, entity.name, policy.key]), {entity, policy, frame: frame.id});
                }
            }
        }
        return matches;
    }

    const store = Object.freeze({
        counts: Object.freeze({entities: entities.size, slots: slots.size, values: valueCount, derived: derivedCount}),
        attribution: files.get('ATTRIBUTION.txt'),
        lookup(domain, entity, slot) {
            return [...valuesBy(facts, stableKey([domain, entity, slot]))];
        },
    });
    backend.set(store, resolve);
    return store;
}

export function groundWorldFact(sop, {store, intent} = {}) {
    const goal = readGoal(sop), lookup = backend.get(store);
    const bindings = goal && lookup?.(goal);
    if (bindings?.size !== 1) return {status: 'unmatched'};
    const [{entity, policy, frame}] = bindings.values();
    return {status: 'grounded', tool, ...(intent&&{intent}), skill: 'world-attribute', requestText: cognitiveRequest(intent??tool, {sop}),
        evidence: {entity: entity.name, domain: entity.domain, slot: policy.key, frame}};
}

const unresolved = (status, summary) => result({}, summary, {status, epistemic: 'summary'});
const display = value => typeof value === 'boolean' ? value ? 'yes' : 'no' : String(value);

export function answerWorldFact(sop, {store, signal} = {}) {
    signal?.throwIfAborted();
    const goal = readGoal(sop), lookup = backend.get(store);
    if (!goal || !lookup) return unresolved('invalid', 'This lookup needs a validated world-fact question and a loaded source.');
    const bindings = lookup(goal);
    if (bindings.size !== 1) return unresolved('not-found', bindings.size ?
        'The world vocabulary has more than one interpretation for this question.' : 'The world vocabulary did not resolve this question.');
    const [{entity, policy}] = bindings.values();
    const values = store.lookup(entity.domain, entity.name, policy.key);
    if (!values.length) return unresolved('not-found', 'The source has no recorded ' + policy.label.toLowerCase() + ' for ' + entity.name + '.');
    const distinct = [...new Set(values.map(row => row.value))];
    if (distinct.length > 1 && !policy.many) return unresolved('not-found', 'The source contains conflicting values for this attribute.');
    const qualification = policy.scope === 'typical' ? ' (typical)' : '';
    return result({entity: entity.name, domain: entity.domain, attribute: policy.key, scope: policy.scope, values,
        citations: values, schemaSlot: policy.declaredBy},
        policy.label + ' for ' + entity.name + qualification + ' — ' +
        distinct.map(display).join(', ') + '. Source: SOP Knowledge Worlds.', {
            epistemic: policy.scope === 'typical' || values.some(value => value.derived) ? 'summary' : 'observed',
            evidence: values,
        });
}

export const worldFactTools = Object.freeze([{
    name: tool, family: 'knowledge', kind: 'read',
    inputFields: [field('sop', 'string', true, 'The original validated semantic-goal circuit.')],
    description: 'Look up a recorded attribute of one animal, shape, or colour.',
    semantics: 'Returns the existing value and its attributed world fact. Typical facts describe the named category.',
    sample: {input: {sop: '@g semantic-goal.query concept="habitat" possessor="elephant"'}},
    run(input, {worldFacts, signal} = {}) {
        return answerWorldFact(input?.sop, {store: worldFacts, signal});
    },
}]);
