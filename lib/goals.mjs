/** Declared intent interpretation and late-bound query values. No language parsing. */
import { parseSop } from './sop.mjs';
import { checkSemanticGoal } from './semantic-goal.mjs';
import { isRef, isVar, isData, matchRecord, subst, stableKey } from './terms.mjs';
import { normalizeFact, validateFact } from './contracts.mjs';
import { decodeValueReference } from './observations.mjs';
import { projectSemanticInfo } from './native-facts.mjs';
export class GoalError extends Error {
    constructor(status, message, issue) { super(message); this.status = status; if (issue) this.goalIssue = issue; }
}
const fail = (status, message, issue) => { throw new GoalError(status, message, issue); };
function variables(x, out = new Set()) { if (isData(x))
    return out; if (isVar(x))
    out.add(x.$var);
else if (x && typeof x === 'object')
    Object.values(x).forEach(v => variables(v, out)); return out; }
export function compileRequest(text, catalog) {
    const checked = checkSemanticGoal(text);
    if (!checked.ok)
        fail('invalid_input', checked.findings.map(f => f.code).join('; '), { kind: 'invalid_schema', findings: checked.findings });
    const wires = parseSop(text).wires, byId = new Map(wires.map(w => [w.id.$ref, w])), root = wires[0];
    const lexicalById = new Map(checked.wires.map(w => [w.id, w]));
    if (root.type !== 'semantic-goal.task')
        fail('invalid_input', 'The circuit root must be an executable task', { kind: 'root_kind', wire: root.id.$ref, actual: root.type });
    for (const w of wires) {
        if (!['semantic-goal.task', 'semantic-goal.query', 'semantic-goal.info', 'semantic-goal.attachment', 'semantic-goal.preference'].includes(w.type))
            fail('invalid_input', 'Unsupported semantic-goal kind ' + w.type);
        if (w.type === 'semantic-goal.task') {
            const intent = catalog.intents.get(w.concept);
            if (!intent)
                fail('no_capability', 'No declared meaning for task ' + w.concept, { kind: 'unknown_intent', wire: w.id.$ref, concept: w.concept });
            if (w.agent !== 'assistant')
                fail('invalid_input', 'Only tasks addressed to assistant are executable', { kind: 'task_agent', wire: w.id.$ref, actual: w.agent });
            const used = variables(intent.wants), allowed = new Set(['id', 'type', 'concept', 'agent', 'given', 'depends', 'inferred', ...used]);
            for (const key of Object.keys(w))
                if (!allowed.has(key))
                    fail('invalid_input', 'Uninterpreted task role ' + key, { kind: 'uninterpreted_role', wire: w.id.$ref, concept: w.concept, role: key });
            for (const key of used)
                if (!Object.hasOwn(w, key))
                    fail('needs_input', 'Missing task role ' + key, { kind: 'missing_role', wire: w.id.$ref, concept: w.concept, role: key });
        }
    }
    return { text, wires, byId, root, lexicalById };
}
export function nextObjective(request, catalog, state, completedTasks = new Set(), options = {}) {
    const resolving = new Set(), resolved = new Map(), taskStack = new Set(), completed = [];
    const taskBindings = options.taskBindings ?? new Map();
    if (!(taskBindings instanceof Map))
        fail('invalid_input', 'taskBindings must be a Map');
    const trace = new Map(request.wires.filter(w => ['semantic-goal.task', 'semantic-goal.query'].includes(w.type)).map(w => [w.id.$ref, { source: w.id.$ref, kind: w.type.endsWith('.task') ? 'task' : 'query', concept: w.concept, state: 'unexamined', support: [] }]));
    for (const wire of request.wires)
        if (wire.type === 'semantic-goal.task')
            catalog.intents.get(wire.concept).wants.forEach((wanted, index) => trace.set(wire.id.$ref + '.want_' + (index + 1), { source: wire.id.$ref + '.want_' + (index + 1), kind: 'want', concept: wanted.concept, parent: wire.id.$ref, relation: 'want', state: 'unbound', support: [] }));
    for (const wire of request.wires)
        if (trace.has(wire.id.$ref))
            for (const [role, value] of Object.entries(wire))
                if (role !== 'id')
                    for (const item of Array.isArray(value) ? value : [value])
                        if (isRef(item) && trace.has(item.$ref) && item.$ref !== request.root.id.$ref && !trace.get(item.$ref).parent)
                            Object.assign(trace.get(item.$ref), { parent: wire.id.$ref, relation: role });
    const mark = (source, fields) => Object.assign(trace.get(source), fields);
    function queryReferences(value, out = new Set(), seen = new Set()) {
        if (Array.isArray(value)) {
            for (const item of value)
                queryReferences(item, out, seen);
            return out;
        }
        if (!isRef(value) || seen.has(value.$ref))
            return out;
        seen.add(value.$ref);
        const wire = request.byId.get(value.$ref);
        if (!wire || !['semantic-goal.query', 'semantic-goal.info'].includes(wire.type))
            return out;
        if (wire.type === 'semantic-goal.query')
            out.add(value.$ref);
        for (const [key, item] of Object.entries(wire))
            if (key !== 'id')
                queryReferences(item, out, seen);
        return out;
    }
    function restoreQueries(binding) {
        for (const saved of binding.queries) {
            if (request.byId.get(saved.id)?.type !== 'semantic-goal.query' || saved.answer?.ready !== true || !Array.isArray(saved.answer.support))
                fail('invalid_input', 'Invalid task query binding');
            const previous = resolved.get(saved.id);
            if (previous && stableKey(previous.value) !== stableKey(saved.answer.value))
                fail('invalid_input', 'Conflicting bound values for query @' + saved.id);
            const answer = structuredClone(saved.answer);
            answer.bindingSupport = [...new Set([...answer.support, ...(answer.bindingSupport ?? [])])];
            answer.support = [];
            resolved.set(saved.id, answer);
            mark(saved.id, { ...structuredClone(saved.trace), state: 'bound' });
        }
    }
    function resolveValue(value) {
        if (Array.isArray(value)) {
            const values = [], support = [], bindingSupport = [];
            for (const item of value) {
                const r = resolveValue(item);
                if (!r.ready)
                    return r;
                values.push(r.value);
                support.push(...r.support);
                bindingSupport.push(...(r.bindingSupport ?? []));
            }
            return { ready: true, value: values, support, bindingSupport };
        }
        if (!isRef(value))
            return { ready: true, value, support: [] };
        const wire = request.byId.get(value.$ref);
        if (!wire)
            fail('invalid_input', 'Missing referenced wire ' + value.$ref);
        const decoded = decodeValueReference(value, request.byId);
        if (decoded.handled)
            return { ready: true, value: decoded.value, support: [] };
        if (wire.type === 'semantic-goal.query')
            return resolveQuery(wire);
        if (wire.type === 'semantic-goal.info') {
            const role = catalog.queryBindings.get(wire.concept);
            const values = projectSemanticInfo(Object.fromEntries(Object.entries(wire).filter(([key]) => !['id', 'type'].includes(key))), catalog);
            if (!role || values[role] === undefined)
                fail('needs_input', 'No declared value role for info ' + wire.concept);
            return resolveValue(values[role]);
        }
        fail('invalid_input', 'A task reference is not a scalar value');
    }
    function resolveQuery(wire) {
        if (!resolved.has(wire.id.$ref))
            mark(wire.id.$ref, { state: 'unbound' });
        if (wire.polarity === 'asked')
            fail('needs_input', 'Yes/no query with polarity=asked requires a declared Boolean interpretation policy');
        const id = wire.id.$ref;
        if (resolved.has(id))
            return resolved.get(id);
        if (resolving.has(id))
            fail('invalid_input', 'Cyclic query references');
        resolving.add(id);
        // The atom asked denotes a hole; the quoted string "asked" denotes content.
        const asked = request.lexicalById.get(id).slots.filter(slot => slot.key !== 'polarity' && slot.kind === 'atom' && slot.raw === 'asked').map(slot => slot.key), field = key => catalog.queryRoles?.get(wire.concept + '|' + key) ?? key, role = asked.length === 1 ? field(asked[0]) : asked.length === 0 ? catalog.queryBindings.get(wire.concept) : null;
        if (!role)
            fail('needs_input', 'A query needs one asked role or a declared query binding', { kind: 'query_role', wire: id, concept: wire.concept, asked });
        const pattern = { concept: wire.concept, polarity: wire.polarity === 'negative' ? 'negative' : 'positive' }, support = [], bindingSupport = [];
        for (const [key, value] of Object.entries(wire)) {
            if (['id', 'type', 'concept', 'polarity'].includes(key) || asked.includes(key))
                continue;
            if (['given', 'depends', 'agent'].includes(key) && key !== 'agent')
                fail('invalid_input', 'Unsupported query link ' + key);
            const r = resolveValue(value);
            if (!r.ready) {
                resolving.delete(id);
                return r;
            }
            const target = field(key);
            if (Object.hasOwn(pattern, target) && stableKey(pattern[target]) !== stableKey(r.value))
                fail('invalid_input', 'Conflicting projected query fields');
            pattern[target] = r.value;
            support.push(...r.support);
            bindingSupport.push(...(r.bindingSupport ?? []));
        }
        validateFact(pattern, catalog, { partial: true });
        const candidates = new Map();
        for (const record of (options.queryCandidates?.(pattern, wire) ?? state.candidates(pattern)))
            if (record.fact[role] !== undefined && matchRecord(pattern, record.fact, new Map())) {
                const value = record.fact[role], key = stableKey(value), existing = candidates.get(key);
                if (existing)
                    existing.support.push(record.id);
                else
                    candidates.set(key, { value, support: [record.id] });
            }
        resolving.delete(id);
        const guard = options.queryGuard?.({ wire, pattern, role, candidates, support });
        if (guard) {
            const answer = { ...guard, bindingSupport: [...new Set([...bindingSupport, ...(guard.bindingSupport ?? [])])] };
            mark(id, { pattern, state: guard.ready ? 'supported' : 'missing', candidates: candidates.size, support: guard.support ?? [...support], ...(guard.ready ? { value: guard.value } : {}) });
            if (guard.ready)
                resolved.set(id, answer);
            return answer;
        }
        mark(id, { pattern, state: candidates.size > 1 ? 'ambiguous' : candidates.size === 1 ? 'supported' : 'missing', candidates: candidates.size, support: [...support, ...[...candidates.values()].flatMap(c => c.support)] });
        if (candidates.size > 1)
            fail('needs_input', 'Query @' + id + ' has ' + candidates.size + ' different values', { kind: 'ambiguous_query', wire: id, concept: wire.concept, role, semanticRole: asked[0] ?? role, pattern, candidates: [...candidates.values()].map(c => ({ value: c.value, support: [...c.support] })) });
        if (candidates.size === 1) {
            const found = [...candidates.values()][0], answer = { ready: true, value: found.value, support: [...support, ...found.support], bindingSupport: [...new Set(bindingSupport)] };
            mark(id, { value: answer.value });
            resolved.set(id, answer);
            return answer;
        }
        const goal = { ...pattern, [role]: Object.hasOwn(pattern, role) ? pattern[role] : { $var: 'query_' + id } };
        mark(id, { pattern: goal });
        return { ready: false, goal, support, bindingSupport: [...new Set(bindingSupport)], reason: 'resolve_query', query: id };
    }
    function task(wire) {
        const id = wire.id.$ref, mode = options.taskBindingMode?.(wire) ?? 'stable';
        if (!['stable', 'live'].includes(mode))
            fail('invalid_input', 'Unknown task binding mode ' + mode);
        const binding = mode === 'stable' ? taskBindings.get(id) : null;
        if (binding && (!Array.isArray(binding.values) || !Array.isArray(binding.support) || !Array.isArray(binding.queries)))
            fail('invalid_input', 'Invalid task binding for @' + id);
        if (id !== request.root.id.$ref && completedTasks.has(id)) {
            if (binding)
                restoreQueries(binding);
            mark(id, { state: 'completed' });
            for (const row of trace.values())
                if (row.kind === 'want' && row.parent === id)
                    row.state = 'completed';
            return null;
        }
        if (taskStack.has(id))
            fail('invalid_input', 'Cyclic task dependencies');
        taskStack.add(id);
        mark(id, { state: 'unbound' });
        if (binding)
            restoreQueries(binding);
        const dependencies = wire.depends === undefined ? [] : Array.isArray(wire.depends) ? wire.depends : [wire.depends];
        for (const ref of dependencies) {
            const target = request.byId.get(ref.$ref);
            if (target?.type === 'semantic-goal.task') {
                const remaining = task(target);
                if (remaining)
                    return remaining;
            }
            else if (target?.type === 'semantic-goal.query') {
                if (!binding) {
                    const r = resolveQuery(target);
                    if (!r.ready)
                        return r;
                }
            }
            else
                fail('invalid_input', 'Unsupported task dependency');
        }
        const intent = catalog.intents.get(wire.concept), names = variables(intent.wants), env = binding ? new Map(structuredClone(binding.values)) : new Map(), support = [], bindingSupport = [], liveInputSupport = [];
        if (binding) {
            if (env.size !== names.size || [...names].some(name => !env.has(name)))
                fail('invalid_input', 'Task binding roles differ from intent @' + id);
            bindingSupport.push(...binding.support);
        }
        else {
            for (const name of names) {
                const r = resolveValue(wire[name]);
                if (!r.ready)
                    return r;
                env.set(name, r.value);
                liveInputSupport.push(...r.support);
                bindingSupport.push(...r.support, ...(r.bindingSupport ?? []));
            }
            if (mode === 'stable') {
                const queryIds = new Set();
                for (const name of names)
                    queryReferences(wire[name], queryIds);
                for (const ref of dependencies)
                    if (request.byId.get(ref.$ref)?.type === 'semantic-goal.query')
                        queryReferences(ref, queryIds);
                const queries = [...queryIds].filter(query => resolved.has(query)).map(query => ({ id: query, answer: structuredClone(resolved.get(query)), trace: structuredClone(trace.get(query)) }));
                for (const query of queries)
                    bindingSupport.push(...query.answer.support, ...(query.answer.bindingSupport ?? []));
                const saved = { values: structuredClone([...env]), support: [...new Set(bindingSupport)], queries };
                taskBindings.set(id, saved);
                restoreQueries(saved);
            }
        }
        // A fixed argument's old evidence is provenance, not a premise that must remain true.
        if (mode === 'live')
            support.push(...liveInputSupport);
        const goals = intent.wants.map(wanted => { const goal = normalizeFact(subst(wanted, env)); validateFact(goal, catalog, { partial: true }); return goal; }), missing = [];
        for (const [index, goal] of goals.entries()) {
            const match = state.candidates(goal).find(r => matchRecord(goal, r.fact, new Map()));
            trace.set(id + '.want_' + (index + 1), { source: id + '.want_' + (index + 1), kind: 'want', concept: goal.concept, parent: id, relation: 'want', state: match ? 'supported' : 'missing', pattern: goal, support: match ? [match.id] : [] });
            if (!match)
                missing.push(goal);
            else {
                support.push(match.id);
                completed.push(match.id);
            }
        }
        if (missing.length) {
            mark(id, { state: 'missing', support: [...new Set(support)] });
            return { ready: false, goal: missing[0], goals, missing, support: [...new Set(support)], bindingSupport: [...new Set(bindingSupport)], reason: 'achieve_task', task: id };
        }
        taskStack.delete(id);
        mark(id, { state: 'supported', support: [...new Set(support)] });
        if (id !== request.root.id.$ref)
            completedTasks.add(id);
        return null;
    }
    try {
        const remaining = task(request.root);
        return { ...(remaining ?? { ready: true, completed: [...new Set(completed)] }), trace: [...trace.values()] };
    }
    catch (error) {
        error.goalTrace = [...trace.values()];
        throw error;
    }
}
