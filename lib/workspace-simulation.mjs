/** Stateful API resource adapters, independent of the filesystem demonstration. */
import { parseSop, serializeCircuit, validateWires } from './sop.mjs';
import { makeObservation } from './observations.mjs';
import { stableKey } from './terms.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const workspaceFixtureSchemas = {
    'workspace.resource': shape({ name: 'string', status: 'string', version: 'number', owner: 'string' }),
    'workspace.account': shape({ name: 'string', plan: 'string', version: 'number' }),
    'workspace.incident': shape({ handler: 'string', occurrence: 'number', kind: 'string', resource: 'string?', owner: 'string?' }),
};
export const workspaceCaseSchemas = { 'workspace.case': shape({ title: 'string', folder: 'string', maxSteps: 'number', expected: 'string' }) };
const clone = value => structuredClone(value);
const freeze = value => { if (value && typeof value === 'object') {
    for (const item of Object.values(value))
        freeze(item);
    Object.freeze(value);
} return value; };
const fact = (concept, roles) => ({ concept, ...roles });
const problem = (theme, property) => fact('problem', { theme, property });
const positiveVersion = value => Number.isSafeInteger(value) && value > 0;
const name = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value);
export function workspaceWorldCircuit(snapshot) {
    return serializeCircuit([
        ...snapshot.resources.map((resource, index) => ({ id: { $ref: 'resource_' + index }, type: 'workspace.resource', ...resource })),
        ...snapshot.accounts.map((account, index) => ({ id: { $ref: 'account_' + index }, type: 'workspace.account', ...account })),
    ]);
}
export function createWorkspaceSimulation({ stateText, eventsText = '' }) {
    const initial = parseSop(stateText).wires, events = parseSop(eventsText).wires;
    const errors = [...validateWires(initial, workspaceFixtureSchemas), ...validateWires(events, workspaceFixtureSchemas)];
    if (errors.length)
        throw Error(errors.join('; '));
    if (initial.some(w => !['workspace.resource', 'workspace.account'].includes(w.type)) || events.some(w => w.type !== 'workspace.incident'))
        throw Error('Workspace state and incidents must be separate documents');
    const resources = new Map(), accounts = new Map(), ledger = new Map(), counts = new Map(), used = new Set(), calls = [], effects = [];
    for (const w of initial.filter(w => w.type === 'workspace.account')) {
        if (!name(w.name) || accounts.has(w.name) || !['basic', 'pro'].includes(w.plan) || !positiveVersion(w.version))
            throw Error('Invalid or duplicate account ' + w.name);
        accounts.set(w.name, { name: w.name, plan: w.plan, version: w.version });
    }
    for (const w of initial.filter(w => w.type === 'workspace.resource')) {
        if (!name(w.name) || resources.has(w.name) || !['draft', 'active'].includes(w.status) || !positiveVersion(w.version) || !accounts.has(w.owner))
            throw Error('Invalid workspace or unknown owner ' + w.name);
        resources.set(w.name, { name: w.name, status: w.status, version: w.version, owner: w.owner });
    }
    for (const e of events) {
        if (!Number.isSafeInteger(e.occurrence) || e.occurrence < 1 || !['change', 'uncertain', 'lost'].includes(e.kind))
            throw Error('Invalid workspace incident');
        if (e.kind === 'change' && (!resources.has(e.resource) || (e.owner !== undefined && !accounts.has(e.owner))))
            throw Error('A change incident needs an existing resource and owner');
    }
    const workspaceFact = resource => fact('workspace', { theme: resource.name, property: resource.status, quantity: resource.version, possessor: resource.owner });
    const subscriptionFact = account => fact('subscription', { theme: account.name, property: account.plan, quantity: account.version });
    function perform(handler, args) {
        if (handler === 'workspace.operation.status') {
            const record = ledger.get(args.operation);
            return record ? { outcome: 'ok', facts: [fact('operation', { theme: args.operation, property: 'confirmed' }), ...clone(record.facts)], applied: false } : { outcome: 'unknown', facts: [problem(args.operation, 'unknown')], applied: false };
        }
        if (handler === 'workspace.inspect') {
            const resource = resources.get(args.resource);
            return resource ? { outcome: 'ok', facts: [workspaceFact(resource)], applied: false } : { outcome: 'missing', facts: [problem(args.resource, 'missing')], applied: false };
        }
        if (handler === 'workspace.account.inspect') {
            const account = accounts.get(args.account);
            return account ? { outcome: 'ok', facts: [subscriptionFact(account)], applied: false } : { outcome: 'missing', facts: [problem(args.account, 'missing')], applied: false };
        }
        if (handler === 'workspace.activate') {
            const resource = resources.get(args.resource);
            if (!resource)
                return { outcome: 'missing', facts: [problem(args.resource, 'missing')], applied: false };
            if (!positiveVersion(args.version))
                throw Error('Activation needs a positive expected version');
            if (resource.version !== args.version)
                return { outcome: 'conflict', facts: [workspaceFact(resource), problem(resource.name, 'conflict')], applied: false };
            const account = accounts.get(resource.owner);
            if (account.plan !== 'pro')
                return { outcome: 'denied', facts: [subscriptionFact(account), problem(resource.name, 'subscription')], applied: false };
            if (resource.status === 'active')
                return { outcome: 'already', facts: [workspaceFact(resource)], applied: false };
            resource.status = 'active';
            resource.version++;
            return { outcome: 'ok', facts: [workspaceFact(resource)], applied: true };
        }
        throw Error('No registered workspace adapter ' + handler);
    }
    async function invoke({ tool, args, operation, argv = [] }) {
        if (!tool?.handler || !tool?.name || !name(operation))
            throw Error('Tool metadata and an operation identity are required');
        const fingerprint = stableKey([tool.handler, args]), record = ledger.get(operation);
        calls.push(clone({ tool: tool.name, handler: tool.handler, args, operation, argv }));
        if (record) {
            if (record.fingerprint !== fingerprint)
                throw Error('An operation identity cannot be reused with different arguments');
            return makeObservation({ operation, tool: tool.name, outcome: record.outcome, facts: record.facts });
        }
        const occurrence = (counts.get(tool.handler) ?? 0) + 1;
        counts.set(tool.handler, occurrence);
        const matching = events.filter(e => e.handler === tool.handler && e.occurrence === occurrence && !used.has(e.id.$ref));
        for (const e of matching) {
            used.add(e.id.$ref);
            if (e.kind === 'change') {
                const resource = resources.get(e.resource);
                resource.version++;
                if (e.owner !== undefined)
                    resource.owner = e.owner;
            }
        }
        let result = perform(tool.handler, args);
        if (result.applied) {
            ledger.set(operation, { fingerprint, outcome: result.outcome, facts: clone(result.facts) });
            effects.push(clone({ operation, handler: tool.handler, args, facts: result.facts }));
        }
        const uncertain = matching.find(e => e.kind === 'uncertain' || e.kind === 'lost');
        if (uncertain && result.applied) {
            if (uncertain.kind === 'lost')
                ledger.delete(operation);
            result = { outcome: 'uncertain', facts: [], applied: true };
        }
        return makeObservation({ operation, tool: tool.name, outcome: result.outcome, facts: result.facts });
    }
    const snapshot = () => freeze(clone({ resources: [...resources.values()].sort((a, b) => a.name.localeCompare(b.name)), accounts: [...accounts.values()].sort((a, b) => a.name.localeCompare(b.name)) }));
    return { invoke, snapshot, get calls() { return clone(calls); }, get effects() { return clone(effects); }, get ledgerSize() { return ledger.size; } };
}
