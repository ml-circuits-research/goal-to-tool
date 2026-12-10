/** Closed tool contracts. Descriptions are data; executable behaviour lives in adapters. */
import { parseSop, serializeCircuit, validateWires } from './sop.mjs';
import { semanticGoalSchema } from './semantic-goal.mjs';
import { isVar, isRef, isData, data, clone } from './terms.mjs';
import { typeSchemas, loadTypes, matchesDatatype, typesCompatible } from './types.mjs';
import { knowledgeSchemas, compileRules } from '../knowledge/knowledge.mjs';
import { policySchemas, compilePolicies } from './policy.mjs';
import { transitionSchemas, compileTransitions } from './transitions.mjs';
import { investigationSchemas, compileInvestigations } from './investigation.mjs';
import { searchSchemas, compileSearch } from './search.mjs';
export { matchesDatatype } from './types.mjs';
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const RESERVED_FACTS = new Set(['tool-result', 'evidence', 'search-page', 'typed-fact', 'typed-search-page', 'value-record', 'value-list', 'value-field', 'value-item', 'value-null', 'number', 'boolean', 'text']);
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
const patternSlots = Object.fromEntries(semanticGoalSchema.order.filter(key => !['text', 'given', 'depends'].includes(key)).map(key => [key, { type: 'term', required: key === 'concept' }]));
export const catalogSchemas = {
    ...typeSchemas, ...knowledgeSchemas, ...policySchemas, ...transitionSchemas, ...searchSchemas, ...investigationSchemas,
    'tool.spec': shape({ name: 'string', handler: 'string', kind: 'string', cost: 'number', retries: 'number', idempotent: 'boolean', executable: 'string?', description: 'string?' }),
    'tool.param': shape({ tool: 'ref', name: 'string', variable: 'term', datatype: 'string', required: 'boolean', default: 'term?', description: 'string?' }),
    'tool.output': shape({ tool: 'ref', name: 'string', variable: 'term', datatype: 'string', scope: 'string?', description: 'string?' }),
    'tool.local': shape({ tool: 'ref', variable: 'term', datatype: 'string', description: 'string?' }),
    'tool.need': shape({ tool: 'ref', order: 'number', pattern: 'ref' }),
    'tool.provide': shape({ tool: 'ref', pattern: 'ref' }),
    'tool.outcome': shape({ tool: 'ref', name: 'string', action: 'string', applied: 'string', description: 'string?' }),
    'tool.observe': shape({ outcome: 'ref', pattern: 'ref', required: 'boolean' }),
    'tool.invalidate': shape({ outcome: 'ref', pattern: 'ref' }),
    'tool.reconcile': shape({ tool: 'ref', using: 'ref', port: 'string', receipt: 'ref?' }),
    'tool.argv': shape({ tool: 'ref', order: 'number', value: 'term' }),
    'sg.pattern': { open: false, fields: patternSlots },
    'kb.pattern': { open: true, fields: { concept: { type: 'term', required: true }, polarity: { type: 'term', required: false } } },
    'query.role': shape({ concept: 'string', semantic: 'string', field: 'string' }),
    'goal.intent': shape({ concept: 'string', description: 'string?' }),
    'goal.want': shape({ intent: 'ref', order: 'number', pattern: 'ref' }),
    'query.binding': shape({ concept: 'string', role: 'string' }),
    'fact.spec': shape({ concept: 'string', mode: 'string', description: 'string?' }),
    'fact.key': shape({ fact: 'ref', role: 'string', order: 'number' }),
    'fact.slot': shape({ fact: 'ref', role: 'string', datatype: 'string', required: 'boolean', description: 'string?' }),
};
const id = w => w.id.$ref;
const fields = w => Object.fromEntries(Object.entries(w).filter(([key]) => !['id', 'type'].includes(key)));
const fail = message => { throw new TypeError(message); };
const nonempty = (value, label) => { if (typeof value !== 'string' || !value.trim())
    fail(label + ' must be nonempty'); return value; };
const identifier = (value, label) => { if (typeof value !== 'string' || !NAME.test(value))
    fail(label + ' must be an identifier'); return value; };
const role = value => { if (typeof value !== 'string' || !NAME.test(value) || ['concept', 'id', 'type', '__proto__', 'prototype', 'constructor'].includes(value))
    fail('Unsupported fact role ' + value); return value; };
const variables = value => { const out = new Set(); function visit(v) { if (isData(v))
    return; if (isVar(v))
    out.add(v.$var);
else if (v && typeof v === 'object')
    Object.values(v).forEach(visit); } visit(value); return out; };
export function normalizeFact(fact) {
    if (!fact || typeof fact !== 'object' || Array.isArray(fact))
        fail('Fact must be a record');
    const result = clone(fact);
    delete result.id;
    delete result.type;
    for (const [key, value] of Object.entries(result))
        if (value && typeof value === 'object' && !isData(value) && !isVar(value) && !isRef(value))
            result[key] = data(value);
    if (typeof result.concept !== 'string' || !result.concept.trim() || /\s/u.test(result.concept))
        fail('Fact concept must be one nonempty content token');
    result.polarity ??= 'positive';
    if (!['positive', 'negative'].includes(result.polarity))
        fail('Fact polarity must be positive or negative');
    return result;
}
export function validateFact(fact, catalog, { variablesAllowed = false, partial = false } = {}) {
    const value = normalizeFact(fact), definition = catalog.facts.get(value.concept);
    if (!definition)
        fail('Undeclared fact concept ' + value.concept);
    if (!partial)
        for (const key of definition.keys)
            if (!Object.hasOwn(value, key))
                fail(value.concept + ': missing state identity ' + key);
    if (!partial)
        for (const [key, spec] of Object.entries(definition.slots))
            if (spec.required && !Object.hasOwn(value, key))
                fail(value.concept + ': missing ' + key);
    for (const [key, item] of Object.entries(value)) {
        if (['concept', 'polarity'].includes(key))
            continue;
        const slot = definition.slots[key];
        if (!slot)
            fail(value.concept + ': undeclared role ' + key);
        if (variablesAllowed && isVar(item))
            continue;
        if (!matchesDatatype(item, slot.datatype, catalog.types))
            fail(value.concept + ': ' + key + ' must be ' + slot.datatype);
    }
    return true;
}
export function schemasText(schemas = catalogSchemas, prefix = 'catalog_schema_') {
    const rows = [];
    for (const [name, schema] of Object.entries(schemas)) {
        const identity = prefix + name.replaceAll('.', '_');
        rows.push({ id: { $ref: identity }, type: 'schema', name, closed: !schema.open });
        Object.entries(schema.fields).forEach(([name, slot], index) => rows.push({ id: { $ref: identity + '_' + name }, type: 'slot', schema: { $ref: identity }, name, kind: slot.type, required: slot.required, order: index + 1 }));
    }
    return serializeCircuit(rows);
}
const preparedCatalogs = new WeakMap();
/** Parse/validate once for a long-lived host; every execution gets isolated maps. */
export function prepareCatalog(source) {
    const catalog = loadCatalog(source), handle = Object.freeze({ source });
    preparedCatalogs.set(handle, catalog);
    return handle;
}
export function instantiatePreparedCatalog(handle, source) {
    const catalog = preparedCatalogs.get(handle);
    if (!catalog || handle.source !== source)
        throw Error('Prepared catalog identity does not match the requested source');
    return structuredClone(catalog);
}
export function loadCatalog(source) {
    const wires = parseSop(source).wires, byId = new Map(wires.map(w => [id(w), w])), errors = validateWires(wires, catalogSchemas, { allowVariables: true });
    for (const w of wires)
        for (const [key, value] of Object.entries(w)) {
            if (Array.isArray(value))
                errors.push('@' + id(w) + ': repeated ' + key + '; use explicit list values');
            if (isVar(value) && !(['sg.pattern', 'kb.pattern'].includes(w.type) || (['tool.param', 'tool.output', 'tool.local'].includes(w.type) && key === 'variable') || (w.type === 'tool.argv' && key === 'value') || (w.type === 'rule.guard' && ['left', 'right'].includes(key))))
                errors.push('@' + id(w) + ': variable in metadata ' + key);
        }
    if (errors.length)
        fail(errors.join('; '));
    const types = loadTypes(wires), used = new Set(), tools = [], toolById = new Map(), toolNames = new Set(), intents = new Map(), queryBindings = new Map(), facts = new Map(), factsById = new Map();
    // Index ownership once. Repeated scans made loading a 100-tool catalog
    // quadratic in the number of schema/outcome rows.
    const owned = new Map();
    for (const wire of wires) for (const [key, value] of Object.entries(wire))
        if (key !== 'id' && isRef(value)) {
            const index = wire.type + '|' + key + '|' + value.$ref;
            const rows = owned.get(index) ?? []; rows.push(wire); owned.set(index, rows);
        }
    const own = (type, key, owner) => owned.get(type + '|' + key + '|' + owner) ?? [];
    function ordered(rows, label) { const positions = new Set(); for (const w of rows) {
        if (!Number.isSafeInteger(w.order) || w.order < 1 || positions.has(w.order))
            fail('Invalid or duplicate order in ' + label);
        positions.add(w.order);
    } return [...rows].sort((a, b) => a.order - b.order); }
    function target(reference, type, label) { const w = byId.get(reference.$ref); if (w?.type !== type)
        fail(label + ' refers to missing ' + type); return w; }
    function pattern(reference, { wildcard = false } = {}) { const w = byId.get(reference.$ref); if (!w || !['sg.pattern', 'kb.pattern'].includes(w.type))
        fail('Pattern refers to missing sg.pattern or kb.pattern'); used.add(id(w)); const p = clone(fields(w)); p.polarity ??= 'positive'; if (isVar(p.concept)) {
        if (!wildcard)
            fail('A dynamic concept is only allowed in observation selectors');
    }
    else if (typeof p.concept !== 'string' || !p.concept.trim() || /\s/u.test(p.concept))
        fail('Pattern concept must be one token'); if (isVar(p.polarity)) {
        if (!wildcard)
            fail('Dynamic polarity is only allowed in observation selectors');
    }
    else if (!['positive', 'negative'].includes(p.polarity))
        fail('Invalid pattern polarity'); for (const [key, value] of Object.entries(p))
        for (const item of Array.isArray(value) ? value : [value])
            if (isRef(item))
                fail('@' + id(w) + ': pattern references require variables, not wire IDs'); return p; }
    for (const w of wires.filter(w => w.type === 'fact.spec')) {
        if (RESERVED_FACTS.has(w.concept))
            fail('Fact concept is reserved by the semantic transport protocol: ' + w.concept);
        nonempty(w.concept, 'Fact concept');
        if (/\s/u.test(w.concept) || facts.has(w.concept) || !['state', 'derived', 'receipt'].includes(w.mode))
            fail('Invalid or duplicate fact specification ' + w.concept);
        const slots = {};
        for (const s of own('fact.slot', 'fact', id(w))) {
            role(s.role);
            if (s.role === 'polarity' || slots[s.role])
                fail('Duplicate or reserved fact slot ' + s.role);
            if (!types.has(s.datatype))
                fail('Unknown datatype ' + s.datatype);
            slots[s.role] = { datatype: s.datatype, required: s.required, ...(s.description ? { description: s.description } : {}) };
        }
        const keys = ordered(own('fact.key', 'fact', id(w)), 'fact ' + id(w)).map(k => { role(k.role); if (!slots[k.role])
            fail('Fact key must have a declared slot ' + k.role); return k.role; });
        if (new Set(keys).size !== keys.length)
            fail('Repeated fact key');
        if (w.mode === 'state' && !keys.length)
            fail('A mutable state fact needs a key');
        const definition = { id: id(w), concept: w.concept, mode: w.mode, keys, slots, ...(w.description ? { description: w.description } : {}) };
        facts.set(w.concept, definition);
        factsById.set(id(w), definition);
    }
    for (const w of wires.filter(w => w.type === 'tool.spec')) {
        nonempty(w.name, 'Tool name');
        identifier(w.handler, 'Tool handler');
        if (/\s/u.test(w.name) || toolNames.has(w.name) || !['pure', 'read', 'write'].includes(w.kind))
            fail('Invalid or duplicate tool ' + w.name);
        toolNames.add(w.name);
        if (!Number.isFinite(w.cost) || w.cost < 0 || !Number.isSafeInteger(w.retries) || w.retries < 0)
            fail('Invalid tool cost or retries');
        const ports = new Set(), inputVariables = new Set(), outputVariables = new Set(), localVariables = new Set(), variableTypes = new Map();
        function port(p, input) {
            identifier(p.name, 'Port name');
            if (['__proto__', 'prototype', 'constructor'].includes(p.name))
                fail('Reserved tool port name ' + p.name + '; declare a canonical port and map the external name in the binding');
            if (ports.has(p.name) || !isVar(p.variable) || !types.has(p.datatype))
                fail('Invalid or duplicate parameter/output at @' + id(p));
            ports.add(p.name);
            const name = p.variable.$var, targetSet = input ? inputVariables : outputVariables;
            if (variableTypes.has(name))
                fail('Port variables must have one declaration: ?' + name);
            targetSet.add(name);
            variableTypes.set(name, [p.datatype]);
            if (Object.hasOwn(p, 'default') && (!matchesDatatype(p.default, p.datatype, types) || p.required))
                fail('A default needs an optional parameter of matching type');
            if (!input && p.scope !== undefined && !['call', 'row'].includes(p.scope))
                fail('Output scope must be call or row');
            return { name: p.name, variable: name, datatype: p.datatype, ...(input ? { required: p.required } : { scope: p.scope ?? 'call' }), ...(Object.hasOwn(p, 'default') ? { default: p.default } : {}), ...(p.description ? { description: p.description } : {}) };
        }
        const params = own('tool.param', 'tool', id(w)).map(p => port(p, true)), outputs = own('tool.output', 'tool', id(w)).map(p => port(p, false));
        const locals = own('tool.local', 'tool', id(w)).map(local => { if (!isVar(local.variable) || !types.has(local.datatype) || variableTypes.has(local.variable.$var))
            fail('Invalid or duplicate tool local'); const name = local.variable.$var; localVariables.add(name); variableTypes.set(name, [local.datatype]); return { variable: name, datatype: local.datatype, ...(local.description ? { description: local.description } : {}) }; });
        const needs = ordered(own('tool.need', 'tool', id(w)), 'tool ' + id(w)).map(n => pattern(n.pattern)), provides = own('tool.provide', 'tool', id(w)).map(p => pattern(p.pattern));
        const needVariables = variables(needs);
        for (const name of needVariables) {
            if (outputVariables.has(name))
                fail('Output variable cannot occur in preconditions: ?' + name);
            if (!inputVariables.has(name) && !localVariables.has(name))
                fail('Precondition variable needs an explicit tool.local: ?' + name);
        }
        for (const name of localVariables)
            if (!needVariables.has(name))
                fail('Unused precondition local ?' + name);
        const available = new Set([...inputVariables, ...outputVariables, ...localVariables]);
        for (const name of variables(provides))
            if (!available.has(name))
                fail('Unbound promised variable ?' + name + ' in ' + w.name);
        const bindable = new Set([...variables(needs), ...variables(provides)]);
        for (const p of params)
            if (provides.length && p.required && !bindable.has(p.variable))
                fail('Input parameter ?' + p.variable + ' has no goal or precondition binding');
        const outcomes = new Map();
        for (const o of own('tool.outcome', 'tool', id(w))) {
            identifier(o.name, 'Outcome name');
            if (outcomes.has(o.name) || !['continue', 'retry', 'disable', 'reconcile', 'stop'].includes(o.action) || !['none', 'yes', 'unknown'].includes(o.applied))
                fail('Invalid outcome ' + o.name);
            if (o.applied === 'unknown' && o.action !== 'reconcile' && o.action !== 'stop')
                fail('Unknown effects must reconcile or stop');
            if (o.action === 'retry' && o.applied !== 'none')
                fail('Automatic retry requires confirmed no effect');
            const observe = own('tool.observe', 'outcome', id(o)).map(x => ({ pattern: pattern(x.pattern, { wildcard: true }), required: x.required })), invalidate = own('tool.invalidate', 'outcome', id(o)).map(x => pattern(x.pattern));
            for (const name of variables([...observe.map(x => x.pattern), ...invalidate]))
                if (!available.has(name))
                    fail('Undeclared observed variable ?' + name + ' in ' + w.name);
            for (const name of variables(invalidate))
                if (!inputVariables.has(name))
                    fail('Invalidation must be bound by call inputs: ?' + name);
            outcomes.set(o.name, { id: id(o), name: o.name, action: o.action, applied: o.applied, observe, invalidate, ...(o.description ? { description: o.description } : {}) });
        }
        if (!outcomes.size)
            fail('Tool ' + w.name + ' must declare its possible outcomes');
        const rec = own('tool.reconcile', 'tool', id(w));
        if (rec.length > 1)
            fail('Duplicate reconciliation adapter');
        const argv = ordered(own('tool.argv', 'tool', id(w)), 'argv ' + id(w)).map(a => { if (isRef(a.value) || Array.isArray(a.value) || (!isVar(a.value) && !['string', 'number', 'boolean'].includes(typeof a.value)))
            fail('Invalid argv token'); for (const name of variables(a.value))
            if (!inputVariables.has(name))
                fail('argv variable must be an input parameter'); return clone(a.value); });
        if (argv.length && !w.executable)
            fail('argv requires a declared executable');
        if (w.executable !== undefined)
            nonempty(w.executable, 'Executable');
        const allPatterns = [...needs, ...provides, ...[...outcomes.values()].flatMap(outcome => [...outcome.observe.map(spec => spec.pattern), ...outcome.invalidate])], semanticVariables = variables([allPatterns, argv]);
        for (const param of params)
            if (!param.required && !Object.hasOwn(param, 'default') && semanticVariables.has(param.variable))
                fail('Optional semantic input requires an explicit default: ?' + param.variable);
        for (const output of outputs)
            if (![...outcomes.values()].some(outcome => outcome.observe.some(spec => variables(spec.pattern).has(output.variable))))
                fail('Output variable has no declared observation binding: ?' + output.variable);
        const rowVariables = new Set(outputs.filter(output => output.scope === 'row').map(output => output.variable));
        function checkVariableTypes(patterns) {
            const constraints = new Map([...variableTypes].map(([name, uses]) => [name, [...uses]]));
            for (const p of patterns) {
                const rowConstraints = new Map();
                for (const [key, value] of Object.entries(p))
                    if (isVar(value) && variableTypes.has(value.$var)) {
                        const datatype = ['concept', 'polarity'].includes(key) ? 'string' : typeof p.concept === 'string' ? facts.get(p.concept)?.slots[key]?.datatype : null;
                        if (datatype) {
                            const target = rowVariables.has(value.$var) ? rowConstraints : constraints;
                            if (!target.has(value.$var))
                                target.set(value.$var, [...variableTypes.get(value.$var)]);
                            target.get(value.$var).push(datatype);
                        }
                    }
                for (const [name, uses] of rowConstraints)
                    if (!typesCompatible(uses, types))
                        fail('Incompatible datatype uses for ?' + name + ' in ' + w.name);
            }
            for (const [name, uses] of constraints)
                if (!typesCompatible(uses, types))
                    fail('Incompatible datatype uses for ?' + name + ' in ' + w.name);
        }
        checkVariableTypes(needs);
        for (const promised of provides)
            checkVariableTypes([...needs, promised]);
        for (const outcome of outcomes.values()) {
            const required = [...needs, ...outcome.invalidate, ...outcome.observe.filter(spec => spec.required).map(spec => spec.pattern)];
            checkVariableTypes(required);
            for (const spec of outcome.observe.filter(spec => !spec.required))
                checkVariableTypes([...required, spec.pattern]);
        }
        const tool = { id: id(w), name: w.name, handler: w.handler, kind: w.kind, cost: w.cost, retries: w.retries, idempotent: w.idempotent, params, outputs, locals, types, needs, provides, outcomes, argv, ...(w.executable ? { executable: w.executable } : {}), ...(w.description ? { description: w.description } : {}), ...(rec.length ? { reconcile: { tool: rec[0].using.$ref, port: rec[0].port, ...(rec[0].receipt ? { receipt: pattern(rec[0].receipt) } : {}) } } : {}) };
        tools.push(tool);
        toolById.set(tool.id, tool);
    }
    for (const tool of tools)
        if (tool.reconcile) {
            const other = toolById.get(tool.reconcile.tool);
            if (!other || !other.params.some(p => p.name === tool.reconcile.port))
                fail('Invalid reconciliation tool or operation port for ' + tool.name);
            if (other.kind === 'write')
                fail('Reconciliation must not be a write tool');
            for (const name of variables(tool.reconcile.receipt)) {
                const param = other.params.find(p => p.variable === name);
                if (!param)
                    fail('Reconciliation receipt must be bound by reconciler inputs: ?' + name);
                if (!param.required && !Object.hasOwn(param, 'default'))
                    fail('Optional reconciliation receipt input requires an explicit default: ?' + name);
                const constraints = [param.datatype];
                for (const [role, value] of Object.entries(tool.reconcile.receipt))
                    if (isVar(value) && value.$var === name) {
                        const datatype = ['concept', 'polarity'].includes(role) ? 'string' : facts.get(tool.reconcile.receipt.concept)?.slots[role]?.datatype;
                        if (datatype)
                            constraints.push(datatype);
                    }
                if (!typesCompatible(constraints, types))
                    fail('Incompatible datatype in reconciliation receipt for ?' + name);
            }
        }
    for (const w of wires.filter(w => w.type === 'goal.intent')) {
        nonempty(w.concept, 'Intent concept');
        if (intents.has(w.concept))
            fail('Duplicate goal intent ' + w.concept);
        const wants = ordered(own('goal.want', 'intent', id(w)), 'intent ' + id(w)).map(p => pattern(p.pattern));
        if (!wants.length)
            fail('Intent has no desired facts');
        for (const variable of variables(wants))
            if (!semanticGoalSchema.order.includes(variable))
                fail('Intent variable must name a semantic-goal role: ?' + variable);
        intents.set(w.concept, { id: id(w), concept: w.concept, wants, ...(w.description ? { description: w.description } : {}) });
    }
    for (const w of wires.filter(w => w.type === 'query.binding')) {
        nonempty(w.concept, 'Query concept');
        role(w.role);
        if (queryBindings.has(w.concept))
            fail('Duplicate query binding ' + w.concept);
        queryBindings.set(w.concept, w.role);
    }
    const queryRoles = new Map();
    for (const w of wires.filter(w => w.type === 'query.role')) {
        const definition = facts.get(w.concept);
        if (!definition || !Object.hasOwn(patternSlots, w.semantic) || ['concept', 'polarity'].includes(w.semantic) || !definition.slots[w.field])
            fail('Invalid query role projection');
        const key = w.concept + '|' + w.semantic;
        if (queryRoles.has(key))
            fail('Duplicate query role projection ' + key);
        queryRoles.set(key, w.field);
    }
    for (const [concept, field] of queryBindings)
        if (facts.has(concept) && !facts.get(concept).slots[field])
            fail('Query binding names an undeclared fact field: ' + concept + '.' + field);
    const catalog = { tools, toolById, intents, queryBindings, queryRoles, facts, types, source };
    catalog.rules = compileRules(wires, { catalog, pattern, ordered, own, target });
    catalog.policies = compilePolicies(wires, { catalog, pattern });
    catalog.transitions = compileTransitions(wires, { catalog, pattern });
    compileSearch(wires, { catalog, pattern });
    catalog.investigations = compileInvestigations(wires, { catalog, pattern });
    for (const w of wires) {
        if (w.type.startsWith('tool.') && w.type !== 'tool.spec' && Object.hasOwn(w, 'tool') && !toolById.has(w.tool.$ref))
            fail('Unknown tool owner at @' + id(w));
        if (['tool.observe', 'tool.invalidate'].includes(w.type))
            target(w.outcome, 'tool.outcome', 'Outcome owner');
        if (['fact.key', 'fact.slot'].includes(w.type) && !factsById.has(w.fact.$ref))
            fail('Unknown fact owner');
        if (w.type === 'goal.want')
            target(w.intent, 'goal.intent', 'Intent owner');
        if (['sg.pattern', 'kb.pattern'].includes(w.type) && !used.has(id(w)))
            fail('Unused pattern @' + id(w));
    }
    for (const w of wires.filter(w => ['sg.pattern', 'kb.pattern'].includes(w.type)))
        if (!isVar(w.concept))
            validateFact({ ...fields(w), polarity: 'positive' }, catalog, { variablesAllowed: true, partial: true });
    return catalog;
}
