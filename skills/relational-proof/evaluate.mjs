import {readFile, realpath} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {openWorldCatalog} from '../world-catalog/index.mjs';
import {groundRelationalProof} from './index.mjs';
import {proveRelation} from './prototype.mjs';

const nluHost = await realpath(resolve(process.argv[2] ?? fileURLToPath(new URL('../../../nlu-demo/', import.meta.url))));
const {createNodePipeline} = await import(pathToFileURL(resolve(nluHost, 'scripts/node-pipeline.mjs')));
const reader = process.argv[3] ?? 'rvss';
const isFollowup = process.argv.includes('--followup');
const inputs = (await import(isFollowup ? './followup.mjs' : './frozen.mjs')).default;
const controls = isFollowup ? (await import('./ambiguity-controls.mjs')).default :
    [...(await import('./controls.mjs')).default, ...(await import('./hop-controls.mjs')).default];
const worldCatalog = await openWorldCatalog({loadShard: path =>
    readFile(new URL('../world-catalog/assets/' + path, import.meta.url))});
if (worldCatalog.summary.sourceRevision !== inputs.revision) throw Error('Panel source revision mismatch');

const resources = {readers: new Map()};
const output = [];
try {
    for (const row of [...inputs.rows, ...controls]) {
        const pipeline = createNodePipeline({resources});
        const text = row.question ?? row.text;
        let sop, reply, syntax, actual;
        try {
            await pipeline.handleTurn({id: 1, text, reader, spell: false}, event => {
                if (event.stage === 1) syntax = event.detail;
                if (event.stage === 2) sop = event.detail;
                if (event.stage === 3 && event.summary.startsWith('Relational proof')) actual = JSON.parse(event.detail);
                if ('answer' in event) reply = event;
            });
        } finally { await pipeline.close(); }
        const plan = groundRelationalProof(sop, {text});
        const oracle = row.question && await proveRelation(row, {worldCatalog});
        const proof = plan.status === 'grounded' && await proveRelation(plan.input, {worldCatalog});
        const citations = row.question ? [row.intermediate.citation, row.terminal.citation] : [];
        const matchingProof = receipt => Boolean(receipt && receipt.status === 'ok' &&
            receipt.value.values.includes(row.terminal?.value) &&
            citations.every((citation, i) => receipt.value.steps[i].citations.some(row => row.url.endsWith(citation))));
        output.push({id: row.id, text, world: row.world, sop, syntax, grounded: plan.status === 'grounded',
            disposition: proof ? proof.value.reason ?? proof.status : 'unmatched',
            oracleCorrect: matchingProof(oracle), groundedCorrect: matchingProof(proof),
            proof: proof || undefined, oracle: oracle || undefined, actual,
            machineCalls: actual?.steps.flatMap(step => step.calls).length ?? 0,
            ...(row.attempted !== undefined && {expectedCalls: row.attempted}),
            ...(row.catalogStatus && {expectedCatalogStatus: row.catalogStatus}),
            actualCorrect: actual?.status === 'proved' && actual.values.includes(row.terminal?.value) &&
                citations.every((citation, i) => actual.steps[i].citations.some(row => row.url.endsWith(citation))),
            baselineCorrect: Boolean(citations.length) &&
                citations.every(citation => (reply?.sources ?? []).some(row => row.url.endsWith(citation))) &&
                reply.answer.toLowerCase().includes(String(row.terminal.value).toLowerCase()),
            baselineAnswer: reply?.answer});
    }
} finally {
    await resources.factualStore?.close?.();
    for (const instance of resources.readers.values()) await instance.close?.();
}
const positives = output.filter(row => row.id);
console.log(JSON.stringify({reader, positives: positives.length, controls: controls.length,
    oracleCorrect: positives.filter(row => row.oracleCorrect).length,
    answerContainsAndBothCited: positives.filter(row => row.baselineCorrect).length,
    prototypeCompleteProofs: positives.filter(row => row.groundedCorrect).length,
    grounded: positives.filter(row => row.grounded).length,
    hostCompleteProofs: positives.filter(row => row.actualCorrect).length,
    hostControlProofs: output.filter(row => !row.id && row.actual?.status === 'proved').length,
    controlProofs: output.filter(row => !row.id && row.proof?.status === 'ok').length, output}, null, 2));
