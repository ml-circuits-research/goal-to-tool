/** Stateful virtual filesystem and command adapters. No scenario-specific execution paths. */
import { parseSop, validateWires } from './sop.mjs';
import { makeObservation } from './observations.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const fixtureSchemas = {
    'simulation.directory': shape({ path: 'string' }),
    'simulation.file': shape({ path: 'string', text: 'string', version: 'number' }),
    'simulation.event': shape({ handler: 'string', occurrence: 'number', kind: 'string', path: 'string?', text: 'string?', outcome: 'string?' }),
};
export const caseSchemas = { 'simulation.case': shape({ title: 'string', folder: 'string', maxSteps: 'number', expected: 'string' }) };
const copy = value => structuredClone(value);
const freeze = value => { if (value && typeof value === 'object') {
    for (const item of Object.values(value))
        freeze(item);
    Object.freeze(value);
} return value; };
const frozen = value => freeze(copy(value));
const fact = (concept, values = {}) => ({ concept, ...values, polarity: values.polarity ?? 'positive' });
const problem = (path, code) => fact('problem', { theme: String(path ?? 'operation'), property: code });
function pathname(value) {
    if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\0'))
        throw Error('A virtual absolute path is required');
    const parts = [];
    for (const part of value.split('/')) {
        if (!part || part === '.')
            continue;
        if (part === '..') {
            if (!parts.length)
                throw Error('Path escapes virtual root');
            parts.pop();
        }
        else
            parts.push(part);
    }
    return '/' + parts.join('/');
}
const parent = path => path === '/' ? '/' : path.slice(0, path.lastIndexOf('/')) || '/';
const basename = path => path.split('/').at(-1);
const nameKey = path => /\s/u.test(basename(path)) ? encodeURIComponent(basename(path)) : basename(path);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function csvRows(text) {
    const rows = [], row = [];
    let cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') {
                cell += '"';
                i++;
            }
            else if (c === '"')
                quoted = false;
            else
                cell += c;
        }
        else if (c === '"') {
            if (cell.length)
                throw Error('Quote inside unquoted CSV field');
            quoted = true;
        }
        else if (c === ',') {
            row.push(cell);
            cell = '';
        }
        else if (c === '\n') {
            row.push(cell.endsWith('\r') ? cell.slice(0, -1) : cell);
            rows.push([...row]);
            row.length = 0;
            cell = '';
        }
        else
            cell += c;
    }
    if (quoted)
        throw Error('Unterminated CSV quote');
    if (cell.length || row.length) {
        row.push(cell.endsWith('\r') ? cell.slice(0, -1) : cell);
        rows.push([...row]);
    }
    return rows;
}
export function createSimulation({ stateText, eventsText = '' }) {
    const state = parseSop(stateText).wires, events = parseSop(eventsText).wires;
    const errors = [...validateWires(state, fixtureSchemas), ...validateWires(events, fixtureSchemas)];
    if (errors.length)
        throw Error(errors.join('; '));
    if (state.some(w => !['simulation.directory', 'simulation.file'].includes(w.type)) || events.some(w => w.type !== 'simulation.event'))
        throw Error('Separate state and event fixtures required');
    const directories = new Set(['/']), files = new Map(), ledger = new Map(), counts = new Map(), calls = [], effects = [], usedEvents = new Set();
    for (const w of state.filter(w => w.type === 'simulation.directory'))
        directories.add(pathname(w.path));
    for (const w of state.filter(w => w.type === 'simulation.file')) {
        const path = pathname(w.path);
        if (files.has(path) || directories.has(path) || !Number.isSafeInteger(w.version) || w.version < 1 || !directories.has(parent(path)))
            throw Error('Invalid file or missing parent at ' + path);
        files.set(path, { text: w.text, version: w.version });
    }
    for (const e of events) {
        if (!Number.isSafeInteger(e.occurrence) || e.occurrence < 1 || !['fail', 'change', 'uncertain', 'lost', 'invalid'].includes(e.kind))
            throw Error('Invalid simulation event');
        if (e.kind === 'change' && (typeof e.path !== 'string' || typeof e.text !== 'string'))
            throw Error('A change event needs path and text');
    }
    const content = path => { const f = files.get(path); return fact('content', { theme: path, property: f.text, quantity: f.version }); };
    const fileFact = path => fact('file', { name: nameKey(path), location: path });
    const absent = path => fact('exists', { theme: path, polarity: 'negative' });
    const failure = (outcome, path, extra = []) => ({ outcome, facts: [...extra, problem(path, outcome)], applied: false });
    function write(path, text) { if (!directories.has(parent(path)))
        return false; const prior = files.get(path); files.set(path, { text, version: (prior?.version ?? 0) + 1 }); return true; }
    function source(args) {
        const path = pathname(args.path ?? args.source);
        if (!files.has(path))
            return { path, error: failure('missing', path, [absent(path)]) };
        if (args.version !== undefined && files.get(path).version !== args.version)
            return { path, error: failure('conflict', path, [content(path)]) };
        return { path, file: files.get(path) };
    }
    async function perform(handler, args) {
        if (handler === 'operation.status') {
            const record = ledger.get(args.operation);
            return record ? { outcome: 'ok', facts: [fact('operation', { theme: args.operation, property: 'confirmed' }), ...copy(record.facts)], applied: false } : { outcome: 'unknown', facts: [problem(args.operation, 'unknown')], applied: false };
        }
        if (handler === 'path.parent') {
            const path = pathname(args.path);
            return { outcome: 'ok', facts: [fact('parent', { theme: path, location: parent(path) })], applied: false };
        }
        if (handler === 'text.upper')
            return { outcome: 'ok', facts: [fact('upper', { theme: args.text, property: args.text.toUpperCase() })], applied: false };
        if (handler === 'text.number') {
            if (!Number.isSafeInteger(args.number))
                return failure('bad_data', 'number');
            return { outcome: 'ok', facts: [fact('formatted', { theme: args.number, property: String(args.number) })], applied: false };
        }
        if (handler === 'fs.find') {
            const found = [...files.keys()].filter(path => nameKey(path) === args.name).sort(compare);
            return found.length ? { outcome: 'ok', facts: found.map(fileFact), applied: false } : failure('missing', args.name);
        }
        if (handler === 'fs.stat') {
            const path = pathname(args.path);
            if (files.has(path))
                return { outcome: 'ok', facts: [fact('exists', { theme: path }), fileFact(path)], applied: false };
            if (directories.has(path))
                return { outcome: 'ok', facts: [fact('exists', { theme: path }), fact('directory', { location: path })], applied: false };
            return failure('missing', path, [absent(path)]);
        }
        if (handler === 'fs.mkdir') {
            const path = pathname(args.path);
            if (files.has(path))
                return failure('denied', path);
            let current = '';
            for (const part of path.split('/').filter(Boolean)) {
                current += '/' + part;
                if (files.has(current))
                    return failure('denied', current);
                directories.add(current);
            }
            return { outcome: 'ok', facts: [fact('directory', { location: path }), fact('exists', { theme: path })], applied: true };
        }
        if (handler === 'fs.write') {
            const path = pathname(args.path);
            if (typeof args.text !== 'string' || directories.has(path))
                return failure('denied', path);
            if (!write(path, args.text))
                return failure('denied', path);
            return { outcome: 'ok', facts: [content(path), fact('exists', { theme: path }), fileFact(path)], applied: true };
        }
        if (handler === 'fs.delete') {
            const path = pathname(args.path);
            if (directories.has(path))
                return failure('denied', path);
            if (files.has(path) && args.version !== undefined && files.get(path).version !== args.version)
                return failure('conflict', path, [content(path)]);
            files.delete(path);
            return { outcome: 'ok', facts: [absent(path)], applied: true };
        }
        if (handler === 'fs.copy') {
            const input = source(args);
            if (input.error)
                return input.error;
            const destination = pathname(args.destination);
            if (directories.has(destination) || !write(destination, input.file.text))
                return failure('denied', destination);
            return { outcome: 'ok', facts: [fact('copied', { theme: input.path, destination, quantity: input.file.version }), content(destination), fact('exists', { theme: destination }), fileFact(destination)], applied: true };
        }
        if (['fs.read', 'cmd.sort', 'cmd.count', 'cmd.hash.local', 'cmd.hash.remote', 'cmd.sum'].includes(handler)) {
            const input = source(args);
            if (input.error)
                return input.error;
            const { path, file } = input;
            if (handler === 'fs.read')
                return { outcome: 'ok', facts: [content(path)], applied: false };
            if (handler === 'cmd.sort') {
                const terminal = file.text.endsWith('\n'), lines = file.text.split('\n');
                if (terminal)
                    lines.pop();
                lines.sort(compare);
                return { outcome: 'ok', facts: [fact('sorted', { theme: path, property: lines.join('\n') + (terminal ? '\n' : '') })], applied: false };
            }
            if (handler === 'cmd.count')
                return { outcome: 'ok', facts: [fact('linecount', { theme: path, quantity: (file.text.match(/\n/g) ?? []).length })], applied: false };
            if (handler.startsWith('cmd.hash.')) {
                const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(file.text));
                return { outcome: 'ok', facts: [fact('digest', { theme: path, property: [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('') })], applied: false };
            }
            try {
                const rows = csvRows(file.text), header = rows.shift();
                if (!header)
                    throw Error('Empty CSV');
                const column = header.indexOf(args.column);
                if (column < 0 || header.indexOf(args.column, column + 1) !== -1)
                    throw Error('Missing or duplicate column');
                let total = 0;
                for (const row of rows) {
                    if (row.length !== header.length || !/^[-+]?\d+$/.test(row[column].trim()))
                        throw Error('Integer column required');
                    const value = Number(row[column]);
                    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(total + value))
                        throw Error('Integer overflow');
                    total += value;
                }
                return { outcome: 'ok', facts: [fact('total', { theme: path, topic: args.column, quantity: total })], applied: false };
            }
            catch {
                return failure('bad_data', path);
            }
        }
        throw Error('No registered simulation handler ' + handler);
    }
    async function invoke({ tool, args, operation, argv = [] }) {
        if (!tool?.handler || typeof operation !== 'string' || !operation.length)
            throw Error('A described tool and operation identity are required');
        const fingerprint = JSON.stringify({ handler: tool.handler, args }), old = ledger.get(operation);
        calls.push(frozen({ tool: tool.name, handler: tool.handler, args, operation, argv }));
        if (old) {
            if (old.fingerprint !== fingerprint)
                throw Error('Operation identity reused with different arguments');
            return makeObservation({ operation, tool: tool.name, outcome: 'ok', facts: old.facts });
        }
        const occurrence = (counts.get(tool.handler) ?? 0) + 1;
        counts.set(tool.handler, occurrence);
        const matching = events.filter(e => e.handler === tool.handler && e.occurrence === occurrence && !usedEvents.has(e.id.$ref));
        for (const e of matching) {
            usedEvents.add(e.id.$ref);
            if (e.kind === 'change') {
                const path = pathname(e.path);
                if (!write(path, e.text))
                    throw Error('External event has no parent directory');
            }
        }
        const invalid = matching.find(e => e.kind === 'invalid');
        if (invalid)
            return '@observation semantic-goal.task concept="delete" agent=assistant theme="/"\n';
        const failed = matching.find(e => e.kind === 'fail');
        let result = failed ? failure(failed.outcome ?? 'busy', failed.path ?? args.path ?? args.source ?? args.name) : await perform(tool.handler, args);
        if (result.applied) {
            ledger.set(operation, { fingerprint, facts: copy(result.facts) });
            effects.push(frozen({ operation, handler: tool.handler, args, facts: result.facts }));
        }
        const uncertain = matching.find(e => e.kind === 'uncertain' || e.kind === 'lost');
        if (uncertain && result.applied) {
            if (uncertain.kind === 'lost')
                ledger.delete(operation);
            result = { outcome: 'uncertain', facts: [] };
        }
        return makeObservation({ operation, tool: tool.name, outcome: result.outcome, facts: result.facts });
    }
    return { invoke, snapshot: () => frozen({ directories: [...directories].sort(compare), files: [...files].sort(([a], [b]) => compare(a, b)).map(([path, value]) => ({ path, ...value })) }), get calls() { return copy(calls); }, get effects() { return copy(effects); }, get ledgerSize() { return ledger.size; } };
}
