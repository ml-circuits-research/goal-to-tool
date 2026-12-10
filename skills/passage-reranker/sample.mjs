import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createPassageSearch } from '../passage-search/index.mjs';

const [sourcePath, outputPath] = process.argv.slice(2);
if (!sourcePath || !outputPath) throw Error('Usage: node sample.mjs NQ-open.train.jsonl output.jsonl');
const source = await readFile(sourcePath);
const digest = value => createHash('sha256').update(value).digest('hex');
if (digest(source) !== '0c93aaf13b12f855628489665e4ef85ffb8573ad444646f11f4fabdc57a0aabf')
    throw Error('Expected the pinned NQ-open training file');
const normalized = text => text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
const groups = new Map();
for (const line of source.toString('utf8').trim().split('\n')) {
    const { question, answer } = JSON.parse(line);
    const key = normalized(question);
    if (!key || !Array.isArray(answer)) throw Error('Invalid training record');
    const row = groups.get(key) ?? { question, aliases: new Set() };
    for (const alias of answer) if (normalized(alias)) row.aliases.add(alias);
    groups.set(key, row);
}
const selected = [...groups.entries()].map(([question, row]) => ({
    id: digest('passage-reranker-v1\n' + question), question: row.question, aliases: [...row.aliases],
})).sort((left, right) => left.id.localeCompare(right.id)).slice(0, 1024);
const engine = createPassageSearch({ cacheShards: 128, loadShard: name => readFile(new URL('../passage-search/assets/' + name, import.meta.url)) });
const rows = [];
for (const [index, row] of selected.entries()) {
    const result = await engine.search(row.question, { limit: 12, maxShards: 64, maxPostings: 160_000, maxBytes: 8_000_000 });
    rows.push(JSON.stringify({ ...row, partition: index < 256 ? 'calibration' : 'heldout', complete: result.complete, passages: result.passages }));
    if ((index + 1) % 128 === 0) console.error(index + 1 + ' / ' + selected.length + ' real queries retrieved');
}
await writeFile(outputPath, rows.join('\n') + '\n');
