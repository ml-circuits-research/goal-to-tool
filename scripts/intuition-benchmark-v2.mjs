import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createThinkingSession } from '../lib/thinking-session.mjs';
import { cognitiveRequest } from '../tools/default/index.mjs';
import { datasetToSop, loadModel, solveCandidates } from '../lib/intuition/index.mjs';
import { rankBaseline } from '../lib/intuition/evaluation.mjs';
import { serializeCircuit } from '../lib/sop.mjs';
import { generateIntuitionCorpusV2, generateIntuitionCorpusV3 } from './intuition-corpus-v2.mjs';

const folder = new URL('../models/intuition-relevance/', import.meta.url);
const artifact = name => new URL(name, folder);
const ref = id => ({ $ref: id });
const sha = text => createHash('sha256').update(text).digest('hex');

export async function benchmarkIntuitionV2({ version = 'v2', destination = new URL(version + '/', folder) } = {}) {
    if (!['v2', 'v3'].includes(version)) throw new TypeError('Unknown intuition benchmark version');
    const episodes = version === 'v3' ? generateIntuitionCorpusV3() : generateIntuitionCorpusV2();
    const oldModel = loadModel(await readFile(artifact('intuition-relevance-v1.sop'), 'utf8'));
    const candidateModel = loadModel(await readFile(new URL('intuition-relevance-' + version + '.sop', destination), 'utf8'));
    const methods = [
        { name: 'symbolic-corridor' },
        { name: 'released-v1', model: oldModel },
        ...(version === 'v3' ? [
            { name: 'symbolic-weighted' },
            { name: 'archived-v2', model: loadModel(await readFile(artifact('v2/intuition-relevance-v2.sop'), 'utf8')) },
        ] : []),
        { name: 'candidate-' + version, model: candidateModel },
    ];
    const rows = [];
    for (const split of ['validation', 'test']) {
        const subset = episodes.filter(episode => episode.split === split);
        const families = ['all', ...new Set(subset.map(episode => episode.family))];
        for (const family of families) for (const { name, model } of methods) for (const limit of [12, 24, 36]) {
            const selectedEpisodes = family === 'all' ? subset : subset.filter(episode => episode.family === family);
            let recall = 0, solved = 0, negative = 0, falseAccepted = 0, operations = 0;
            for (const episode of selectedEpisodes) {
                const support = new Set(episode.oracle.support);
                const candidates = rankBaseline({ method: name, episode, model }).slice(0, limit).map(row => row.candidate);
                recall += candidates.filter(candidate => support.has(candidate.id)).length / support.size;
                const checked = solveCandidates(episode.goal, candidates);
                operations += checked.operations;
                if (checked.solved) {
                    if (episode.goal.concept !== 'prove') assert.equal(checked.value, episode.oracle.value);
                    solved++;
                }
                const required = episode.oracle.support[0];
                const remainder = { ...episode, candidates: episode.candidates.filter(candidate => candidate.id !== required) };
                if (solveCandidates(episode.goal, remainder.candidates).solved) continue;
                negative++;
                const ranked = rankBaseline({ method: name, episode: remainder, model }).slice(0, limit).map(row => row.candidate);
                if (solveCandidates(episode.goal, ranked).solved) falseAccepted++;
            }
            rows.push({ id: ref('metric_' + rows.length), type: 'intuition.comparison', split, family, method: name,
                limit, groups: selectedEpisodes.length, recall: recall / selectedEpisodes.length, solved,
                operations, negative, falseAccepted });
        }
    }

    const test = episodes.filter(episode => episode.split === 'test');
    const dialogue = [];
    for (const family of [...new Set(test.map(episode => episode.family))]) {
        const pool = test.filter(episode => episode.family === family);
        // The indices and budget are fixed independently of candidate results.
        for (const index of [0, 7, 14]) {
            const episode = pool[index];
            for (const { name, model } of methods.filter(method => method.model)) {
                for (const limit of version === 'v3' ? [12, 24] : [24]) {
                    const session = createThinkingSession({ sessionId: 'benchmark_' + dialogue.length, intuitionModel: model });
                    const requestText = cognitiveRequest('intuition-relevance', { goal: episode.goal, candidates: episode.candidates, limit });
                    const response = await session.submitText(requestText);
                    const ranked = response.observation?.value?.ranked;
                    assert.equal(response.status, 'solved', response.cnlText);
                    assert.equal(response.observation.epistemic, 'candidate');
                    assert.equal(ranked.length, limit);
                    assert.equal(response.observation.value.retrievalComplete, false);
                    const proof = solveCandidates(episode.goal, ranked.map(row => row.candidate));
                    dialogue.push({ id: ref('chat_' + dialogue.length), type: 'intuition.dialogue', group: episode.group,
                        family, method: name, limit, status: response.status, calls: session.registered.calls.length,
                        candidateOnly: true, verified: proof.solved });
                }
            }
        }
    }

    // Promotion is evaluated at the strict k=12 comparison budget. Recall gains alone
    // cannot substitute for a gain in solved problems on the same validation set.
    const chosen = method => rows.find(row => row.split === 'validation' && row.family === 'all' && row.limit === 12 && row.method === method);
    const candidateMethod = 'candidate-' + version;
    const old = chosen('released-v1'), candidate = chosen(candidateMethod);
    const familyRegressed = rows.filter(row => row.split === 'validation' && row.limit === 12 && row.method === candidateMethod)
        .some(row => row.solved < rows.find(other => other.split === row.split && other.family === row.family && other.limit === row.limit && other.method === 'released-v1').solved);
    const passesValidation = candidate.recall >= old.recall && candidate.solved > old.solved && !familyRegressed && candidate.falseAccepted === 0;
    const oldTest = rows.find(row => row.split === 'test' && row.family === 'all' && row.limit === 12 && row.method === 'released-v1');
    const candidateTest = rows.find(row => row.split === 'test' && row.family === 'all' && row.limit === 12 && row.method === candidateMethod);
    const fullCorpus = datasetToSop(episodes);
    const source = { id: ref('source'), type: 'intuition.source', name: 'weighted-proof-corridors', version,
        origin: 'local-generator', license: 'project-generated', artifact: 'generated-corpus-' + version + '.sop',
        checksum: sha(fullCorpus), transform: 'scripts/intuition-corpus-v2.mjs',
        verification: 'finite-positive-horn-v1; nonnegative-path-v1', status: 'generated-and-used' };
    const decision = { id: ref('decision'), type: 'intuition.release-review', incumbent: oldModel.id, candidate: candidateModel.id,
        validationPassed: passesValidation, releaseChanged: false, heldOutGain: candidateTest.solved - oldTest.solved,
        reason: !passesValidation ? 'Candidate did not pass the verified-solve validation gate.'
            : candidateTest.solved <= oldTest.solved ? 'Candidate remains experimental without a held-out verified-solve gain at k=12.'
                : 'Measured solve gains apply to the frozen synthetic proof domains. The host must explicitly select the model.',
        testDigest: sha(datasetToSop(test)) };
    await mkdir(destination, { recursive: true });
    await writeFile(new URL('comparison.sop', destination), serializeCircuit([source, ...rows, ...dialogue, decision]));
    console.log(serializeCircuit([...rows.filter(row => row.family === 'all'), decision]));
    for (const limit of [...new Set(dialogue.map(row => row.limit))]) {
        console.log('Dialogue proof completions at k=' + limit, Object.fromEntries(methods.filter(method => method.model).map(method =>
            [method.name, dialogue.filter(row => row.method === method.name && row.limit === limit && row.verified).length + '/9'])));
    }
    return { rows, dialogue, decision };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
    await benchmarkIntuitionV2({ version: process.argv[3] ?? 'v2', destination: process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : undefined });
