/** Bounded A* over persistent, explicitly modeled state transitions. */
import { createBeliefState } from './state.mjs';
import { saturate, inheritInference } from './inference.mjs';
import { PriorityQueue } from './priority-queue.mjs';
import { assessTool } from './policy.mjs';
import { actionKey } from './planner.mjs';
import { matchesDatatype, normalizeFact, validateFact } from './contracts.mjs';
import { isData, isVar, isRef, isGround, subst, matchRecord, stableKey } from './terms.mjs';
const matches = (pattern, fact) => matchRecord(pattern, fact, new Map());
function sameIdentity(left, right, definition) { return definition.keys.every(role => Object.hasOwn(left, role) && Object.hasOwn(right, role) && stableKey(left[role]) === stableKey(right[role])); }
/** Conservative auto-mode gate: no relevant mutating provider has an omitted model. */
export function globalModelCoverage(catalog, goals) {
    const concepts = new Set((goals ?? []).map(goal => goal.concept)), relevant = new Set();
    let changed = true;
    const add = concept => { if (!concepts.has(concept)) {
        concepts.add(concept);
        changed = true;
    } };
    while (changed) {
        changed = false;
        for (const rule of catalog.rules ?? [])
            if (concepts.has(rule.head.concept))
                for (const need of rule.needs)
                    add(need.concept);
        for (const tool of catalog.tools) {
            const model = catalog.transitions?.get(tool.id);
            if (!tool.provides.some(effect => concepts.has(effect.concept)) && !model?.add.some(effect => concepts.has(effect.concept)))
                continue;
            relevant.add(tool.id);
            for (const need of tool.needs)
                add(need.concept);
        }
    }
    const missing = [...relevant].filter(id => catalog.toolById.get(id).kind === 'write' && !catalog.transitions?.has(id));
    const modeled = [...relevant].filter(id => catalog.transitions?.has(id));
    return { supported: modeled.length > 0 && !missing.length, missing, modeled, concepts: [...concepts] };
}
export const supportsGlobalGoals = (catalog, goals) => globalModelCoverage(catalog, goals).supported;
/** Only contradictions entailed by the declared functional state identity are detected here. */
export function conflictingGoals(goals, catalog) {
    for (let i = 0; i < goals.length; i++)
        for (let j = i + 1; j < goals.length; j++) {
            const a = goals[i], b = goals[j], definition = catalog.facts.get(a.concept);
            if (a.concept !== b.concept || definition?.mode !== 'state' || !sameIdentity(a, b, definition))
                continue;
            for (const role of Object.keys(a))
                if (Object.hasOwn(b, role) && stableKey(a[role]) !== stableKey(b[role]))
                    return { first: i, second: j, concept: a.concept, role };
        }
    return null;
}
function constants(value, values) {
    if (value === undefined || isVar(value) || isRef(value))
        return;
    if (isData(value) || value === null || typeof value !== 'object') {
        values.set(stableKey(value), value);
        return;
    }
    if (Array.isArray(value)) {
        for (const item of value)
            constants(item, values);
        return;
    }
    for (const [key, item] of Object.entries(value))
        if (!['concept', 'polarity', 'id', 'type'].includes(key))
            constants(item, values);
}
class SearchBudget extends Error {
}
class HypotheticalFailure extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
export function planGlobal({ catalog, state, goals, disabled = new Set(), excluded = new Set(), purpose = 'task', limits = {}, shouldStop = () => false }) {
    const bounds = { maxStates: 2000, maxDepth: 30, maxGroundings: 50000, ...limits };
    for (const [key, value] of Object.entries(bounds))
        if (!['maxStates', 'maxDepth', 'maxGroundings'].includes(key) || !Number.isSafeInteger(value) || value < 1)
            throw Error('Invalid global planning budget ' + key);
    if (!Array.isArray(goals) || !goals.length || goals.some(goal => !isGround(goal)))
        return { status: 'not_applicable', detail: 'Global planning requires ground conjunctive goals', nodes: [], complete: false };
    goals = goals.map(normalizeFact);
    for (const goal of goals)
        validateFact(goal, catalog, { partial: true });
    const conflict = conflictingGoals(goals, catalog);
    if (conflict)
        return { status: 'inconsistent_goal', detail: 'Conflicting values for ' + conflict.concept + '.' + conflict.role, conflict, nodes: [], complete: true };
    const met = world => goals.every(goal => world.candidates(goal).some(record => matches(goal, record.fact)));
    if (met(state))
        return { status: 'satisfied', nodes: [], complete: true, cost: 0, expansions: 0, groundings: 0 };
    const models = catalog.transitions ?? new Map(), tools = catalog.tools.filter(tool => models.has(tool.id) && !disabled.has(tool.id));
    if (!tools.length)
        return { status: 'not_applicable', detail: 'No complete transition models', nodes: [], complete: false, expansions: 0, groundings: 0 };
    // Project to the concepts touched by modeled actions, rules, goals and policies.
    // This is a conservative concept-level slice, not approximate semantic retrieval.
    const concepts = new Set(goals.map(goal => goal.concept));
    for (const tool of tools) {
        const model = models.get(tool.id);
        for (const pattern of [...tool.needs, ...model.add, ...model.remove])
            concepts.add(pattern.concept);
    }
    for (const rule of catalog.rules ?? [])
        for (const pattern of [rule.head, ...rule.needs])
            concepts.add(pattern.concept);
    for (const policy of [...(catalog.policies?.forbids ?? []), ...(catalog.policies?.penalties ?? [])])
        if (policy.condition)
            concepts.add(policy.condition.concept);
    const projected = new Map();
    for (const concept of concepts)
        for (const record of state.candidates({ concept }))
            if (record.fact.concept === concept)
                projected.set(record.id, record);
    for (const record of projected.values())
        for (const id of record.support) {
            const support = state.getRecord(id);
            if (!support?.active || state.eligible && !state.eligible(support))
                return { status: 'not_applicable', detail: 'Hypothetical state has a hidden support; observe its premises first', nodes: [], complete: false };
            projected.set(id, support);
        }
    const seed = createBeliefState(catalog, [], { snapshot: { format: 3, serial: [...projected.keys()].reduce((max, id) => Math.max(max, Number(id.slice(5))), 0), revision: state.revision, records: [...projected.values()] }, clock: () => 0 });
    const init = saturate(catalog, seed);
    if (init.status !== 'ok')
        return { status: init.status, detail: init.detail, nodes: [], complete: false };
    if (met(seed))
        return { status: 'satisfied', nodes: [], complete: true, cost: 0, expansions: 0, groundings: 0 };
    const domain = new Map();
    constants(goals, domain);
    for (const tool of tools) {
        const model = models.get(tool.id);
        constants([...tool.needs, ...model.add, ...model.remove], domain);
        for (const parameter of tool.params)
            if (Object.hasOwn(parameter, 'default'))
                constants(parameter.default, domain);
    }
    let values, domainFullScan = false;
    function groundingValues() { if (!values) {
        domainFullScan = true;
        for (const record of state.active())
            constants(record.fact, domain);
        values = [...domain.values()];
    } return values; }
    let expansions = 0, groundings = 0, depthCut = false, sequence = 0, forks = 0;
    const producers = goals.map(goal => tools.filter(tool => models.get(tool.id).add.some(effect => matchRecord(goal, effect, new Map()))));
    const maxAdds = Math.max(1, ...tools.map(tool => models.get(tool.id).add.length)), minCost = Math.min(...tools.map(tool => tool.cost));
    function heuristic(world) {
        let missing = 0, lower = 0;
        const identities = new Set();
        for (let i = 0; i < goals.length; i++) {
            const goal = goals[i];
            if (world.candidates(goal).some(record => matches(goal, record.fact)))
                continue;
            missing++;
            const definition = catalog.facts.get(goal.concept);
            if (definition.mode !== 'state' || !producers[i].length)
                continue;
            lower = Math.max(lower, Math.min(...producers[i].map(tool => tool.cost)));
            if (definition.keys.length && definition.keys.every(key => Object.hasOwn(goal, key)))
                identities.add(stableKey([goal.concept, ...definition.keys.map(key => goal[key])]));
        }
        return { missing, lower: Math.max(lower, Math.ceil(identities.size / maxAdds) * minCost) };
    }
    // An exact, sparse signature relative to the seed. Include support facts: two
    // equal conclusions backed by different premises need not have the same future.
    function rowKey(world, record) { return stableKey([record.fact, record.mode, record.support.map(id => stableKey(world.getRecord(id)?.fact)).sort()]); }
    function successorDelta(current, next) {
        const delta = new Set(current.delta), changes = next.changesSince(current.world.revision), ids = new Set([...changes.added, ...changes.removed, ...changes.updated].map(record => record.id));
        const toggle = key => { if (!delta.delete(key))
            delta.add(key); };
        for (const id of ids) {
            const old = current.world.getRecord(id), now = next.getRecord(id);
            if (old?.active)
                toggle(rowKey(current.world, old));
            if (now?.active)
                toggle(rowKey(next, now));
        }
        return delta;
    }
    const queue = new PriorityQueue((a, b) => a.cost + a.heuristic.lower - b.cost - b.heuristic.lower || a.heuristic.missing - b.heuristic.missing || a.path.length - b.path.length || a.sequence - b.sequence), best = new Map();
    function admit(key, cost, depth) { const previous = best.get(key) ?? []; if (previous.some(node => node.cost <= cost && node.depth <= depth))
        return false; best.set(key, [...previous.filter(node => !(cost <= node.cost && depth <= node.depth)), { cost, depth }]); return true; }
    const initialKey = excluded.size ? 'initial' : '[]', initial = { world: seed, delta: new Set(), key: initialKey, cost: 0, path: [], sequence: sequence++, heuristic: heuristic(seed) };
    admit(initialKey, 0, 0);
    queue.push(initial);
    const metrics = () => ({ expansions, groundings, visited: best.size, forks, projectedFacts: projected.size, domainFullScan, heuristic: 'identity-cover-lower-bound' });
    const result = (status, detail = '') => ({ status, detail, nodes: [], complete: status === 'blocked', ...metrics() });
    const spend = () => { if (shouldStop()) throw new SearchBudget('Global planning time slice exhausted'); if (++groundings > bounds.maxGroundings)
        throw new SearchBudget('Global grounding budget exhausted'); };
    function* actions(tool, world) {
        function* parameters(index, env, support) {
            if (index === tool.params.length) {
                const args = {};
                for (const parameter of tool.params) {
                    const value = subst({ $var: parameter.variable }, env);
                    if (isVar(value)) {
                        if (parameter.required)
                            return;
                        continue;
                    }
                    if (isRef(value) || !isGround(value) || !matchesDatatype(value, parameter.datatype, catalog.types))
                        return;
                    args[parameter.name] = value;
                }
                for (const local of tool.locals ?? []) {
                    const value = subst({ $var: local.variable }, env);
                    if (isRef(value) || !isGround(value) || !matchesDatatype(value, local.datatype, catalog.types))
                        return;
                }
                spend();
                yield { tool, args, bindings: env, support };
                return;
            }
            const parameter = tool.params[index], value = subst({ $var: parameter.variable }, env);
            if (!isVar(value)) {
                yield* parameters(index + 1, env, support);
                return;
            }
            if (!parameter.required && Object.hasOwn(parameter, 'default')) {
                const next = new Map(env);
                next.set(parameter.variable, parameter.default);
                yield* parameters(index + 1, next, support);
                return;
            }
            if (!parameter.required) {
                yield* parameters(index + 1, env, support);
                return;
            }
            for (const candidate of groundingValues())
                if (matchesDatatype(candidate, parameter.datatype, catalog.types)) {
                    spend();
                    const next = new Map(env);
                    next.set(parameter.variable, candidate);
                    yield* parameters(index + 1, next, support);
                }
        }
        function* needs(index, env, support) {
            if (index === tool.needs.length) {
                yield* parameters(0, env, support);
                return;
            }
            const wanted = subst(tool.needs[index], env);
            for (const record of world.candidates(wanted)) {
                spend();
                const next = new Map(env);
                if (matchRecord(wanted, record.fact, next))
                    yield* needs(index + 1, next, [...support, record.id]);
            }
        }
        yield* needs(0, new Map(), []);
    }
    function build(node) {
        const nodes = node.path.map((step, index) => ({ id: 'call_' + (index + 1), tool: step.tool, args: step.args, depends: index ? ['call_' + index] : [], support: index === 0 ? step.support : [], outputs: step.tool.outputs.map(port => ({ id: 'call_' + (index + 1) + '_output_' + port.name, name: port.name, datatype: port.datatype })), cost: step.cost, policies: step.policies }));
        const proof = { kind: 'conjunction', wanted: goals[0], children: [...goals.map(wanted => ({ kind: 'requirement', wanted, children: [] })), ...node.path.map((step, index) => ({ kind: 'tool', provider: step.tool.id, call: nodes[index].id, wanted: step.add[0] ?? goals[0], cost: step.cost, policies: step.policies, children: index === 0 ? step.support.map(id => ({ kind: 'fact', wanted: (state.getRecord ? state.getRecord(id) : state.history().find(record => record.id === id)).fact, fact: id, children: [] })) : [] }))] };
        return { status: 'planned', nodes, first: nodes[0], proof, cost: node.cost, complete: !depthCut, optimalWithinBounds: true, ...metrics(), mode: 'global' };
    }
    try {
        while (queue.size) {
            if (shouldStop()) throw new SearchBudget('Global planning time slice exhausted');
            const current = queue.pop(), world = current.world;
            if (!best.get(current.key)?.some(item => item.cost === current.cost && item.depth === current.path.length))
                continue;
            if (met(world))
                return build(current);
            if (current.path.length >= bounds.maxDepth) {
                depthCut = true;
                continue;
            }
            if (++expansions > bounds.maxStates)
                throw new SearchBudget('Global state expansion budget exhausted');
            for (const tool of tools)
                for (const action of actions(tool, world)) {
                    // Retry exclusions describe the actual current execution frontier, not every future revisit.
                    if (current.path.length === 0 && excluded.has(actionKey(tool, action.args)))
                        continue;
                    const policy = assessTool(tool, action.args, world, catalog, purpose);
                    if (!policy.allowed)
                        continue;
                    const model = models.get(tool.id), add = model.add.map(effect => subst(effect, action.bindings)), remove = model.remove.map(effect => subst(effect, action.bindings));
                    if ([...add, ...remove].some(effect => !isGround(effect)))
                        continue;
                    const next = world.fork();
                    forks++;
                    inheritInference(world, next);
                    next.integrate(add, { invalidate: remove, source: 'planning', observedAt: 0 });
                    const inferred = saturate(catalog, next, { maxRounds: 64, maxMatches: 50000, maxDerived: 10000 });
                    if (inferred.status === 'budget')
                        throw new SearchBudget('Hypothetical inference did not finish: ' + inferred.detail);
                    if (inferred.status !== 'ok')
                        throw new HypotheticalFailure(inferred.status, inferred.detail);
                    const delta = successorDelta(current, next), nextKey = stableKey([...delta].sort()), cost = current.cost + policy.cost;
                    if (!admit(nextKey, cost, current.path.length + 1))
                        continue;
                    queue.push({ world: next, delta, key: nextKey, cost, heuristic: heuristic(next), path: [...current.path, { ...action, add, remove, cost: policy.cost, policies: policy.reasons }], sequence: sequence++ });
                }
        }
        return result(depthCut ? 'budget' : 'blocked', depthCut ? 'Global depth budget exhausted' : 'No modeled path satisfies the conjunction in the finite grounded state space');
    }
    catch (error) {
        if (error instanceof SearchBudget)
            return result('budget', error.message);
        if (error instanceof HypotheticalFailure)
            return result(error.status, error.message);
        throw error;
    }
}
