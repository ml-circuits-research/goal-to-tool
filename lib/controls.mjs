/** Operational preferences are ordinary semantic-goal wires with a closed interpretation. */
import { parseSop } from './sop.mjs';
import { checkSemanticGoal } from './semantic-goal.mjs';
import { decodeValueReference, emitSemantic, createValueWriter } from './values.mjs';
import { unboxData, isRef, stableKey } from './terms.mjs';
const definition = (concept, property, kind, defaultValue, extra = {}) => ({ concept, property, kind, default: defaultValue, ...extra });
export const controlDefinitions = [
    definition('execution', 'max-steps', 'integer', 40, { minimum: 0 }),
    definition('execution', 'max-cost', 'number', null, { minimum: 0 }),
    definition('execution', 'max-retries', 'integer', null, { minimum: 0 }),
    definition('execution', 'max-replays', 'integer', 3, { minimum: 0 }),
    definition('execution', 'yield-after', 'integer', null, { minimum: 1 }),
    definition('execution', 'persistence', 'enum', 'memory', { values: ['memory', 'durable'] }),
    definition('execution', 'resume', 'enum', 'auto', { values: ['auto', 'require', 'never'] }),
    definition('execution', 'on-uncertain', 'enum', 'reconcile', { values: ['reconcile', 'stop'] }),
    definition('execution', 'allow-write', 'boolean', true),
    definition('execution', 'report', 'enum', 'full', { values: ['full', 'summary'] }),
    definition('execution', 'call-timeout', 'duration', 30000, { minimum: 1 }),
    definition('execution', 'time-budget', 'duration', null, { minimum: 1 }),
    definition('execution', 'task-binding', 'enum', 'stable', { values: ['stable', 'live'] }),
    definition('planning', 'grounded-fact-sharing', 'boolean', false),
    definition('planning', 'partial-frontier', 'enum', 'off', { values: ['off', 'required'] }),
    definition('planning', 'mode', 'enum', 'auto', { values: ['auto', 'global', 'reactive'] }),
    definition('planning', 'max-depth', 'integer', 18, { minimum: 1 }),
    definition('planning', 'max-expansions', 'integer', 15000, { minimum: 1 }),
    definition('planning', 'max-solutions', 'integer', 256, { minimum: 1 }),
    definition('planning', 'max-states', 'integer', 2000, { minimum: 1 }),
    definition('planning', 'global-depth', 'integer', 30, { minimum: 1 }),
    definition('planning', 'max-groundings', 'integer', 50000, { minimum: 1 }),
    definition('inference', 'strategy', 'enum', 'incremental', { values: ['incremental', 'full'] }),
    definition('inference', 'max-rounds', 'integer', 64, { minimum: 1 }),
    definition('inference', 'max-matches', 'integer', 50000, { minimum: 1 }),
    definition('inference', 'max-derived', 'integer', 10000, { minimum: 1 }),
    definition('knowledge', 'max-age', 'duration', null, { minimum: 1, scoped: true }),
    definition('knowledge', 'observed-after', 'time', null, { scoped: true }),
    definition('knowledge', 'freshness', 'enum', 'known', { values: ['known', 'current-run'], scoped: true }),
    definition('knowledge', 'coverage', 'enum', 'known', { values: ['known', 'complete'], scoped: true }),
    definition('knowledge', 'source', 'string', null, { scoped: true }),
    definition('knowledge', 'store', 'enum', 'memory', { values: ['memory', 'external'] }),
    definition('knowledge', 'index', 'enum', 'role', { values: ['role', 'scan'] }),
    definition('query', 'selection', 'enum', 'unique', { values: ['unique', 'first', 'all'], scoped: true }),
    definition('interpretation', 'mode', 'enum', 'ask', { values: ['strict', 'ask', 'auto-equivalent'] }),
    definition('interpretation', 'max-candidates', 'integer', 8, { minimum: 1 }),
    definition('interpretation', 'max-edits', 'integer', 2, { minimum: 1 }),
    definition('interpretation', 'max-probes', 'integer', 16, { minimum: 1 }),
    definition('retrieval', 'page-size', 'integer', 100, { minimum: 1 }),
    definition('retrieval', 'max-pages', 'integer', 100, { minimum: 1 }),
    definition('retrieval', 'max-facts', 'integer', 10000, { minimum: 1 }),
    definition('retrieval', 'max-examined', 'integer', 10000, { minimum: 1 }),
    definition('retrieval', 'max-depth', 'integer', 18, { minimum: 1 }),
    definition('retrieval', 'max-patterns', 'integer', 128, { minimum: 1 }),
    definition('retrieval', 'max-expansions', 'integer', 5000, { minimum: 1 }),
    definition('tool', 'enabled', 'boolean', true, { topicRequired: true }),
    definition('tool', 'penalty', 'number', 0, { minimum: 0, topicRequired: true }),
    definition('tool', 'max-retries', 'integer', null, { minimum: 0, topicRequired: true }),
];
const definitions = new Map(controlDefinitions.map(d => [d.concept + '.' + d.property, d]));
/** Exact duration aliases only; ambiguous `m` is deliberately not interpreted. */
export const durationUnits=Object.freeze({millisecond:1,milliseconds:1,ms:1,second:1000,seconds:1000,s:1000,sec:1000,minute:60000,minutes:60000,min:60000,hour:3600000,hours:3600000,h:3600000,hr:3600000,day:86400000,days:86400000,d:86400000});
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const controlSchemas = {
    'control.option': shape({ concept: 'string', property: 'string', kind: 'string', scope: 'string', default: 'term?', minimum: 'number?' }),
    'control.choice': shape({ option: 'ref', value: 'string' }),
    'control.unit': shape({ option: 'ref', name: 'string', factor: 'number' }),
};
const fail = message => { const error = new Error(message); error.status = 'invalid_input'; throw error; };
const many = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
function parsed(text, mode) { const checked = checkSemanticGoal(text, { mode }); if (!checked.ok) {
    const error = new Error('Invalid preference circuit: ' + checked.findings.map(f => f.code).join('; '));
    error.status = 'invalid_input'; error.goalIssue = { kind: 'invalid_schema', findings: checked.findings }; throw error;
} return parseSop(text).wires; }
function valueOf(wire, byId, spec) {
    const hasNumber = Object.hasOwn(wire, 'quantity'), hasTheme = Object.hasOwn(wire, 'theme');
    if (hasNumber === hasTheme)
        fail('Preference @' + wire.id.$ref + ' requires exactly one quantity or theme');
    let value = hasNumber ? wire.quantity : wire.theme;
    if (isRef(value)) {
        const decoded = decodeValueReference(value, byId);
        if (!decoded.handled)
            fail('A preference value must be a literal');
        value = unboxData(decoded.value);
    }
    if (spec.kind === 'boolean' && ['true', 'false'].includes(value))
        value = value === 'true';
    if (spec.kind === 'duration') {
        const scale = Object.hasOwn(durationUnits,wire.unit??'millisecond')?durationUnits[wire.unit??'millisecond']:undefined;
        if (!scale || !Number.isSafeInteger(value) || value < 1 || !Number.isSafeInteger(value * scale))
            fail('Invalid duration for '+spec.concept+'.'+spec.property+'. Use a positive integer and a declared duration unit.');
        value *= scale;
    }
    else if (wire.unit !== undefined)
        fail('Only a duration preference has a unit');
    if (spec.kind === 'time') {
        if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value)))
            fail('observed-after requires an ISO timestamp with timezone');
        value = Date.parse(value);
    }
    if (['integer', 'duration'].includes(spec.kind) && !Number.isSafeInteger(value))
        fail(spec.property + ' requires a safe integer');
    if (spec.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value)))
        fail(spec.property + ' requires a finite number');
    if (spec.kind === 'boolean' && typeof value !== 'boolean')
        fail(spec.property + ' requires true or false');
    if (spec.kind === 'enum' && !spec.values.includes(value))
        fail('Unsupported ' + spec.property + ': ' + String(value));
    if (spec.kind === 'string' && (typeof value !== 'string' || !value.trim()))
        fail(spec.property + ' requires text');
    if (spec.minimum !== undefined && value < spec.minimum)
        fail(spec.property + ' is below its minimum');
    if (wire.polarity !== undefined) {
        if (wire.polarity !== 'negative' || spec.kind !== 'boolean')
            fail('Only Boolean preferences accept negative polarity');
        value = !value;
    }
    return value;
}
export function compileControls(requestText, contextText = '') {
    const values = new Map(), origins = new Map(), requestWires = parsed(requestText, 'circuit'), contextWires = parsed(contextText, 'context'), root = requestWires[0];
    const linked = new Set(many(root?.given).filter(isRef).map(v => v.$ref));
    for (const [source, wires] of [['context', contextWires], ['request', requestWires]]) {
        const byId = new Map(wires.map(w => [w.id.$ref, w])), local = new Map();
        for (const wire of wires.filter(w => w.type === 'semantic-goal.preference')) {
            if (source === 'request' && !linked.has(wire.id.$ref))
                fail('Preference @' + wire.id.$ref + ' must be linked from the root task with given');
            if (typeof wire.concept !== 'string' || typeof wire.property !== 'string')
                fail('A preference requires one concept and one property');
            const key = wire.concept + '.' + wire.property, spec = definitions.get(key);
            if (!spec)
                fail('Uninterpreted operational preference ' + key);
            for (const field of Object.keys(wire))
                if (!['id', 'type', 'concept', 'property', 'quantity', 'theme', 'unit', 'topic', 'agent', 'modality', 'polarity'].includes(field))
                    fail('Uninterpreted preference role ' + field);
            if (wire.agent !== undefined && !['user', 'assistant'].includes(wire.agent))
                fail('Preference agent must be user or assistant');
            if (wire.modality !== undefined && wire.modality !== 'necessity')
                fail('Operational settings have exact requested values; use tool.penalty for a soft preference');
            let scope = '*';
            if (wire.topic !== undefined) {
                if (!spec.scoped && !spec.topicRequired)
                    fail('This preference cannot have a topic');
                scope = isRef(wire.topic) ? '@' + wire.topic.$ref : wire.topic;
                if (typeof scope !== 'string' || !scope.length)
                    fail('Preference topic must name a concept, query, or tool');
                if (isRef(wire.topic) && byId.get(wire.topic.$ref)?.type !== 'semantic-goal.query')
                    fail('A preference reference topic must name a query');
            }
            if (spec.topicRequired && scope === '*')
                fail('Tool preference requires topic="tool.name"');
            const mapKey = key + '|' + scope, value = valueOf(wire, byId, spec);
            if (local.has(mapKey) && stableKey(local.get(mapKey)) !== stableKey(value))
                fail('Conflicting preferences for ' + mapKey);
            local.set(mapKey, value);
            values.set(mapKey, value);
            origins.set(mapKey, { source, wire: wire.id.$ref });
        }
    }
    const get = (key, concept, query) => {
        const keys = [...(query ? [key + '|@' + query] : []), ...(concept ? [key + '|' + concept] : []), key + '|*'];
        for (const source of ['request', 'context'])
            for (const name of keys)
                if (origins.get(name)?.source === source)
                    return values.get(name);
        return definitions.get(key)?.default;
    };
    const rows = [], writer = createValueWriter('effective_value');
    let i = 0;
    for (const [key, storedValue] of values) {
        const at = key.lastIndexOf('|'), name = key.slice(0, at), scope = key.slice(at + 1), spec = definitions.get(name), query = scope.startsWith('@') ? scope.slice(1) : undefined, concept = query ? [...requestWires, ...contextWires].find(w => w.id.$ref === query)?.concept : scope === '*' ? undefined : scope, value = get(name, concept, query) ?? storedValue;
        rows.push({ id: { $ref: 'effective_preference_' + (++i) }, type: 'semantic-goal.preference', concept: spec.concept, property: spec.property, ...(typeof value === 'number' && Number.isSafeInteger(value) && spec.kind !== 'time' ? { quantity: value } : { theme: spec.kind === 'time' ? new Date(value).toISOString() : typeof value === 'number' ? writer.write(value) : String(value) }), ...(spec.kind === 'duration' ? { unit: 'millisecond' } : {}), ...(scope !== '*' ? { topic: scope } : {}) });
    }
    return { get, values, origins, text: emitSemantic([...rows, ...writer.wires]), requestWires, contextWires };
}
export function applyControlPolicies(catalog, controls) {
    const policies = { scopes: new Map(catalog.policies.scopes), forbids: [...catalog.policies.forbids], penalties: [...catalog.policies.penalties] };
    if (!controls.get('execution.allow-write'))
        for (const tool of catalog.tools)
            if (tool.kind === 'write')
                policies.forbids.push({ id: 'request_no_write_' + tool.id, tool: tool.id, purpose: 'any', condition: null });
    for (const tool of catalog.tools) {
        if (!controls.get('tool.enabled', tool.name))
            policies.forbids.push({ id: 'request_disable_' + tool.id, tool: tool.id, purpose: 'any', condition: null });
        const penalty = controls.get('tool.penalty', tool.name);
        if (penalty)
            policies.penalties.push({ id: 'request_penalty_' + tool.id, tool: tool.id, purpose: 'any', condition: null, amount: penalty });
        const caps = [controls.get('execution.max-retries'), controls.get('tool.max-retries', tool.name)].filter(v => v !== null);
        if (caps.length)
            tool.retries = Math.min(tool.retries, ...caps);
    }
    for (const key of controls.values.keys())
        if (key.startsWith('tool.') && !catalog.tools.some(t => key.endsWith('|' + t.name)))
            fail('Preference names an unknown tool: ' + key);
    catalog.policies = policies;
}
