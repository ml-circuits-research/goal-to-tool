import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createPassageSearch} from '../passage-search/index.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Usage: node candidates.mjs <local examples.jsonl> <local output directory>');
const normal = text => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
const sourceUrl = new URL('../passage-search/assets/', import.meta.url);
const examples = (await readFile(input, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
const search = createPassageSearch({
    loadShard: name => readFile(new URL(name, sourceUrl)),
    cacheShards: 192
});
const candidateBudget = {limit: 4, maxShards: 48, maxPostings: 160_000, maxBytes: 8_000_000};

async function ranked(example) {
    return (await search.search(example.question, candidateBudget)).passages.slice(0, 3).map(
        ({id, text, title, url, source}) => ({id, text, title, url, source}));
}

const held = examples.filter(row => row.split !== 'train');
const protectedText = new Set(held.map(row => normal(row.text)));
const protectedTitles = new Set(held.map(row => normal(row.article)));
const results = {heldOut: 0, calibration: 0, gold: 0, annotatedNull: 0, retrievedNegative: 0,
    retrievedEvaluationOverlapSkipped: 0, missingDecoys: 0, skippedEvaluationAliases: 0};
const evaluation = createWriteStream(join(output, 'evaluation.jsonl'), {flags: 'wx'});
const fitting = createWriteStream(join(output, 'fitting.jsonl'), {flags: 'wx'});
async function write(stream, row) {
    if (!stream.write(JSON.stringify(row) + '\n')) await once(stream, 'drain');
}

for (const example of held) {
    const snippets = await ranked(example);
    const {id, question, text, answer, split, sourceUrl} = example;
    const annotated = {id: 'nq-train:' + id, text, url: sourceUrl, source: 'Natural Questions v1.0 TRAIN'};
    for (const passage of snippets) {
        protectedText.add(normal(passage.text));
        protectedTitles.add(normal(passage.title));
    }
    await write(evaluation, {id, split, question, answer, ranked: snippets, annotated});
    results[split === 'held-out' ? 'heldOut' : 'calibration']++;
}
const train = examples.filter(row => row.split === 'train');
for (const example of train) {
    const {id, question, text, answer, start, end} = example;
    if (protectedText.has(normal(text)) || protectedTitles.has(normal(example.article))) {
        results.retrievedEvaluationOverlapSkipped++;
        continue;
    }
    await write(fitting, {id, question, text, start, end, origin: answer ? 'gold' : 'annotated-null'});
    results[answer ? 'gold' : 'annotatedNull']++;
    const alias = answer && normal(answer);
    const snippets = await ranked(example);
    let selected = 0;
    for (const passage of snippets) {
        const value = normal(passage.text);
        if (protectedText.has(value) || protectedTitles.has(normal(passage.title)) || value === normal(text)) {
            results.retrievedEvaluationOverlapSkipped++;
            continue;
        }
        if (alias && (' ' + value + ' ').includes(' ' + alias + ' ')) {
            results.skippedEvaluationAliases++;
            continue;
        }
        await write(fitting, {id, question, text: passage.text, start: null, end: null,
            origin: 'retrieved-negative', passageId: passage.id, url: passage.url});
        results.retrievedNegative++;
        if (++selected === 2) break;
    }
    if (!selected) results.missingDecoys++;
}
await Promise.all([fitting, evaluation].map(stream => new Promise((resolve, reject) => {
    stream.once('error', reject);
    stream.end(resolve);
})));
const path = fileURLToPath(new URL('manifest.json.gz', sourceUrl));
console.log(JSON.stringify({...results, simpleWikiManifestSha256: createHash('sha256').update(await readFile(path)).digest('hex')}, null, 2));
