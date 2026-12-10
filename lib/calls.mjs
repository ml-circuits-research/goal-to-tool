/** Executable SOP call boundary: the selected invocation is decoded from the circuit. */
import { parseSop, validateWires } from './sop.mjs';
import { matchesDatatype, schemasText } from './contracts.mjs';
import { isRef, isVar, isData, subst } from './terms.mjs';
import { typesCompatible } from './types.mjs';
import { decodeValueReference } from './values.mjs';
import { checkSemanticGoal } from './semantic-goal.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const runtimeSchemas = {
    'agent.plan': shape({ execution: 'string', revision: 'number', beliefRevision: 'number', complete: 'boolean', cost: 'number', reason: 'string' }),
    'agent.call': shape({ plan: 'ref', tool: 'string', contract: 'string', ready: 'boolean', selected: 'boolean', operation: 'string?', executable: 'string?' }),
    'agent.argument': shape({ call: 'ref', name: 'string', value: 'term' }),
    'agent.output': shape({ call: 'ref', name: 'string', datatype: 'string' }),
    'agent.dependency': shape({ before: 'ref', after: 'ref' }),
    'agent.argv': shape({ call: 'ref', order: 'number', value: 'term' }),
    'agent.event': shape({ order: 'number', kind: 'string', iteration: 'number', operation: 'string?', tool: 'string?', outcome: 'string?', detail: 'string?', added: 'number?', removed: 'number?', beliefRevision: 'number?' }),
    'agent.report': shape({ execution: 'string', status: 'string', steps: 'number', plans: 'number', observations: 'number', beliefRevision: 'number', detail: 'string' }),
};
export const runtimeSchemaText = () => schemasText(runtimeSchemas, 'runtime_schema_');
const fail = message => { throw new TypeError(message); };
const scalar = value => typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value));
export function decodeSelectedCall(text, catalog) {
    const parsed = parseSop(text), allWires = parsed.wires, wires = allWires.filter(wire => !wire.type.startsWith('semantic-goal.')), literalWires = allWires.filter(wire => wire.type.startsWith('semantic-goal.')), errors = validateWires(wires, runtimeSchemas);
    for (const wire of wires)
        for (const [key, value] of Object.entries(wire))
            if (Array.isArray(value))
                errors.push('@' + wire.id.$ref + ': repeated scalar field ' + key);
    if (literalWires.length) {
        const lines = text.split(/\r?\n/), literalText = literalWires.map(wire => lines[parsed.sourceLocations[wire.id.$ref] - 1]).join('\n'), checked = checkSemanticGoal(literalText, { mode: 'context' });
        if (!checked.ok)
            errors.push('Invalid semantic-goal literal subgraph: ' + checked.findings.map(f => f.code).join(', '));
    }
    if (errors.length)
        fail(errors.join('; '));
    const byId = new Map(allWires.map(wire => [wire.id.$ref, wire])), consumedLiterals = new Set(), decodedValues = new Map();
    function target(reference, type, label) {
        const wire = isRef(reference) ? byId.get(reference.$ref) : undefined;
        if (wire?.type !== type)
            fail(label + ' must reference a local ' + type);
        return wire;
    }
    const plans = wires.filter(wire => wire.type === 'agent.plan');
    if (plans.length !== 1)
        fail('An executable circuit requires exactly one agent.plan');
    const callRows = wires.filter(wire => wire.type === 'agent.call'), tools = new Map();
    for (const call of callRows) {
        target(call.plan, 'agent.plan', 'Call plan');
        const tool = catalog.toolById.get(call.contract);
        if (!tool || tool.name !== call.tool)
            fail('Call tool and contract must match the catalog');
        if (call.executable !== tool.executable)
            fail('Call executable must match its contract');
        tools.set(call.id.$ref, tool);
    }
    const argumentRows = new Map(), outputRows = new Map(), argvRows = new Map(), dependencies = [], futureUses = [];
    for (const wire of wires) {
        if (['agent.argument', 'agent.output', 'agent.argv'].includes(wire.type)) {
            const owner = target(wire.call, 'agent.call', 'Port owner'), tool = tools.get(owner.id.$ref);
            const collection = wire.type === 'agent.argument' ? argumentRows : wire.type === 'agent.output' ? outputRows : argvRows;
            const rows = collection.get(owner.id.$ref) ?? [];
            if (wire.type === 'agent.argv') {
                if (!Number.isSafeInteger(wire.order) || wire.order < 1 || rows.some(row => row.order === wire.order))
                    fail('Argument token order must be positive and unique');
            }
            else {
                const ports = wire.type === 'agent.argument' ? tool.params : tool.outputs, port = ports.find(port => port.name === wire.name);
                if (!port || rows.some(row => row.name === wire.name))
                    fail('Undeclared or duplicate call port ' + wire.name);
                if (wire.type === 'agent.output' && wire.datatype !== port.datatype)
                    fail('Output datatype must match its contract');
            }
            if (Object.hasOwn(wire, 'value')) {
                let value = wire.value;
                if (isRef(value)) {
                    const referenced = byId.get(value.$ref);
                    if (!referenced)
                        fail('Call value must reference a local agent.output or literal carrier');
                    if (referenced.type === 'agent.output') {
                        const producer = target(referenced.call, 'agent.call', 'Output producer'), producerTool = tools.get(producer.id.$ref), output = producerTool.outputs.find(output => output.name === referenced.name);
                        if (!output || output.datatype !== referenced.datatype)
                            fail('Future output does not match its producer contract');
                        if (wire.type === 'agent.argument') {
                            const param = tool.params.find(param => param.name === wire.name);
                            if (!typesCompatible([param.datatype, output.datatype], catalog.types))
                                fail('Future output datatype is incompatible with its argument');
                        }
                        futureUses.push({ producer: producer.id.$ref, consumer: owner.id.$ref });
                    }
                    else {
                        const decoded = decodeValueReference(value, byId, { used: consumedLiterals });
                        if (!decoded.handled)
                            fail('Call values can reference only literal carriers or future outputs');
                        value = decoded.value;
                    }
                }
                else if (!scalar(value) && value !== null && !isData(value))
                    fail('Call values must be scalar literals, typed data or output references');
                if (wire.type === 'agent.argument' && !isRef(value)) {
                    const param = tool.params.find(param => param.name === wire.name);
                    if (!matchesDatatype(value, param.datatype, tool.types))
                        fail('Invalid argument datatype for ' + wire.name);
                }
                decodedValues.set(wire.id.$ref, value);
            }
            rows.push(wire);
            collection.set(owner.id.$ref, rows);
        }
        else if (wire.type === 'agent.dependency') {
            const before = target(wire.before, 'agent.call', 'Dependency source'), after = target(wire.after, 'agent.call', 'Dependency target');
            if (before === after)
                fail('A call cannot depend on itself');
            dependencies.push(wire);
        }
    }
    const adjacency = new Map(callRows.map(row => [row.id.$ref, new Set()]));
    for (const dependency of dependencies) {
        const edges = adjacency.get(dependency.before.$ref);
        if (edges.has(dependency.after.$ref))
            fail('Duplicate call dependency');
        edges.add(dependency.after.$ref);
    }
    const active = new Set(), finished = new Set();
    function acyclic(id) { if (active.has(id))
        fail('Cyclic call dependencies'); if (finished.has(id))
        return; active.add(id); for (const next of adjacency.get(id))
        acyclic(next); active.delete(id); finished.add(id); }
    callRows.forEach(row => acyclic(row.id.$ref));
    function precedes(before, after, seen = new Set()) { if (seen.has(before))
        return false; seen.add(before); for (const next of adjacency.get(before)) {
        if (next === after || precedes(next, after, seen))
            return true;
    } return false; }
    for (const use of futureUses)
        if (use.producer === use.consumer || !precedes(use.producer, use.consumer))
            fail('Future output requires a producer dependency');
    for (const wire of literalWires)
        if (!consumedLiterals.has(wire.id.$ref))
            fail('Unbound literal carrier in call circuit');
    const selected = callRows.filter(call => call.selected);
    if (selected.length !== 1)
        fail('An executable circuit requires exactly one selected call');
    const call = selected[0], tool = tools.get(call.id.$ref);
    if (!call.ready)
        fail('The selected call must be ready');
    if (typeof call.operation !== 'string' || !call.operation || /\s/u.test(call.operation))
        fail('The selected call requires a single-token operation identity');
    const supplied = new Map();
    for (const row of argumentRows.get(call.id.$ref) ?? []) {
        const value = decodedValues.get(row.id.$ref);
        if (isRef(value) || isVar(value))
            fail('The selected call must have grounded arguments, not future outputs');
        const param = tool.params.find(param => param.name === row.name);
        if (!matchesDatatype(value, param.datatype, tool.types))
            fail('Invalid argument datatype for ' + row.name);
        supplied.set(row.name, value);
    }
    for (const param of tool.params) {
        if (!supplied.has(param.name) && Object.hasOwn(param, 'default'))
            supplied.set(param.name, param.default);
        if (param.required && !supplied.has(param.name))
            fail('Missing required argument ' + param.name);
    }
    if (dependencies.some(wire => wire.after.$ref === call.id.$ref))
        fail('The selected call has an unresolved dependency');
    const args = Object.fromEntries(supplied), bindings = new Map(tool.params.filter(param => supplied.has(param.name)).map(param => [param.variable, supplied.get(param.name)]));
    const argv = tool.argv.map(template => {
        const value = subst(template, bindings);
        if (!scalar(value))
            fail('Command argument template is not grounded');
        return String(value);
    });
    const declared = [...(argvRows.get(call.id.$ref) ?? [])].sort((a, b) => a.order - b.order);
    if (declared.length !== argv.length || declared.some((row, index) => { const value = decodedValues.get(row.id.$ref); return row.order !== index + 1 || !scalar(value) || String(value) !== argv[index]; }))
        fail('Declared argv does not match the grounded tool template');
    return { tool, args, operation: call.operation, argv };
}
