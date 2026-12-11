import {validateProjectionOverlay} from '../lib/request-projection.mjs';
/** Declarative calls to host-registered functions and commands.
 * This module is browser portable. SOP data selects a registered target; it never imports or evaluates code.
 */
import { parseSop, serializeCircuit, validateWires } from '../lib/sop.mjs';
import { matchesDatatype, normalizeFact, validateFact } from '../lib/contracts.mjs';
import { typesCompatible } from '../lib/types.mjs';
import { data, isRef, isVar, stableKey, subst, unboxData } from '../lib/terms.mjs';
import { makeNativeObservation, parseNativeObservation, isNativeObservation } from '../lib/native-facts.mjs';
import { parseObservation } from '../lib/observations.mjs';
import { validateOutcomeFacts } from '../lib/outcomes.mjs';
import { throwIfAborted } from '../lib/deadline.mjs';

const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const bindingSchemas = {
  'binding.spec': shape({ tool: 'string', target: 'string', transport: 'string', result: 'string', description: 'string?' }),
  'binding.arg': shape({ binding: 'ref', order: 'number', source: 'string', name: 'string?', value: 'term?' }),
  'binding.outcome': shape({ binding: 'ref', name: 'string', source: 'string', path: 'string?', equals: 'term?', always: 'boolean?' }),
  'binding.fact': shape({ outcome: 'ref', concept: 'string', each: 'string?', polarity: 'string?' }),
  'binding.field': shape({ fact: 'ref', role: 'string', source: 'string', name: 'string?', path: 'string?', value: 'term?', codec: 'string?', optional: 'boolean?' }),
  'binding.report': shape({ status: 'string', declared: 'number', ready: 'number', missing: 'number' }),
  'binding.issue': shape({ report: 'ref', tool: 'string', code: 'string', detail: 'string' }),
};
const DATA_SCHEMAS = Object.fromEntries(Object.entries(bindingSchemas).filter(([key]) => !['binding.report', 'binding.issue'].includes(key)));
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const LIMITS = Object.freeze({ maxFacts: 10000, maxNodes: 100000, maxDepth: 64, maxTextBytes: 8388608 });
const compiledBindings = new WeakMap();
const scalar = value => typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value);
const own = (value, key) => value !== null && value !== undefined && Object.hasOwn(value, key);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const ref = id => ({ $ref: id });
function fail(code, detail) { const error = new TypeError(detail); error.code = code; throw error; }
function limitsOf(limits = {}) {
  const result = { ...LIMITS };
  for (const [name, value] of Object.entries(limits)) {
    if (!own(LIMITS, name) || !Number.isSafeInteger(value) || value < 1 || value > LIMITS[name])
      fail('binding_limits', 'Binding limit must be a positive integer no greater than the host ceiling: ' + name);
    result[name] = value;
  }
  return result;
}
/** Own-property paths: empty means the whole value; /rows/0/name selects a member.
 * ~0 is a tilde and ~1 a slash. No expressions, wildcards or prototype traversal.
 */
function pathOf(path, label) {
  if (typeof path !== 'string' || path !== '' && !path.startsWith('/') || path.length > 2048)
    fail('binding_path', label + ' requires an empty path or a slash-separated property path');
  if (path === '') return [];
  const parts = path.slice(1).split('/').map(part => {
    if (/~(?![01])/u.test(part)) fail('binding_path', 'Invalid path escape in ' + label);
    return part.replaceAll('~1', '/').replaceAll('~0', '~');
  });
  if (parts.length > 64) fail('binding_path', 'Property path is too deep');
  return parts;
}
function select(value, path) {
  let current = value;
  for (const key of path) {
    if (current === null || typeof current !== 'object' || !own(current, key)) return { found: false };
    if (Array.isArray(current) && !/^(0|[1-9]\d*)$/u.test(key)) return { found: false };
    const descriptor = Object.getOwnPropertyDescriptor(current, key);
    if (!descriptor || !own(descriptor, 'value')) fail('binding_data', 'Accessors are not return data');
    current = descriptor.value;
  }
  return { found: true, value: current };
}
/** Copy ordinary data with resource bounds and without invoking getters. */
function copyData(value, limits, { allowUndefined = false } = {}) {
  let nodes = 0, textBytes = 0;
  const active = new Set(), encoder = new TextEncoder();
  function visit(item, depth) {
    if (++nodes > limits.maxNodes || depth > limits.maxDepth) fail('binding_data_budget', 'Return data exceeds the configured structural budget');
    if (item === undefined && allowUndefined) return undefined;
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'string') {
      textBytes += encoder.encode(item).length;
      if (textBytes > limits.maxTextBytes) fail('binding_data_budget', 'Return text exceeds the configured byte budget');
      return item;
    }
    if (typeof item === 'number' && Number.isFinite(item)) return item;
    if (!Array.isArray(item) && !plain(item)) fail('binding_data', 'A projected return value must be finite scalar data, a plain record, a list, or null');
    if (active.has(item)) fail('binding_data', 'A projected return value cannot be cyclic');
    active.add(item);
    const result = Array.isArray(item) ? [] : Object.create(Object.getPrototypeOf(item));
    for (const key of Object.keys(item)) {
      if (Array.isArray(item) && !/^(0|[1-9]\d*)$/u.test(key)) fail('binding_data', 'List return data cannot have named properties');
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (!descriptor || !own(descriptor, 'value')) fail('binding_data', 'Accessors are not return data');
      textBytes += encoder.encode(key).length;
      if (textBytes > limits.maxTextBytes) fail('binding_data_budget', 'Return text exceeds the configured byte budget');
      const child = visit(descriptor.value, depth + 1);
      Object.defineProperty(result, key, { value: child, enumerable: true, configurable: true, writable: true });
    }
    if (Array.isArray(item) && result.length !== item.length || Array.isArray(item) && Object.keys(item).length !== item.length)
      fail('binding_data', 'Sparse return lists are not supported');
    active.delete(item);
    return result;
  }
  return visit(value, 0);
}
function errorData(error, limits) {
  if (!(error instanceof Error)) return copyData(error, limits);
  const result = Object.create(null);
  // Error.name normally lives on a prototype. Only explicit own data is matched.
  for (const key of Object.getOwnPropertyNames(error)) {
    if (key === 'stack') continue;
    const descriptor = Object.getOwnPropertyDescriptor(error, key);
    if (!descriptor || !own(descriptor, 'value')) fail('binding_data', 'Error accessors are not outcome data');
    result[key] = descriptor.value;
  }
  return copyData(result, limits);
}
function codec(value, name) {
  if (name === 'identity') return value;
  if (name === 'trim') {
    if (typeof value !== 'string') fail('binding_codec', 'trim requires text');
    return value.trim();
  }
  if (name === 'boolean') {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string' && ['true', 'false'].includes(value.trim())) return value.trim() === 'true';
    fail('binding_codec', 'boolean requires true or false');
  }
  if (typeof value === 'number') {
    if (name === 'integer' && Number.isSafeInteger(value) || name === 'number' && Number.isFinite(value)) return value;
    fail('binding_codec', 'Numeric value violates the declared conversion');
  }
  const pattern = name === 'integer' ? /^[+-]?\d+$/u : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u;
  if (typeof value !== 'string' || !pattern.test(value.trim())) fail('binding_codec', name + ' requires decimal numeric text');
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed) || name === 'integer' && !Number.isSafeInteger(parsed)) fail('binding_codec', 'Numeric text is outside the supported range');
  return parsed;
}
function registryMap(registry, name) {
  if (registry === undefined) return new Map();
  if (!(registry instanceof Map) && !plain(registry)) fail('binding_registry', name + ' must be a Map or a plain record');
  const entries = registry instanceof Map ? [...registry] : Object.entries(registry);
  for (const [key, value] of entries)
    if (typeof key !== 'string' || !NAME.test(key) || typeof value !== 'function') fail('binding_registry', 'Registered targets require an identifier and a callable implementation');
  return new Map(entries);
}

export function loadToolBindings(source, { catalog } = {}) {
  if (!catalog?.toolById || !catalog?.facts) fail('binding_catalog', 'A loaded tool catalog is required');
  if (typeof source !== 'string' || new TextEncoder().encode(source).length > 1048576) fail('binding_source', 'Bindings require SOP text of at most one MiB');
  const wires = parseSop(source).wires;
  const errors = validateWires(wires, DATA_SCHEMAS);
  for (const wire of wires)
    for (const [key, value] of Object.entries(wire))
      if (Array.isArray(value) || isVar(value) || key !== 'id' && isRef(value) && !['binding', 'outcome', 'fact'].includes(key))
        errors.push('@' + wire.id.$ref + ': a binding field must have one ground value');
  if (errors.length) fail('binding_schema', errors.join('; '));
  const byId = new Map(wires.map(wire => [wire.id.$ref, wire])), used = new Set(), byTool = new Map();
  function children(parent, type, relation) { return wires.filter(wire => wire.type === type && wire[relation].$ref === parent.id.$ref); }
  function use(wire) { used.add(wire.id.$ref); return wire; }
  function metadata(row, allowed) {
    for (const key of ['name', 'path', 'value'])
      if (own(row, key) && !allowed.includes(key)) fail('binding_schema', '@' + row.id.$ref + ': ' + row.source + ' cannot use ' + key);
  }
  for (const row of wires.filter(wire => wire.type === 'binding.spec')) {
    use(row);
    const tool = catalog.tools.find(tool => tool.name === row.tool);
    if (!tool || byTool.has(row.tool)) fail('binding_tool', 'Missing or duplicate tool binding: ' + row.tool);
    if (!NAME.test(row.target) || !['function', 'command', 'adapter'].includes(row.transport) || !['project', 'sop'].includes(row.result))
      fail('binding_spec', 'Unknown binding transport, result mode, or target identifier');
    if (row.transport === 'command' && tool.executable !== row.target)
      fail('binding_command', 'A command target must equal tool.executable');
    const args = children(row, 'binding.arg', 'binding').map(use).sort((a, b) => a.order - b.order);
    if (row.transport !== 'function' && args.length) fail('binding_arg', 'Only a function binding declares positional binding.arg entries');
    for (const [index, arg] of args.entries()) {
      if (arg.order !== index + 1) fail('binding_arg', 'Function argument positions must be consecutive, unique, and start at one');
      if (!['argument', 'arguments', 'operation', 'signal', 'context', 'literal'].includes(arg.source)) fail('binding_arg', 'Unknown argument source');
      metadata(arg, arg.source === 'argument' ? ['name'] : arg.source === 'literal' ? ['value'] : []);
      if (arg.source === 'argument' && !tool.params.some(param => param.name === arg.name)) fail('binding_arg', 'An argument source must name a declared tool parameter');
      if (arg.source === 'literal' && (!own(arg, 'value') || !scalar(arg.value))) fail('binding_arg', 'A literal argument must be a scalar SOP value');
    }
    const outcomes = [], selectors = new Set();
    for (const outcomeRow of children(row, 'binding.outcome', 'binding')) {
      use(outcomeRow);
      const declared = tool.outcomes.get(outcomeRow.name);
      if (!declared || !['return', 'throw'].includes(outcomeRow.source)) fail('binding_outcome', 'A binding outcome must name a declared outcome and return/throw source');
      const unconditional = outcomeRow.always === true;
      if (unconditional && (own(outcomeRow, 'equals') || own(outcomeRow, 'path')) || !unconditional && (!own(outcomeRow, 'equals') || !scalar(outcomeRow.equals)))
        fail('binding_outcome', 'An outcome requires either always=true or an explicit scalar equality selector');
      if (own(outcomeRow, 'always') && outcomeRow.always !== true) fail('binding_outcome', 'Omit always or set it to true');
      if (unconditional && outcomeRow.source === 'throw') fail('binding_outcome', 'Thrown errors require an explicit equality selector; unmapped errors remain transport failures');
      const outcomePath = pathOf(outcomeRow.path ?? '', 'outcome');
      const selector = stableKey([outcomeRow.source, unconditional, outcomePath, outcomeRow.equals]);
      if (selectors.has(selector)) fail('binding_outcome', 'Duplicate outcome equality selector');
      selectors.add(selector);
      const facts = [];
      for (const factRow of children(outcomeRow, 'binding.fact', 'outcome')) {
        use(factRow);
        const spec = catalog.facts.get(factRow.concept);
        if (!spec || !['positive', 'negative'].includes(factRow.polarity ?? 'positive')) fail('binding_fact', 'A fact projection requires a declared concept and polarity');
        if (!declared.observe.some(entry => typeof entry.pattern.concept !== 'string' || entry.pattern.concept === factRow.concept))
          fail('binding_fact', 'Projected fact is outside the declared outcome footprint');
        const roles = new Set(), fields = [];
        for (const fieldRow of children(factRow, 'binding.field', 'fact')) {
          use(fieldRow);
          if (roles.has(fieldRow.role) || !own(spec.slots, fieldRow.role)) fail('binding_field', 'A projected role must be declared once in its fact schema');
          roles.add(fieldRow.role);
          if (!['argument', 'result', 'row', 'literal', 'operation', 'null'].includes(fieldRow.source)) fail('binding_field', 'Unknown fact field source');
          metadata(fieldRow, fieldRow.source === 'argument' ? ['name', 'path'] : ['result', 'row'].includes(fieldRow.source) ? ['path'] : fieldRow.source === 'literal' ? ['value'] : []);
          if (fieldRow.source === 'argument' && !tool.params.some(param => param.name === fieldRow.name)) fail('binding_field', 'A field argument source must name a tool parameter');
          if (fieldRow.source === 'row' && factRow.each === undefined) fail('binding_field', 'A row field needs binding.fact each');
          if (fieldRow.source === 'literal' && (!own(fieldRow, 'value') || !scalar(fieldRow.value))) fail('binding_field', 'A literal fact field must be a scalar SOP value');
          if (fieldRow.optional && (spec.slots[fieldRow.role].required || spec.keys.includes(fieldRow.role))) fail('binding_field', 'A required fact role cannot be projected optionally');
          if (!['identity', 'trim', 'integer', 'number', 'boolean'].includes(fieldRow.codec ?? 'identity')) fail('binding_codec', 'Unknown field codec');
          const conversion = fieldRow.codec ?? 'identity', fieldPath = pathOf(fieldRow.path ?? '', 'field');
          if (['literal', 'null'].includes(fieldRow.source)) {
            const literal = codec(fieldRow.source === 'null' ? null : fieldRow.value, conversion);
            if (!matchesDatatype(data(literal), spec.slots[fieldRow.role].datatype, catalog.types)) fail('binding_field', 'A literal projection violates its fact role datatype');
          }
          if (fieldRow.source === 'argument') {
            const parameter = tool.params.find(param => param.name === fieldRow.name);
            if (!parameter.required && !own(parameter, 'default') && !fieldRow.optional) fail('binding_field', 'An optional parameter needs a default or optional fact projection');
            if (!fieldPath.length && conversion === 'identity' && !typesCompatible([parameter.datatype, spec.slots[fieldRow.role].datatype], catalog.types))
              fail('binding_field', 'Argument projection and fact role datatypes are incompatible');
          }
          fields.push({ ...fieldRow, pathParts: fieldPath, codec: conversion });
        }
        for (const [role, slot] of Object.entries(spec.slots))
          if ((slot.required || spec.keys.includes(role)) && !roles.has(role)) fail('binding_field', 'A fact projection omits required role ' + factRow.concept + '.' + role);
        facts.push({ ...factRow, fields, eachParts: factRow.each === undefined ? null : pathOf(factRow.each, 'each') });
      }
      for (const required of declared.observe.filter(entry => entry.required))
        if (!facts.some(fact => (typeof required.pattern.concept !== 'string' || required.pattern.concept === fact.concept) && (typeof required.pattern.polarity !== 'string' || required.pattern.polarity === (fact.polarity ?? 'positive'))))
          fail('binding_fact', 'A projected outcome omits a required observation concept');
      outcomes.push({ ...outcomeRow, unconditional, pathParts: outcomePath, facts });
    }
    if (row.result === 'sop' && outcomes.length || row.result === 'project' && !outcomes.some(outcome => outcome.source === 'return'))
      fail('binding_outcome', 'SOP passthrough uses no projections; projected output needs at least one return outcome');
    for (const kind of ['return', 'throw']) {
      const group = outcomes.filter(outcome => outcome.source === kind);
      if (group.length > 1 && group.some(outcome => outcome.unconditional)) fail('binding_outcome', 'An unconditional return selector cannot overlap other selectors');
    }
    byTool.set(tool.name, { ...row, tool, args, outcomes });
  }
  for (const wire of wires) if (!used.has(wire.id.$ref)) {
    const relation = wire.binding ?? wire.outcome ?? wire.fact;
    fail('binding_reference', '@' + wire.id.$ref + ': unowned or unreachable binding row' + (relation && !byId.has(relation.$ref) ? ' (missing owner)' : ''));
  }
  const result = Object.freeze({ source, count: byTool.size, tools: Object.freeze([...byTool.keys()]), entries: Object.freeze([...byTool.values()].map(entry => Object.freeze({ tool: entry.tool.name, target: entry.target, transport: entry.transport, result: entry.result }))) });
  compiledBindings.set(result, { catalog, byTool });
  return result;
}

function prepared(options) {
  const catalog = options.catalog;
  const bindings = options.bindings ?? loadToolBindings(options.bindingText, { catalog });
  const compiled = compiledBindings.get(bindings);
  if (!compiled || compiled.catalog !== catalog) fail('binding_compiled', 'Use bindings loaded against this exact catalog');
  const targets = { function: registryMap(options.functions, 'functions'), command: registryMap(options.commands, 'commands'), adapter: registryMap(options.adapters, 'adapters') };
  return { bindings, compiled, targets };
}
export function inspectToolBindings(options) {
  const { compiled, targets } = prepared(options), issues = [];
  let ready = 0;
  for (const tool of options.catalog.tools) {
    const binding = compiled.byTool.get(tool.name);
    if (!binding) issues.push({ tool: tool.name, code: 'missing_binding', detail: 'The tool has a semantic contract but no invocation binding.' });
    else if (!targets[binding.transport].has(binding.target)) issues.push({ tool: tool.name, code: 'missing_target', detail: 'The host has not registered target ' + binding.target + '.' });
    else ready++;
  }
  const status = issues.length ? 'incomplete' : 'ready';
  const text = serializeCircuit([{ id: ref('bindings'), type: 'binding.report', status, declared: options.catalog.tools.length, ready, missing: issues.length }, ...issues.map((issue, index) => ({ id: ref('binding_issue_' + (index + 1)), type: 'binding.issue', report: ref('bindings'), ...issue }))]);
  return { status, ready, issues, text };
}

export function createBoundInvoker(options) {
  const { bindings, compiled, targets } = prepared(options), catalog = options.catalog, limits = limitsOf(options.limits);
  const unavailableReasons = new Map(options.unavailableReasons ?? []);
  const availability = Object.freeze(catalog.tools.map(tool => {
    const binding = compiled.byTool.get(tool.name), available = Boolean(binding && targets[binding.transport].has(binding.target));
    return Object.freeze({ tool: tool.name, available, reason: !binding ? 'missing_binding' : !available ? unavailableReasons.get(tool.name)??'missing_target' : 'registered' });
  }));
  const invoke = async invocation => {
    throwIfAborted(invocation.signal);
    const tool = catalog.toolById.get(invocation.tool?.id);
    if (!tool || tool.name !== invocation.tool.name) fail('binding_tool', 'The invocation must identify a tool in this catalog');
    const binding = compiled.byTool.get(tool.name);
    if (!binding) fail('binding_missing', 'No invocation binding exists for tool ' + tool.name);
    if (!targets[binding.transport].has(binding.target)) fail('binding_missing_target', 'The host has not registered target ' + binding.target + ' for ' + tool.name);
    if (typeof invocation.operation !== 'string' || !invocation.operation || /\s/u.test(invocation.operation)) fail('binding_operation', 'An invocation requires a single-token operation identity');
    if (!plain(invocation.args)) fail('binding_arguments', 'Invocation args must be a plain record');
    const args = copyData(invocation.args, limits), symbolic = new Map();
    for (const key of Object.keys(args)) if (!tool.params.some(param => param.name === key)) fail('binding_arguments', 'Unknown invocation parameter ' + key);
    for (const param of tool.params) {
      if (!own(args, param.name) && own(param, 'default')) args[param.name] = copyData(unboxData(param.default), limits);
      if (!own(args, param.name)) {
        if (param.required) fail('binding_arguments', 'Missing invocation parameter ' + param.name);
        continue;
      }
      const value = data(args[param.name]);
      if (!matchesDatatype(value, param.datatype, catalog.types)) fail('binding_arguments', 'Invocation parameter violates its datatype: ' + param.name);
      symbolic.set(param.variable, value);
    }
    const context = Object.freeze({ operation: invocation.operation, signal: invocation.signal, tool: tool.name });
    const targetArgs = copyData(args, limits);
    const implementation = targets[binding.transport].get(binding.target);
    const argv = tool.argv.map(term => {
      const value = subst(term, symbolic);
      if (!scalar(value)) fail('binding_arguments', 'Command argument is not a scalar value');
      return String(value);
    });
    if (binding.transport === 'command' && (!Array.isArray(invocation.argv) || stableKey(argv) !== stableKey(invocation.argv))) fail('binding_arguments', 'Command argv differs from the declared grounded argument vector');
    let raw, kind = 'return', originalError;
    try {
      if (binding.transport === 'function') {
        const positional = binding.args.map(arg => arg.source === 'argument' ? targetArgs[arg.name] : arg.source === 'arguments' ? targetArgs : arg.source === 'operation' ? context.operation : arg.source === 'signal' ? context.signal : arg.source === 'context' ? context : arg.value);
        raw = await implementation(...positional);
      } else if (binding.transport === 'command') raw = await implementation([...argv], context);
      else raw = await implementation({ ...invocation, tool, args: targetArgs, argv: [...argv] });
    } catch (error) {
      throwIfAborted(invocation.signal);
      if (binding.result === 'sop' || !binding.outcomes.some(outcome => outcome.source === 'throw')) throw error;
      originalError = error;
      raw = errorData(error, limits);
      kind = 'throw';
    }
    // A target may ignore cancellation and resolve late. Never turn that into an observation.
    throwIfAborted(invocation.signal);
    if (binding.result === 'sop') {
      const source = binding.transport === 'command' ? raw?.stdout : raw;
      if (typeof source !== 'string' || new TextEncoder().encode(source).length > limits.maxTextBytes) fail('binding_sop', 'A SOP binding must return bounded SOP text');
      const observation = isNativeObservation(source) ? parseNativeObservation(source, { catalog, operation: context.operation, tool: tool.name }) : parseObservation(source, { catalog, operation: context.operation, tool: tool.name });
      if (observation.operation !== context.operation || observation.tool !== tool.name) fail('binding_sop', 'Returned SOP observation identifies another operation or tool');
      const outcome = tool.outcomes.get(observation.outcome);
      if (!outcome) fail('binding_outcome', 'Returned SOP names an undeclared outcome');
      if (observation.facts.length > limits.maxFacts) fail('binding_data_budget', 'Returned SOP has too many facts');
      validateOutcomeFacts(observation.facts, tool, outcome, catalog, symbolic);
      return source;
    }
    const result = kind === 'throw' ? raw : copyData(raw, limits, { allowUndefined: true });
    const matching = binding.outcomes.filter(outcome => {
      if (outcome.source !== kind) return false;
      if (outcome.unconditional) return true;
      const selected = select(result, outcome.pathParts);
      return selected.found && selected.value === outcome.equals;
    });
    if (!matching.length && originalError) throw originalError;
    if (matching.length !== 1) fail('binding_outcome', matching.length ? 'Return value matches multiple outcome selectors' : 'Return value matches no declared outcome selector');
    const selected = matching[0], facts = [];
    for (const projection of selected.facts) {
      let rows = [undefined];
      if (projection.eachParts !== null) {
        const list = select(result, projection.eachParts);
        if (!list.found || !Array.isArray(list.value)) fail('binding_projection', 'A repeated fact projection requires a returned list');
        rows = list.value;
      }
      for (const row of rows) {
        if (facts.length >= limits.maxFacts) fail('binding_data_budget', 'Projected observation exceeds its fact budget');
        const fact = { concept: projection.concept, polarity: projection.polarity ?? 'positive' };
        for (const field of projection.fields) {
          const root = field.source === 'argument' ? args[field.name] : field.source === 'result' ? result : field.source === 'row' ? row : field.source === 'operation' ? context.operation : field.source === 'null' ? null : field.value;
          const value = select(root, field.pathParts);
          if (!value.found || value.value === undefined) {
            if (field.optional) continue;
            fail('binding_projection', 'Returned data is missing required fact role ' + projection.concept + '.' + field.role);
          }
          fact[field.role] = data(codec(value.value, field.codec));
        }
        const normalized = normalizeFact(fact);
        validateFact(normalized, catalog);
        facts.push(normalized);
      }
    }
    validateOutcomeFacts(facts, tool, tool.outcomes.get(selected.name), catalog, symbolic);
    return makeNativeObservation({ operation: context.operation, tool: tool.name, outcome: selected.name, facts, catalog });
  };
  Object.defineProperties(invoke, {
    availability: { value: availability, enumerable: true },
    catalogSource: { value: catalog.source, enumerable: true },
    withCatalogExtension: { value(extensionText) {
      const overlay = validateProjectionOverlay(catalog, extensionText);
      return createBoundInvoker({catalog:overlay.catalog, bindingText:bindings.source,
        functions:targets.function, commands:targets.command, adapters:targets.adapter, limits, unavailableReasons});
    } },

  });
  return invoke;
}
