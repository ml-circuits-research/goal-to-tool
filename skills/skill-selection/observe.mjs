import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseSop, serializeCircuit } from '../../lib/sop.mjs';

const demo = process.argv[2] ? new URL(process.argv[2], 'file://' + process.cwd() + '/') : new URL('../../../nlu-demo/', import.meta.url);
const { createNodePipeline } = await import(new URL('scripts/node-pipeline.mjs', demo));
const { createLanguage } = await import(new URL('docs/language.mjs', demo));
const resources = { readers: new Map() };
createNodePipeline({ resources });
const rows = parseSop(await readFile(new URL('utterances.sop', import.meta.url), 'utf8')).wires;
const corpus = [];
for (const row of rows) {
    const reader = await createLanguage('brainvss', resources);
    try {
        const result = await reader.read(row.text);
        corpus.push({ ...row, type: 'skill-selection.example',
            status: result.goals.length === 1 ? 'observed' : 'unavailable',
            sop: result.goals.length === 1 ? result.goals[0].sop : '' });
    } finally {
        await reader.close();
    }
}
const output = process.argv[3] ?? fileURLToPath(new URL('examples.sop', import.meta.url));
await writeFile(output, serializeCircuit(corpus));
console.log('Captured ' + corpus.length + ' brainVSS semantic readings');
