import {readFile, realpath} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {openWorldCatalog} from '../world-catalog/index.mjs';
import {groundRelationalProof} from './index.mjs';
import {proveRelation} from './prototype.mjs';
import {readRelationalTrace} from './trace.mjs';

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
const canonicalAnswer = value => String(value ?? '').trim().toLowerCase().replace(/[.!?]+$/u,'');
try {
    for (const row of [...inputs.rows, ...controls]) {
        const pipeline = createNodePipeline({resources,symbolicReference:!process.argv.includes('--cursor')});
        const text = row.question ?? row.text;
        let sop, reply, syntax, actual;
        try {
            await pipeline.handleTurn({id: 1, text, reader, spell: false}, event => {
                if (event.stage === 1) syntax = event.detail;
                if (event.stage === 2) sop = event.detail;
                if (event.stage === 3 && /^(Relational proof|Symbolic intent)/u.test(event.summary)) {
                    const trace = JSON.parse(event.detail);
                    if (readRelationalTrace(trace)) actual = trace;
                }
                if ('answer' in event) reply = event;
            });
        } finally { await pipeline.close(); }
        const plan = groundRelationalProof(sop, {text,syntax});
        const oracle = row.question && await proveRelation(row, {worldCatalog});
        const proof = plan.status === 'grounded' && await proveRelation(plan.input, {worldCatalog});
        const citations = row.question ? [row.intermediate.citation, row.terminal.citation] : [];
        const matchingProof = receipt => Boolean(receipt && receipt.status === 'ok' &&
            receipt.value.values.includes(row.terminal?.value) &&
            citations.every((citation, i) => receipt.value.steps[i].citations.some(row => row.url.endsWith(citation))));
        const executed = readRelationalTrace(actual);
        const answerContainsValue = Boolean(citations.length) &&
            (reply?.answer ?? '').toLowerCase().includes(String(row.terminal.value).toLowerCase());
        const answerMatchesExpected = Boolean(citations.length) &&
            canonicalAnswer(reply?.answer) === canonicalAnswer('The cited records give ' + row.terminal.value);
        const answerCited = Boolean(citations.length) &&
            citations.every(citation => (reply?.sources ?? []).some(row => row.url.endsWith(citation)));
        output.push({id: row.id, text, world: row.world, sop, syntax, grounded: plan.status === 'grounded',
            disposition: proof ? proof.value.reason ?? proof.status : 'unmatched',
            oracleCorrect: matchingProof(oracle), groundedCorrect: matchingProof(proof),
            proof: proof || undefined, oracle: oracle || undefined, actual,
            machineCalls: executed?.calls.length ?? 0, proofFormat: executed?.format,
            executedComplete: executed?.complete ?? false, answerContainsValue, answerCited, answerMatchesExpected, hostError: reply?.failed === true,
            ...(row.attempted !== undefined && {expectedCalls: row.attempted}),
            ...(row.catalogStatus && {expectedCatalogStatus: row.catalogStatus}),
            actualCorrect: Boolean(executed?.complete && executed.values?.includes(row.terminal?.value) &&
                citations.every((citation, i) => executed.steps[i]?.citations.some(row => row.url.endsWith(citation)))),
            baselineCorrect: answerContainsValue && answerCited,
            baselineAnswer: reply?.answer});
    }
} finally {
    await resources.factualStore?.close?.();
    for (const instance of resources.readers.values()) await instance.close?.();
}
const positives = output.filter(row => row.id);
console.log(JSON.stringify({reader, positives: positives.length, controls: controls.length,
    oracleCorrect: positives.filter(row => row.oracleCorrect).length,
    answerMatchesExpected: positives.filter(row => row.answerMatchesExpected).length,
    hostErrors: output.filter(row => row.hostError).length,
    answerContainsValue: positives.filter(row => row.answerContainsValue).length,
    bothSourcesVisible: positives.filter(row => row.answerCited).length,
    answerContainsAndBothCited: positives.filter(row => row.baselineCorrect).length,
    prototypeCompleteProofs: positives.filter(row => row.groundedCorrect).length,
    grounded: positives.filter(row => row.grounded).length,
    hostCompleteProofs: positives.filter(row => row.actualCorrect).length,
    hostControlProofs: output.filter(row => !row.id && row.executedComplete).length,
    controlProofs: output.filter(row => !row.id && row.proof?.status === 'ok').length, output}, null, 2));
