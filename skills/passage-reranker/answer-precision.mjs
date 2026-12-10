import { readFile } from 'node:fs/promises';
import { openPassageQA } from '../passage-qa/dist/passage-qa.mjs';

const [scoredPath, assetPath] = process.argv.slice(2);
if (!scoredPath || !assetPath) throw Error('Usage: node answer-precision.mjs scored.jsonl frozen-reader-assets.zip');
const source = await readFile(scoredPath, 'utf8');
const rows = source.trim().split('\n').map(JSON.parse).filter(row => row.partition === 'heldout').slice(0, 128);
if (rows.length !== 128) throw Error('Expected all 128 frozen answer-precision groups');
const reader = await openPassageQA({ assets: await readFile(assetPath) });
const normalized = text => text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
const counts = Object.fromEntries(['baseline', 'reranked'].map(name => [name, { offered: 0, correct: 0, wrong: 0, abstained: 0 }]));
const start = performance.now();
try {
    for (const [index, row] of rows.entries()) {
        const outputs = new Map();
        for (const [name, passage] of [['baseline', row.passages[0]], ['reranked', row.reranked[0]]]) {
            const count = counts[name];
            if (!passage) {
                count.abstained++;
                continue;
            }
            if (!outputs.has(passage.id)) outputs.set(passage.id, await reader.answer({ question: row.question, passages: [passage] }));
            const result = outputs.get(passage.id);
            if (result.status !== 'answered') {
                count.abstained++;
                continue;
            }
            count.offered++;
            if (row.aliases.some(alias => normalized(alias) === normalized(result.answer))) count.correct++;
            else count.wrong++;
        }
        if ((index + 1) % 32 === 0) console.error(index + 1 + ' / 128 questions extracted');
    }
} finally {
    await reader.close();
}
for (const count of Object.values(counts)) count.precision = count.offered ? count.correct / count.offered : null;
console.log(JSON.stringify({ groups: rows.length, milliseconds: Math.round(performance.now() - start), counts }, null, 2));
