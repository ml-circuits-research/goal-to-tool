import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createPassageSearch} from '../passage-search/index.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Usage: node matched-candidates.mjs <fresh examples.jsonl> <local output directory>');
const examples = (await readFile(input, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
const assets = new URL('../passage-search/assets/', import.meta.url);
const search = createPassageSearch({loadShard: name => readFile(new URL(name, assets)), cacheShards: 192});
const retrieval = {limit: 4, maxShards: 48, maxPostings: 160_000, maxBytes: 8_000_000};
const words = text => [...text.matchAll(/[\p{L}\p{N}]+/gu)];
const normal = text => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
const stops = new Set('a about an are did do does for from had has have how into is of on that the this to was were what when where which who why will with would'.split(' '));
const stem = word => word.replace(/(?:ing|ed|es|s)$/u, '');
const seenTitles = new Set(), seenPassages = new Set(), seenQuestions = new Set();
const minimum = 24;

async function ranked(example) {
    const {passages} = await search.search(example.question, retrieval);
    return passages.map(({id, text, title, url, source}) => ({id, text, title, url, source}));
}

function aliasSpans(text, alias) {
    const expected = normal(alias).split(' '), tokens = words(text);
    const values = tokens.map(token => normal(token[0]));
    const hits = [];
    for (let i = 0; i <= values.length - expected.length; i++) {
        if (expected.every((token, j) => values[i + j] === token)) {
            const last = tokens[i + expected.length - 1];
            hits.push([tokens[i].index, last.index + last[0].length]);
        }
    }
    return hits;
}

function verifiedSpan(example, passage) {
    if (!example.answer || normal(example.answer).length < 3 || normal(example.article) !== normal(passage.title)) return null;
    const hits = aliasSpans(passage.text, example.answer);
    if (hits.length !== 1) return null;
    const [[left, right]] = hits;
    const sentenceStart = [...passage.text.slice(0, left).matchAll(/[.!?]\s+/gu)].at(-1);
    const sentenceEnd = /[.!?](?:\s|$)/u.exec(passage.text.slice(right));
    const sentence = passage.text.slice(sentenceStart ? sentenceStart.index + sentenceStart[0].length : 0,
        sentenceEnd ? right + sentenceEnd.index + 1 : undefined);
    const title = new Set(normal(example.article).split(' ').map(stem));
    const anchors = normal(example.question).split(' ').filter(word => word.length >= 4 && !stops.has(word) && !title.has(stem(word)));
    const inSentence = new Set(normal(sentence).split(' ').map(stem));
    if (!anchors.some(anchor => inSentence.has(stem(anchor)))) return null;
    return {start: [...passage.text.slice(0, left)].length, end: [...passage.text.slice(0, right)].length};
}

const applicable = passage => !seenTitles.has(normal(passage.title)) && !seenPassages.has(normal(passage.text));
const reservedRows = [];
const reports = {};
for (const split of ['held-out', 'calibration']) {
    const panel = {supported: [], unsupported: [], null: []};
    // The seen sets contain only earlier panels until this panel is frozen.
    for (const example of examples.filter(row => row.split === split)) {
        if (seenTitles.has(normal(example.article)) || seenQuestions.has(normal(example.question))) continue;
        const passages = (await ranked(example)).filter(applicable);
        if (!passages.length) continue;
        const kind = example.answer === null ? 'null' :
            passages.some(passage => verifiedSpan(example, passage)) ? 'supported' :
                passages.every(passage => !aliasSpans(passage.text, example.answer).length) ? 'unsupported' : null;
        if (!kind || panel[kind].length >= minimum) continue;
        panel[kind].push({example, passages});
        if (Object.values(panel).every(rows => rows.length === minimum)) break;
    }
    reports[split] = Object.fromEntries(Object.entries(panel).map(([kind, values]) => [kind, values.length]));
    if (Object.values(panel).some(rows => rows.length < minimum)) {
        console.log(JSON.stringify(reports, null, 2));
        throw Error('Insufficient verified same-source examples for the fresh panel');
    }
    for (const {example, passages} of Object.values(panel).flat()) {
        seenQuestions.add(normal(example.question));
        seenTitles.add(normal(example.article));
        for (const passage of passages) {
            seenTitles.add(normal(passage.title));
            seenPassages.add(normal(passage.text));
        }
        reservedRows.push({id: example.id, split, question: example.question, answer: example.answer, ranked: passages,
            annotated: {id: 'nq-train:' + example.id, text: example.text, url: example.sourceUrl, source: 'Natural Questions v1.0 TRAIN'}});
    }
}
const jsonl = values => values.map(value => JSON.stringify(value)).join('\n') + '\n';
await writeFile(join(output, 'evaluation.jsonl'), jsonl(reservedRows), {flag: 'wx'});
console.log(JSON.stringify(reports, null, 2));

const fitting = [];
const exposureTitles = new Set();
let credible = 0, seen = 0;
for (const example of examples.filter(row => row.split === 'train')) {
    if (++seen % 400 === 0) console.error(`Considered ${seen} train questions, kept ${credible} verified matches`);
    if (seenTitles.has(normal(example.article)) || seenQuestions.has(normal(example.question)) ||
        exposureTitles.has(normal(example.article))) continue;
    const passages = (await ranked(example)).filter(applicable);
    const positive = passages.map(passage => ({passage, span: verifiedSpan(example, passage)})).find(item => item.span);
    if (!positive) continue;
    const negatives = passages.filter(passage => passage.id !== positive.passage.id &&
        !aliasSpans(passage.text, example.answer).length).slice(0, 2);
    if (!negatives.length) continue;
    exposureTitles.add(normal(example.article));
    const {id, question} = example;
    fitting.push({
        id, question, text: positive.passage.text, ...positive.span,
        origin: 'gold', passageId: positive.passage.id, url: positive.passage.url
    });
    fitting.push(...negatives.map(passage => ({
        id, question, text: passage.text, start: null, end: null,
        origin: 'retrieved-negative', passageId: passage.id, url: passage.url
    })));
    if (++credible >= 600) break;
}
console.log(JSON.stringify({credible, considered: seen, pairs: fitting.length}));
if (credible < 150) throw Error('Too few credible matched-source positives for the follow-up fitting');
await writeFile(join(output, 'fitting.jsonl'), jsonl(fitting), {flag: 'wx'});
