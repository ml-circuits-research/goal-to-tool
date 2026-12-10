import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createGeneralPolarReader, createReadingSource, openDeberta} from './index.mjs';

const [host, demo, dataset, archive, wasmPath, tokenizerPath, output, roundArgument = "3"] = process.argv.slice(2);
if (!output) throw Error('Usage: node coqa-shadow.mjs host demo dataset archive wasm tokenizer output [3|4]');
const release = '8d0ebc399101c1bd6ec0990da73ecd13c5905ef8';
const git = args => execFileSync('git', ['-C', host, ...args], {encoding: 'utf8'}).trim();
if (git(['rev-parse', 'HEAD']) !== release || git(['status', '--porcelain', '--', 'docs', 'scripts/node-pipeline.mjs'])) {
    throw Error('Expected clean round 3 host revision');
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const [data, assets, wasm, {Tokenizer}, rounds] = await Promise.all([
    readFile(dataset), readFile(archive), readFile(wasmPath),
    import(pathToFileURL(resolve(tokenizerPath))),
    readFile(resolve(demo, 'benchmarks/coqa/rounds.json'), 'utf8').then(JSON.parse)
]);
const datasetSha256 = 'dfa367a9733ce53222918d0231d9b3bedc2b8ee831a2845f62dfc70701f2540a';
const archiveSha256 = '1ca4ce6b8ad28cbecfc70daf494672866de71a3dce31fe54331e23368934a965';
if (sha(data) !== datasetSha256 || sha(assets) !== archiveSha256) throw Error('Unexpected input digest');
const round = Number(roundArgument);
const panels = {
    3: {stories: 16, turns: 265, digest: 'f4aade5fbb223603ee4d717ad8c72cd836d20bc7e8f4d90b2e6d1c713e0ad026'},
    4: {stories: 17, turns: 274, digest: '28e90cbad818e3898029802eb5892b9a99691b60d79f7c4422034fff7579a79d'}
};
if (!Object.hasOwn(panels, round)) throw Error('Expected preregistered round 3 or 4');
const expected = panels[round];
const {ids, turns, sampleSha256} = rounds.rounds.find(entry => entry.round === round);
const byId = new Map(JSON.parse(data).data.map(row => [row.id, row]));
const panel = ids.map(id => byId.get(id));
if (sampleSha256 !== expected.digest || sha(ids.join('\n')) !== sampleSha256 ||
    new Set(ids).size !== expected.stories || turns !== expected.turns ||
    panel.reduce((sum, row) => sum + row.questions.length, 0) !== turns) throw Error('Unexpected panel');
const {createNodePipeline} = await import(pathToFileURL(resolve(host, 'scripts/node-pipeline.mjs')));
const {equivalentTraceTool} = await import(pathToFileURL(resolve(demo, 'benchmarks/trace.mjs')));
const {score} = await import(pathToFileURL(resolve(demo, 'benchmarks/coqa/score.mjs')));

const startsPolar = /^(?:and\s+)?(?:am|is|are|was|were|has|have|had|does|do|did|can|could|will|would|shall|should|may|might|must)(?:n['’]t)?\s/iu;
const polarText = text => /^\s*(yes|no)\b/iu.exec(text)?.[1].toLowerCase() ?? null;
const model = await openDeberta({assets, wasm, Tokenizer});
const resources = {readers: new Map()};
const records = [];
const started = performance.now();
try {
    for (const [sample, row] of panel.entries()) {
        const session = createNodePipeline({resources, readingText: row.story});
        const readingSource = createReadingSource();
        const source = await readingSource.set(row.story);
        const reader = createGeneralPolarReader({readingSource, model, threshold: .60, mode: 'opposed'});
        try {
            for (const [index, input] of row.questions.entries()) {
                const turn = index + 1, text = input.input_text;
                if (input.turn_id !== turn) throw Error('Unexpected question order');
                let trace, event, syntax, unread;
                await session.handleTurn({id: turn, text, reader: 'brainvss', spell: true}, message => {
                    if (message.stage === 1 && /^brainvss · 1 syntax circuit\(s\)$/u.test(message.summary))
                        syntax = [message.detail];
                    if (message.stage === 2) unread = /Unread parts:/u.test(message.detail);
                    if (message.stage === 3) trace = JSON.parse(message.detail);
                    if (typeof message.answer === 'string') event = message;
                });
                const conclusion = Array.isArray(trace) ? trace.at(-1) : trace;
                const status = conclusion?.status ?? 'no-tool-trace';
                const observed = conclusion?.observation;
                const base = event?.answer ?? '';
                const citation = span => span?.id === source.id && span.sourceType === 'user' &&
                    span.text === row.story && Number.isInteger(span.start) && Number.isInteger(span.end) &&
                    span.start >= 0 && span.end > span.start && span.end <= row.story.length &&
                    row.story.slice(span.start, span.end) === base;
                const baseVerified = status === 'solved' && observed?.complete === true &&
                    observed.epistemic === 'observed' && observed.value?.answer === base &&
                    equivalentTraceTool(observed.tool, 'knowledge.verify-passage-answer') &&
                    conclusion.calls?.some(call => call.handler === observed.tool) &&
                    observed.value.citations?.some(citation) && event?.sources?.some(citation);
                const selectedPolar = startsPolar.test(text.trim()) && /\?$/u.test(text.trim());
                const admitted = Boolean(selectedPolar && !unread && !event?.failed && !baseVerified &&
                    !polarText(base) && ['needs_input', 'tool_stopped', 'no-tool-trace'].includes(status));
                const tracked = performance.now();
                const result = admitted ? await reader.answer({text, syntax, sourceId: source.id, turn}) : null;
                const ms = admitted ? performance.now() - tracked : 0;
                if (!admitted) reader.reset();
                const candidate = result?.answer === 'yes' || result?.answer === 'no';
                const evidence = candidate ? result.evidence[0] : null;
                const valid = Boolean(candidate && result.evidence.length === 1 && evidence?.sourceId === source.id &&
                    Number.isInteger(evidence.start) && Number.isInteger(evidence.end) && evidence.start >= 0 &&
                    evidence.end > evidence.start && evidence.end <= row.story.length &&
                    row.story.slice(evidence.start, evidence.end) === evidence.text);
                if (candidate && !valid) throw Error('Shadow emitted an invalid source receipt');
                const references = [row.answers, ...Object.values(row.additional_answers)].map(group => group[index]);
                if (references.some(ref => ref?.turn_id !== turn)) throw Error('Unexpected reference order');
                const gold = references.map(ref => ref.input_text);
                const polarity = ['yes','no'].find(answer => gold.filter(ref => polarText(ref) === answer).length > gold.length / 2) ?? null;
                const overlay = valid ? result.answer[0].toUpperCase() + result.answer.slice(1) + '.' : base;
                records.push({
                    sample, turn, selectedPolar, admitted, status, base, baseVerified: Boolean(baseVerified),
                    basePolarity: polarText(base), polarity, reason: result?.reason ?? null,
                    method: result?.method ?? null, valid, ms, overlay, baselineScore: score(base, gold),
                    shadowScore: score(overlay, gold), ...(valid ? {evidence, proposition: result.proposition} : {})
                });
            }
        } finally {
            await session.close();
        }
        console.log('Completed', sample + 1, 'conversations');
    }
} finally {
    await model.close();
    await resources.passageQA?.close();
    await resources.spellChecker?.close();
    await resources.factualStore?.close();
    for (const resource of resources.readers.values()) await resource.close?.();
}
await writeFile(output, JSON.stringify({
    release, round, sampleSha256, archiveSha256, datasetSha256, node: process.version,
    elapsed: (performance.now() - started) / 1000, records
}, null, 2));
