import { readFile } from 'node:fs/promises';
import { parseSop } from '../../lib/sop.mjs';
import { createPassageSearch } from './index.mjs';

const asset = name => new URL('assets/' + name, import.meta.url);
const controls = parseSop(await readFile(new URL('controls.sop', import.meta.url), 'utf8')).wires;
const rows = [];
for (const { id, query, expected, empty } of controls) {
    let transferred = 0;
    const engine = createPassageSearch({ loadShard: async name => {
        const data = await readFile(asset(name));
        transferred += data.length;
        return data;
    } });
    const start = performance.now();
    const result = await engine.search(query);
    const targets = Array.isArray(expected) ? expected : [expected];
    const rank = result.passages.findIndex(p => targets.some(target => target?.toLowerCase() === p.title.toLowerCase())) + 1;
    rows.push({ id: id.$ref, rank, pass: empty ? result.passages.length === 0 : rank > 0,
        empty: empty === true, transferred, milliseconds: Math.round(performance.now() - start), complete: result.complete,
        titles: result.passages.map(p => p.title) });
}
console.table(rows);
const positive = rows.filter(row => !row.empty);
const negative = rows.filter(row => row.empty);
console.log({
    top1: positive.filter(row => row.rank === 1).length,
    top5: positive.filter(row => row.pass).length,
    positive: positive.length,
    negativeClean: negative.filter(row => row.pass).length,
    negative: negative.length,
    medianBytes: positive.map(row => row.transferred).sort((a, b) => a - b)[Math.floor(positive.length / 2)],
});
