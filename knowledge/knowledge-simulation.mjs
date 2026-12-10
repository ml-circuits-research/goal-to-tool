/** Paginated stateful source, with a stable logical snapshot and actual filtering. */
import { parseContext, makeObservation } from '../lib/observations.mjs';
import { parseSop, validateWires } from '../lib/sop.mjs';
export const knowledgeEventSchemas = { 'simulation.knowledge-event': { open: false, fields: { occurrence: { type: 'number', required: true }, kind: { type: 'string', required: true }, name: { type: 'string', required: false }, category: { type: 'string', required: false } } } };
export const knowledgeCaseSchemas = { 'knowledge.case': { open: false, fields: Object.fromEntries(Object.entries({ title: 'string', folder: 'string', request: 'string', events: 'string', maxSteps: 'number', expected: 'string' }).map(([name, type]) => [name, { type, required: true }])) } };
export const KNOWLEDGE_TIME = Date.parse('2026-12-09T06:00:00Z');
export function createKnowledgeSimulation({ stateText, eventsText = '', clock = () => KNOWLEDGE_TIME }) {
    const rows = new Map(parseContext(stateText).map(fact => [fact.theme, fact])), events = parseSop(eventsText).wires;
    const errors = validateWires(events, knowledgeEventSchemas);
    if (errors.length)
        throw Error(errors.join('; '));
    for (const event of events)
        if (!Number.isSafeInteger(event.occurrence) || event.occurrence < 1 || !['add', 'omit-coverage', 'repeat-cursor', 'wrong-source'].includes(event.kind))
            throw Error('Invalid knowledge incident');
    let generation = 1, observedAt = clock(), scans = 0;
    const calls = [];
    async function invoke({ tool, args, operation }) {
        calls.push({ tool: tool.name, args: structuredClone(args), operation });
        if (tool.handler === 'answer.render') {
            const values = Array.isArray(args.value) ? args.value : [args.value], text = values.length ? 'Found: ' + values.join(', ') + '.' : 'No matching item exists in the inspected source.';
            return makeObservation({ operation, tool: tool.name, outcome: 'ok', facts: [{ concept: 'answer', theme: args.value, property: text }] });
        }
        if (tool.handler !== 'inventory.scan')
            throw Error('Unknown knowledge adapter');
        scans++;
        const incidents = events.filter(event => event.occurrence === scans);
        for (const event of incidents)
            if (event.kind === 'add') {
                if (typeof event.name !== 'string' || typeof event.category !== 'string')
                    throw Error('An added item needs a name and category');
                rows.set(event.name, { concept: 'item', theme: event.name, property: event.category, polarity: 'positive' });
                generation++;
                observedAt = clock();
            }
        const ordered = [...rows.values()].filter(fact => fact.property === args.category).sort((a, b) => a.theme.localeCompare(b.theme));
        const offset = args.cursor === 'start' ? 0 : Number(args.cursor);
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(args.limit) || args.limit < 1)
            throw Error('Invalid pagination arguments');
        const facts = ordered.slice(offset, offset + args.limit), complete = offset + facts.length >= ordered.length;
        const coverage = { source: incidents.some(event => event.kind === 'wrong-source') ? 'unrelated' : 'inventory', scope: { concept: 'item', property: args.category }, snapshot: 'inventory-' + generation, cursor: args.cursor, nextCursor: complete ? null : String(offset + facts.length), complete, count: facts.length, observedAt };
        if (incidents.some(event => event.kind === 'repeat-cursor')) {
            coverage.complete = false;
            coverage.nextCursor = args.cursor;
        }
        return makeObservation({ operation, tool: tool.name, outcome: 'ok', facts, ...(!incidents.some(event => event.kind === 'omit-coverage') ? { coverage } : {}) });
    }
    return { invoke, calls, effects: [], snapshot: () => ({ generation, observedAt, scans, items: [...rows.values()] }) };
}
