import {stableKey} from '../../lib/terms.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';

const tool = 'procedure.world.make';
const allowedBinding = binding => !binding.from && !binding.live && !binding.history && !binding.about &&
    !binding.key && !binding.choose && !binding.choose_min && !binding.together.length && !binding.matches.length &&
    [Boolean(binding.goal), Boolean(binding.upto), binding.step.length > 0, binding.value !== undefined].filter(Boolean).length === 1 &&
    binding.step.length <= 1;
const allowedGoal = goal => !goal.from && !goal.by && !goal.kind && !goal.rel;
const token = value => typeof value === 'string' && /^[\w.-]{1,160}$/u.test(value);
const scalar = value => typeof value === 'boolean' || Number.isSafeInteger(value) ||
    typeof value === 'string' && value.length <= 160;
const evaluateToken = value => typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
const conditionsFor = (method, when, step) => method.conditions.filter(c => c.when === when && c.step === step);

/** Select only source methods whose complete role, result, condition and action dialect is understood. */
export function compileProcedures({methods, schemas}) {
    const compiled = new Map();
    const rejected = [];
    for (const method of methods) {
        const schema = schemas.get(method.world);
        const knownBindings = Object.keys(method.bind);
        const indexed = new Set(method.steps.map(step => step.n));
        // All effectful steps must have one directly registered, explicitly bounded interpretation.
        const compatible = schema && method.steps.length && method.steps.length <= 16 &&
            Object.values(method.goal).every(allowedGoal) && Object.values(method.bind).every(allowedBinding) &&
            method.conditions.every(c => ['before', 'after'].includes(c.when) && ['exists', 'absent'].includes(c.fact) &&
                knownBindings.includes(c.thing) && method.bind[c.thing].step.length === 1 && !c.other && !c.attribute && c.value === undefined &&
                (c.step === undefined || indexed.has(c.step))) &&
            method.steps.every((step, i) => {
                const shape = schema.get(step.args.find(arg => arg.role === 'kind' && !arg.attribute)?.value);
                const prior = new Set(method.steps.slice(0, i).map(row => row.n));
                return step.act === 'make' && !step.expand && !step.optional && shape &&
                    (!step.each || method.bind[step.each]?.upto) && step.after.every(n => prior.has(n)) &&
                    new Set(step.args.map(arg => arg.attribute ?? arg.role)).size === step.args.length &&
                    step.args.every(arg => !arg.key && !arg.else_key && !arg.rel && !arg.of &&
                        (arg.binding ? knownBindings.includes(arg.binding) &&
                            method.bind[arg.binding].step.every(n => prior.has(n)) : scalar(arg.value)) &&
                        (arg.role === 'kind' || arg.role === 'value' && shape.slots.has(arg.attribute)));
            });
        if (!compatible || compiled.has(method.name)) {
            rejected.push(method.name);
            continue;
        }
        compiled.set(method.name, {...method, schema});
    }
    return {compiled, rejected};
}

function makeConditions(bindings, live, conditions) {
    for (const cond of conditions) {
        const values = bindings(cond.thing);
        if (!Array.isArray(values) || !values.every(value => typeof value === 'string')) return 'unknown-condition';
        const exists = values.some(value => live.get(value));
        if (cond.fact === 'exists' ? !exists : exists) return 'condition-' + cond.fact;
    }
}

function materialize(schema, kind, args, live) {
    const types = schema.get(kind);
    if (!types) return null;
    const encoded = {};
    for (const [key, value] of Object.entries(args)) {
        if (!scalar(value)) return null;
        const slot = types.slots.get(key);
        if (!slot) return null;
        if (slot.reference) {
            if (!token(value) || live.get(value)?.type !== slot.reference) return null;
            encoded[key] = '$' + value;
        } else encoded[key] = value;
    }
    return encoded;
}

export function createProcedureWorkspace({World, worldName, schemaText, procedures, maxCalls = 44} = {}) {
    if (typeof World !== 'function' || !token(worldName) || typeof schemaText !== 'string' ||
        !(procedures instanceof Map) || !Number.isSafeInteger(maxCalls) || maxCalls < 1 || maxCalls > 44)
        throw new TypeError('Invalid local procedure workspace');
    let live = new World({strict: true});
    if (!live.load('@procedure_acts core.use world=std.acts\n' + schemaText).ok)
        throw Error('The local world schema could not be loaded');
    let active, serial = 0;
    function snapshot() {
        return [...live.wires.values()].filter(row => !row.pattern && row.type.startsWith(worldName + '.'))
            .map(({id, type, attrs}) => structuredClone({id, type, attrs}));
    }
    function start(goal) {
        if (active) return {status:'blocked', reason:'workspace-busy'};
        const candidates = [...procedures.values()].filter(method => method.world === worldName && method.act === goal?.act &&
            goal?.roles && Object.keys(goal.roles).every(role => Object.hasOwn(method.goal, role)) &&
            Object.entries(method.goal).every(([role, spec]) =>
                (spec.value === undefined || goal.roles[role] === spec.value) &&
                (!spec.needed || goal.roles[role] !== undefined || spec.default !== undefined)));
        if (candidates.length !== 1) return {status: candidates.length ? 'ambiguous' : 'unmatched',
            candidates: candidates.map(method => method.name)};
        const [method] = candidates;
        const working = live.fork();
        const observations = new Map();
        const trace = [];
        const roles = structuredClone(goal.roles);
        const foreach = new Map();
        let i = 0, j = 0, pending, terminal;
        const binding = (name, depth = 0) => {
            if (depth > 16) return undefined;
            const spec = method.bind[name];
            if (!spec) return undefined;
            if (foreach.has(name)) return [foreach.get(name)];
            if (spec.goal) {
                const value = roles[spec.goal] ?? evaluateToken(method.goal[spec.goal]?.default);
                return scalar(value) ? [value] : undefined;
            }
            if (spec.step.length) return observations.get(spec.step[0]);
            if (spec.upto) {
                const n = binding(spec.upto, depth + 1)?.[0];
                return Number.isSafeInteger(n) && n >= 1 && n <= 40 ?
                    Array.from({length:n}, (_, index) => index + 1) : undefined;
            }
            return [evaluateToken(spec.value)];
        };
        const finish = (status, reason) => {
            active = undefined;
            if (status === 'completed') live = working;
            return terminal = {status, method:method.name, ...(reason && {reason}), steps:[...trace],
                sources:method.provenance ?? []};
        };
        const sourceError = conditionsFor(method, 'before', undefined);
        const failed = makeConditions(binding, working, sourceError);
        if (failed) return finish('blocked', failed);
        // Count the bounded loop expansions before adding any staged rows.
        const callCount = method.steps.reduce((total, step) => total +
            (step.each ? binding(step.each)?.length ?? Infinity : 1), 0);
        if (callCount > maxCalls) return finish('blocked', 'input-or-budget');
        const ticket = 'plan-' + ++serial;
        const cursor = {
            status:'ready', method:method.name,
            next() {
                if (terminal || pending) return undefined;
                const step = method.steps[i];
                if (!step) {
                    const error = makeConditions(binding, working, conditionsFor(method, 'after', undefined));
                    finish(error ? 'blocked' : 'completed', error);
                    return undefined;
                }
                if (step.each) {
                    const values = binding(step.each);
                    foreach.set(step.each, values[j]);
                }
                const error = makeConditions(binding, working, conditionsFor(method, 'before', step.n));
                const args = {};
                for (const arg of step.args) {
                    const values = arg.binding ? binding(arg.binding) : [evaluateToken(arg.value)];
                    if (values?.length !== 1 || !scalar(values[0])) {
                        finish('blocked', 'unresolved-argument');
                        return undefined;
                    }
                    args[arg.attribute ?? arg.role] = values[0];
                }
                const {kind: sourceKind, ...attrs} = args;
                const kind = method.schema.get(sourceKind)?.type;
                if (error || !materialize(method.schema, kind, attrs, working)) {
                    finish('blocked', error ?? 'typed-argument-mismatch');
                    return undefined;
                }
                const input = {ticket, ordinal:trace.length + 1, kind, attributes:attrs};
                pending = {input, tool, requestText:cognitiveRequest(tool, input)};
                return structuredClone(pending);
            },
            observe(response) {
                if (!pending) throw Error('No pending procedure observation');
                const receipt = active?.receipt;
                const calls = response?.result?.calls ?? [];
                const row = response?.observation;
                const sourceStep = method.steps[i].n;
                const source = method.provenance?.find(item => item.type === 'k.procedures.step' && item.n === sourceStep);
                trace.push({requestText:pending.requestText, input:pending.input, calls, sourceStep, source,
                    status:response?.status, ...(row?.value && {value:row.value})});
                if (!receipt || response?.status !== 'solved' || calls.length !== 1 || calls[0].handler !== tool ||
                    calls[0].operation !== receipt.operation || stableKey(calls[0].args.input) !== stableKey(pending.input) ||
                    row?.tool !== tool || !row.complete || row.status !== 'ok' ||
                    stableKey(row.value) !== stableKey(receipt.value))
                    return finish('blocked', 'unverified-operation');
                const step = method.steps[i];
                const previous = observations.get(step.n) ?? [];
                observations.set(step.n, [...previous, row.value.id]);
                pending = undefined;
                active.receipt = undefined;
                if (step.each) foreach.delete(step.each);
                if (step.each && ++j < binding(step.each).length) return undefined;
                j = 0;
                const error = makeConditions(binding, working, conditionsFor(method, 'after', step.n));
                if (error) return finish('blocked', error);
                i++;
            },
            outcome: () => terminal,
            dispose() { if (!terminal) finish('blocked', 'disposed'); },
        };
        active = {
            apply(input, operation, signal) {
                signal?.throwIfAborted();
                if (!pending || active.receipt || stableKey(input) !== stableKey(pending.input))
                    return result({}, 'No matching staged procedure operation.', {status:'invalid'});
                const record = materialize(method.schema, input.kind, input.attributes, working);
                const committed = record && working.act({action:'make', args:{kind:input.kind, ...record}});
                const id = committed?.result?.thing;
                const made = id && working.get(id);
                const ok = committed?.ok && made?.type === input.kind;
                const value = ok ? {id, kind:made.type, attributes:structuredClone(made.attrs)} :
                    {reason:'world-refused'};
                active.receipt = {operation, value};
                return result(value, ok ? 'Staged a verified local world record.' : 'The world refused the record.',
                    {status:ok ? 'ok' : 'not-found', epistemic:ok ? 'observed' : 'summary'});
            }
        };
        return Object.freeze(cursor);
    }
    return Object.freeze({start, snapshot, apply(input, operation, signal) {
        return active?.apply(input, operation, signal) ??
            result({}, 'No active local procedure.', {status:'invalid'});
    }});
}

export const procedureTools = Object.freeze([{
    name:tool, family:'procedure-local', kind:'write',
    description:'Create a schema-validated record only in an active local procedure transaction.',
    inputFields:[field('ticket','string'), field('ordinal','integer'), field('kind','string'), field('attributes','Record')],
    run(input, {procedureWorkspace, operationId, signal} = {}) {
        return procedureWorkspace?.apply(input, operationId, signal) ??
            result({}, 'No local procedure workspace is registered.', {status:'invalid'});
    }
}]);
