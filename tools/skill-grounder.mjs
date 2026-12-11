import { checkSemanticGoal, semanticGoalSchema } from '../lib/semantic-goal.mjs';
import { parseSop, validateWires } from '../lib/sop.mjs';
import { isRef, stableKey, unboxData } from '../lib/terms.mjs';
import { decodeValueReference } from '../lib/values.mjs';
import { cognitiveRequest, defaultTools } from './default/index.mjs';

const schema = fields => ({
    open: false,
    fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, {
        type: type.replace(/\?$/, ''), required: !type.endsWith('?'),
    }])),
});
export const skillSchemas = {
    'skill.spec': schema({ name: 'string', action: 'term', tool: 'string', intent: 'string?', required: 'term?', kind: 'term?', description: 'string?' }),
    'skill.match': schema({ skill: 'ref', path: 'string', value: 'term' }),
    'skill.allow': schema({ skill: 'ref', path: 'string', value: 'term' }),
    'skill.argument': schema({ skill: 'ref', parameter: 'string', path: 'string?', alternative: 'term?', value: 'term?', collect: 'boolean?' }),
};

function pathOf(source) {
    const path = source.split('.');
    if (path.length > 3 || path.some(key => !Object.hasOwn(semanticGoalSchema.slots, key) || ['given', 'depends', 'inferred'].includes(key)))
        throw new TypeError('Invalid semantic role path: ' + source);
    return path;
}

const scalar = value => ['string', 'number', 'boolean'].includes(typeof value);

function compileSkillCatalog(catalogText, definitions, nativeIntents) {
    const byName = new Map(definitions.map(definition => [definition.name, definition]));
    const { wires } = parseSop(catalogText);
    const errors = validateWires(wires, skillSchemas);
    if (errors.length) throw new TypeError(errors.join('; '));
    const skills = new Map();
    const names = new Set();
    for (const row of wires.filter(wire => wire.type === 'skill.spec')) {
        const definition = byName.get(row.tool);
        const actions = Array.isArray(row.action) ? row.action : [row.action];
        const kinds = Array.isArray(row.kind) ? row.kind : [row.kind ?? 'task'];
        if ((!definition && !(nativeIntents && row.intent)) ||
            (definition && !['pure', 'read'].includes(definition.kind)) ||
            kinds.some(kind => !['task', 'query'].includes(kind)) ||
            actions.some(value => typeof value !== 'string' || !value.trim() || /\s/u.test(value)) || names.has(row.name))
            throw new TypeError('Invalid read-only skill: ' + row.name);
        if (row.intent !== undefined && (!/^answer\.[a-z][a-z0-9.-]{0,72}$/u.test(row.intent) ||
            row.intent === row.tool || byName.has(row.intent)))
            throw new TypeError('Invalid desired fact contract: ' + row.name);
        const required = row.required === undefined ? [] : [row.required].flat();
        if (required.some(field => typeof field !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(field)) ||
            new Set(required).size !== required.length || (required.length && !row.intent) ||
            (row.intent && definition && stableKey(required.slice().sort()) !==
                stableKey(definition.inputFields.filter(field => field.required !== false).map(field => field.name).sort())))
            throw new TypeError('Invalid required fields for ' + row.name);
        names.add(row.name);
        skills.set(row.id.$ref, { name: row.name, kinds, actions, definition, tool: row.tool,
            intent: row.intent, required, matches: [], allowed: [], arguments: new Map() });
    }
    for (const row of wires.filter(wire => wire.type !== 'skill.spec')) {
        const skill = skills.get(row.skill.$ref);
        if (!skill) throw new TypeError('Unknown skill: ' + row.skill.$ref);
        if (['skill.match', 'skill.allow'].includes(row.type)) {
            if (!(row.type === 'skill.match' ? [row.value].flat().every(scalar) : scalar(row.value)))
                throw new TypeError('Skill selectors require scalar values');
            (row.type === 'skill.match' ? skill.matches : skill.allowed).push({ path: pathOf(row.path), value: row.value });
        } else {
            const parameter = skill.definition?.inputFields.find(field => field.name === row.parameter);
            if (!(parameter || !skill.definition && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(row.parameter)) ||
                skill.arguments.has(row.parameter) || Boolean(row.path) === Object.hasOwn(row, 'value') ||
                (!row.path && !scalar(row.value)) || (row.collect && !row.path))
                throw new TypeError('Invalid projection for ' + skill.name + '.' + row.parameter);
            const alternatives = row.alternative === undefined ? [] : [row.alternative].flat();
            const paths = row.path ? [row.path, ...alternatives] : [];
            if (alternatives.length && (!row.path || paths.length > 4 ||
                paths.some(path => typeof path !== 'string') || new Set(paths).size !== paths.length))
                throw new TypeError('Invalid alternative role paths for ' + skill.name + '.' + row.parameter);
            skill.arguments.set(row.parameter, { parameter: row.parameter, paths: paths.map(pathOf), value: row.value, collect: row.collect });
        }
    }
    for (const skill of skills.values())
        if (skill.required.some(field => !skill.arguments.has(field)))
            throw new TypeError('A required input has no projection in ' + skill.name);
    return { skills: [...skills.values()], byName };
}

function applySkill(skill, root, wires, byId, lexical) {
    const used = new Map([[root.id.$ref, new Set(['concept', 'agent'])]]);
    const carriers = new Set();
    function read(path, decode = false, marks = used, valueCarriers = carriers) {
        let wire = root;
        for (const [index, key] of path.entries()) {
            if (!marks.has(wire.id.$ref)) marks.set(wire.id.$ref, new Set());
            marks.get(wire.id.$ref).add(key);
            const value = wire[key];
            const last = index === path.length - 1;
            if (last) {
                if (!decode) return value;
                const terms = lexical.get(wire.id.$ref).filter(slot => slot.key === key);
                function literal(item, occurrence) {
                    if (terms[occurrence]?.kind === 'atom' && item === 'asked') return undefined;
                    if (!isRef(item)) return item;
                    const decoded = decodeValueReference(item, byId, { used: valueCarriers });
                    return decoded.handled ? unboxData(decoded.value) : undefined;
                }
                if (!Array.isArray(value)) return literal(value, 0);
                const items = value.map(literal);
                return items.includes(undefined) ? undefined : items;
            }
            if (!isRef(value))
                return path.length === index + 2 && path.at(-1) === 'concept' ? value : undefined;
            wire = byId.get(value.$ref);
            if (!wire || !['semantic-goal.info', 'semantic-goal.query'].includes(wire.type)) return undefined;
        }
    }
    if (!skill.matches.every(({ path, value }) => [value].flat().includes(read(path)))) return null;
    if (!skill.allowed.every(({ path, value }) => {
        const observed = read(path);
        return observed === undefined || observed === value;
    })) return null;
    const input = {};
    for (const { parameter, paths, value, collect } of skill.arguments.values()) {
        let actual = paths.length ? undefined : value;
        if (paths.length === 1) actual = read(paths[0], true);
        if (paths.length > 1) {
            for (const path of paths) {
                const marks = new Map(), values = new Set();
                const candidate = read(path, true, marks, values);
                if (candidate === undefined) continue;
                if (actual !== undefined) return null;
                actual = candidate;
                for (const [wire, keys] of marks) used.set(wire, new Set([...(used.get(wire) ?? []), ...keys]));
                for (const wire of values) carriers.add(wire);
            }
        }
        if (actual === undefined) continue;
        input[parameter] = collect && !Array.isArray(actual) ? [actual] : actual;
    }
    const unprojected = wires.some(wire => {
        const marks = used.get(wire.id.$ref);
        return !carriers.has(wire.id.$ref) && (!marks || Object.keys(wire).some(key => !['id', 'type', 'inferred'].includes(key) && !marks.has(key)));
    });
    if (unprojected) return null;
    const required = skill.intent ? skill.required :
        skill.definition.inputFields.filter(field => field.required).map(field => field.name);
    const missing = required.filter(field => !Object.hasOwn(input, field));
    return { skill: skill.name, tool: skill.tool, intent: skill.intent, input, missing, specificity: skill.matches.length };
}

/** Ground only validated semantic goals with explicit, catalogued role mappings. */
export function createSkillGrounder({ catalogText, definitions = defaultTools, nativeIntents = false } = {}) {
    const { skills, byName } = compileSkillCatalog(catalogText, definitions, nativeIntents);
    return function groundSkill(source) {
        const checked = checkSemanticGoal(source);
        if (!checked.ok) return { status: 'invalid_input', findings: checked.findings };
        const { wires } = parseSop(source);
        const root = wires[0];
        if (root.type === 'semantic-goal.task' && root.agent === 'assistant' && byName.has(root.concept))
            return { status: 'grounded', tool: root.concept, skill: null, requestText: source };
        if (!['semantic-goal.task', 'semantic-goal.query'].includes(root.type) ||
            (root.agent !== undefined && root.agent !== 'assistant'))
            return { status: 'unmatched' };
        const kind = root.type.slice('semantic-goal.'.length);
        const byId = new Map(wires.map(wire => [wire.id.$ref, wire]));
        const lexical = new Map(checked.wires.map(wire => [wire.id, wire.slots]));
        const matches = skills.filter(skill => skill.kinds.includes(kind) && skill.actions.includes(root.concept))
            .map(skill => applySkill(skill, root, wires, byId, lexical)).filter(Boolean)
            .sort((left, right) => right.specificity - left.specificity);
        if (!matches.length) return { status: 'unmatched' };
        const best = matches.filter(match => match.specificity === matches[0].specificity);
        if (new Set(best.map(({ tool, intent, input, missing }) => stableKey([nativeIntents && !missing.length ? intent ?? tool : tool, input]))).size > 1)
            return { status: 'ambiguous', candidates: best.map(({ skill, tool }) => ({ skill, tool })) };
        const { skill, tool, intent, input, missing } = best[0];
        const desired = nativeIntents && !missing.length ? intent : undefined;
        return { status: missing.length ? 'needs_input' : 'grounded', skill, tool, missing,
            ...(desired && {intent: desired}), requestText: cognitiveRequest(desired ?? tool, input) };
    };
}
