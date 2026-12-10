/** Finite stateful deployment adapter shared by Node and browser demonstrations. */
import { makeObservation } from './observations.mjs';
import { stableKey } from './terms.mjs';
import { parseSop, serializeCircuit, validateWires } from './sop.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type, required: true }])) });
export const deploymentFixtureSchemas = {
    'deployment.service': shape({ name: 'string', status: 'string' }),
    'deployment.database': shape({ name: 'string', status: 'string' }),
    'deployment.event': shape({ kind: 'string' }),
};
export const deploymentCaseSchemas = { 'deployment.case': shape({ title: 'string', folder: 'string', request: 'string', events: 'string', maxSteps: 'number', expected: 'string' }) };
const DEFAULT_STATE = '@api deployment.service name="api" status="stopped"\n@db deployment.database name="db" status="pending"\n';
export function createDeploymentSimulation({ stateText = DEFAULT_STATE, eventsText = '', conflictOnce = false } = {}) {
    const services = new Map(), databases = new Map(), effects = [], ledger = new Map();
    let conflicted = false;
    const initial = parseSop(stateText).wires, events = parseSop(eventsText).wires, errors = validateWires([...initial, ...events], deploymentFixtureSchemas);
    if (errors.length)
        throw Error(errors.join('; '));
    for (const wire of initial) {
        const target = wire.type === 'deployment.service' ? services : wire.type === 'deployment.database' ? databases : null;
        if (!target || target.has(wire.name) || !wire.name.trim())
            throw Error('Invalid or duplicate deployment state');
        if (wire.type === 'deployment.service' && !['stopped', 'running'].includes(wire.status) || wire.type === 'deployment.database' && !['pending', 'migrated'].includes(wire.status))
            throw Error('Unknown deployment status');
        target.set(wire.name, wire.status);
    }
    if (events.some(wire => wire.type !== 'deployment.event' || wire.kind !== 'conflict-once') || events.length > 1)
        throw Error('Unsupported deployment incident');
    conflictOnce ||= events.length === 1;
    return { effects, snapshot: () => ({ services: [...services], databases: [...databases], effects: [...effects] }), invoke: async ({ tool, args, operation }) => {
            const signature = stableKey([tool.id, args]);
            if (ledger.has(operation)) {
                const previous = ledger.get(operation);
                if (previous.signature !== signature)
                    throw Error('Operation identity reused with different arguments');
                return previous.result;
            }
            let fact;
            if (tool.handler === 'deployment.start') {
                if (services.get(args.service) !== 'stopped')
                    throw Error('Starting requires a stopped service');
                services.set(args.service, 'running');
                fact = { concept: 'service', theme: args.service, property: 'running' };
            }
            else if (tool.handler === 'deployment.stop') {
                if (services.get(args.service) !== 'running')
                    throw Error('Stopping requires a running service');
                services.set(args.service, 'stopped');
                fact = { concept: 'service', theme: args.service, property: 'stopped' };
            }
            else if (tool.handler === 'deployment.migrate') {
                if (conflictOnce && !conflicted) {
                    conflicted = true;
                    services.set(args.service, 'running');
                    const result = makeObservation({ operation, tool: tool.name, outcome: 'conflict', facts: [{ concept: 'service', theme: args.service, property: 'running' }, { concept: 'database', theme: args.database, property: 'pending' }] });
                    ledger.set(operation, { signature, result });
                    return result;
                }
                if (services.get(args.service) !== 'stopped' || databases.get(args.database) !== 'pending')
                    throw Error('Migration requires stopped service and pending database');
                databases.set(args.database, 'migrated');
                fact = { concept: 'database', theme: args.database, property: 'migrated' };
            }
            else
                throw Error('Unknown deployment handler');
            effects.push({ operation, tool: tool.name, fact });
            const result = makeObservation({ operation, tool: tool.name, outcome: 'ok', facts: [fact] });
            ledger.set(operation, { signature, result });
            return result;
        } };
}
export function deploymentWorldCircuit(snapshot) {
    return serializeCircuit([...snapshot.services.map(([name, status], index) => ({ id: { $ref: 'service_' + index }, type: 'deployment.service', name, status })), ...snapshot.databases.map(([name, status], index) => ({ id: { $ref: 'database_' + index }, type: 'deployment.database', name, status }))]);
}
