import {readFile} from 'node:fs/promises';
import {parseSop} from '../../lib/sop.mjs';
import {answerWorldFact, groundWorldFact, loadWorldFactsZip} from './index.mjs';

const here = new URL('.', import.meta.url);
const demo = new URL('../../../nlu-demo/', here);
const {createNodePipeline} = await import(new URL('scripts/node-pipeline.mjs', demo));
const {createLanguage} = await import(new URL('docs/language.mjs', demo));
const resources = {readers: new Map()};
createNodePipeline({resources});
const cases = parseSop(await readFile(new URL('HELDOUT.sop', here), 'utf8')).wires;
const store = await loadWorldFactsZip(await readFile(new URL('assets/world-facts.zip', here)));
const readerName = process.argv[2] ?? 'brainvss';
try {
    const rows = [];
    for (const row of cases) {
        const reader = await createLanguage(readerName, resources);
        try {
            const reading = await reader.read(row.text);
            const sop = !reading.error && reading.goals.length === 1 ? reading.goals[0].sop : '';
            const grounded = groundWorldFact(sop, {store});
            const groundedStatus = grounded.status;
            const answer = groundedStatus === 'grounded' ? answerWorldFact(sop, {store}) : null;
            const actual = answer?.status ?? groundedStatus;
            const values = answer?.value.values?.map(row => row.value) ?? [];
            const passed = row.status === 'ok' ? actual === 'ok' && values.includes(row.value) :
                row.status === 'unknown' ? ['unmatched', 'not-found'].includes(actual) : groundedStatus === 'unmatched';
            rows.push({id: row.id.$ref, text: row.text, expected: row.status, value: row.value,
                actual, values, passed, sop, ...(grounded.evidence && {projection: grounded.evidence})});
        } finally {
            await reader.close();
        }
    }
    console.log(JSON.stringify({reader: readerName, counts: store.counts, passed: rows.filter(row => row.passed).length,
        total: rows.length, rows}, null, 2));
} finally {
    for (const cached of resources.readers.values()) await cached.close?.();
}
