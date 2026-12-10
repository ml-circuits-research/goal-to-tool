import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createPassageSearch} from '../passage-search/index.mjs';
import {openPassageQA} from '../passage-qa/dist/passage-qa.mjs';
import {createEnglishPassageSearch} from './index.mjs';

const args = process.argv.slice(2);
const seenPanel = args.includes('--seen');
const [pack, holdout, archive = new URL('../passage-qa/dist/passage-qa-assets.zip', import.meta.url)] = args.filter(arg => arg !== '--seen');
if (!pack || !holdout) throw Error('Usage: node evaluate.mjs <English passage directory> <local holdout gzip> [QA assets ZIP] [--seen]');
const casesBytes = await readFile(holdout);
const cases = JSON.parse(gunzipSync(casesBytes));
if (!Array.isArray(cases) || (seenPanel ? cases.length < 1 || cases.length > 48 : cases.length !== 96)) {
    throw Error('Unexpected number of preregistered held-out training cases');
}
const englishPath = resolve(pack);
const simplePath = new URL('../passage-search/assets/', import.meta.url).pathname;
const makeLoader = path => name => readFile(resolve(path, name));
const searched = [
    ['simpleEnglish', createPassageSearch({loadShard: makeLoader(simplePath), cacheShards: 96}), simplePath],
    ['english', createEnglishPassageSearch({loadShard: makeLoader(englishPath), cacheShards: 96}), englishPath]
];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const normalize = text => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
const reports = {};
const reader = await openPassageQA({assets: await readFile(archive)});
const retrieval = {limit: 4, maxShards: 48, maxBytes: 8_000_000, maxPostings: 160_000};
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

try {
    for (const [name, search, folder] of searched) {
        const manifestBytes = await readFile(resolve(folder, 'manifest.json.gz'));
        const manifest = JSON.parse(gunzipSync(manifestBytes));
        const report = {count: cases.length, lexicalAt1: 0, lexicalAt4: 0, exact: 0, wrong: 0, abstained: 0,
            complete: 0, meanRetrievalBytes: 0, packBytes: manifest.compressedBytes, packPassages: manifest.articles,
            manifestSha256: digest(manifestBytes)};
        const searchMs = [], extractMs = [];
        for (const item of cases) {
            const at = performance.now();
            const got = await search.search(item.question, retrieval);
            searchMs.push(performance.now() - at);
            report.complete += Number(got.complete);
            report.meanRetrievalBytes += got.bytes;
            const gold = normalize(item.answer);
            const contains = passage => (' ' + normalize(passage.text) + ' ').includes(' ' + gold + ' ');
            report.lexicalAt1 += Number(got.passages.slice(0, 1).some(contains));
            report.lexicalAt4 += Number(got.passages.some(contains));
            if (!got.passages.length) {
                report.abstained++;
                continue;
            }
            if (name === 'english') {
                for (const passage of got.passages) {
                    if (!seenPanel && new URL(passage.url).searchParams.get('title') === new URL(item.sourceUrl).searchParams.get('title')) {
                        throw Error('Held-out article unexpectedly retrieved');
                    }
                    if (digest(passage.text) !== passage.digest) throw Error('Passage text digest mismatch');
                }
            }
            const began = performance.now();
            const answer = await reader.answer({question: item.question, passages: got.passages});
            extractMs.push(performance.now() - began);
            if (answer.status !== 'answered') report.abstained++;
            else if (normalize(answer.answer) === gold) report.exact++;
            else report.wrong++;
        }
        report.meanRetrievalBytes = Math.round(report.meanRetrievalBytes / report.count);
        report.medianRetrievalMs = Math.round(median(searchMs));
        report.medianExtractionMs = Math.round(median(extractMs));
        reports[name] = report;
        console.error('Finished ' + name);
    }
} finally {
    await reader.close();
}
console.log(JSON.stringify({panel: seenPanel ? 'same-revision' : 'disjoint-article', holdoutSha256: digest(casesBytes), reports}, null, 2));
