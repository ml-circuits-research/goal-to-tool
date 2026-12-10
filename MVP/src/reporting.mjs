/** Public SOP records used only for demonstration reports. */
import { serializeCircuit } from './sop.mjs';
export const runSchemas = {
    'simulation.result': { open: false, fields: {
            folder: { type: 'string', required: true }, title: { type: 'string', required: true },
            expected: { type: 'string', required: true }, status: { type: 'string', required: true },
            statusMatches: { type: 'boolean', required: true }, calls: { type: 'number', required: true },
            plans: { type: 'number', required: true }, observations: { type: 'number', required: true },
            mutations: { type: 'number', required: true }, milliseconds: { type: 'number', required: true },
        } },
};
export function worldCircuit(snapshot) {
    return serializeCircuit([
        ...snapshot.directories.map((path, i) => ({ id: { $ref: 'directory_' + i }, type: 'simulation.directory', path })),
        ...snapshot.files.map((file, i) => ({ id: { $ref: 'file_' + i }, type: 'simulation.file', ...file })),
    ]);
}
