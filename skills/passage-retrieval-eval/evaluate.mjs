import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {parseSop} from '../../lib/sop.mjs';
import {loadVariant} from './variants.mjs';
const {values, positionals} = parseArgs({allowPositionals: true, options: {
    panel: {type: 'string', default: 'dev'},
    repeats: {type: 'string', default: '3'},
}});
const panels = values.panel === 'held' ? ['held', 'plain', 'unsupported'] : [values.panel];
if (!panels.every(name => ['dev','held','plain','unsupported'].includes(name))) throw Error('Unknown panel');
const repeats = Number(values.repeats);
if (!Number.isSafeInteger(repeats) || repeats < 1 || repeats > 20) throw Error('Specify a bounded repeat count');
const names = positionals.length ? positionals : ['release', 'relation', 'focus', 'both'];
const variants = await Promise.all(names.map(loadVariant));
const probes = parseSop(await readFile(new URL('probes.sop', import.meta.url), 'utf8')).wires.filter(row => panels.includes(row.split));
const assets = new URL('../passage-search/assets/', import.meta.url);
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const normal = text => (text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
const quantile = (samples, percentile) => {
    const sorted = [...samples].sort((a, b) => a - b);
    return sorted[Math.max(0, Math.ceil(sorted.length * percentile) - 1)];
};

const budget = {limit: 10, maxShards: 32, maxPostings: 160_000, maxBytes: 8_000_000};
const reports = new Map();
for (const [i, row] of probes.entries()) {
    const key = row.id.$ref;
    const annotated = list(row.source).map(Number);
    const evidence = list(row.evidence).map(fragment => ' ' + normal(fragment) + ' ');
    const records = names.map(name => ({name, timings: [], transferred: [], footprints: []}));
    for (let round = 0; round < repeats; round++) {
        for (let n = 0; n < variants.length; n++) {
            const index = (round + i + n) % variants.length;
            let transfer = 0;
            const loader = variants[index]({loadShard: async name => {
                const bytes = await readFile(new URL(name, assets));
                transfer += bytes.length;
                return bytes;
            }});
            const start = performance.now();
            const {passages, complete, examined, bytes, shards} = await loader.search(row.text, budget);
            const scored = records[index];
            scored.timings.push(performance.now() - start);
            scored.transferred.push(transfer);
            scored.footprints.push({bytes, shards, examined, complete});
            const ranked = passages.map(passage => ({article: Number(passage.articleId), title: passage.title}));
            const relevant = row.split === 'unsupported' ? -1 : passages.findIndex(passage => {
                const lead = ' ' + normal(passage.text) + ' ';
                return annotated.includes(Number(passage.articleId)) && evidence.every(fragment => lead.includes(fragment));
            });
            if (scored.ranked && JSON.stringify(scored.ranked) !== JSON.stringify(ranked))
                throw Error('Nondeterministic passage order on ' + key);
            scored.ranked = ranked;
            scored.rank = relevant < 0 ? null : relevant + 1;
            const top = ranked[0]?.article;
            scored.wrongSourceTop = top !== undefined && !annotated.includes(top);
            scored.sameSourceUnsupported = top !== undefined && annotated.includes(top) && relevant !== 0;
            scored.decoyTop = list(row.decoy).includes(top);
        }
    }
    reports.set(key, {split: row.split, records});
}
const metrics = {};
for (const panel of panels) {
    const rows = [...reports.values()].filter(row => row.split === panel);
    const baseline = rows.map(row => row.records[0]);
    metrics[panel] = Object.fromEntries(names.map((name, index) => {
        const records = rows.map(row => row.records[index]);
        const aggregate = {queries: records.length};
        for (const rank of [1, 5, 10]) {
            const hit = result => result.rank !== null && result.rank <= rank;
            aggregate['top' + rank] = records.filter(hit).length;
            aggregate['gains' + rank] = records.filter((record, i) => hit(record) && !hit(baseline[i])).length;
            aggregate['losses' + rank] = records.filter((record, i) => !hit(record) && hit(baseline[i])).length;
        }
        for (const key of ['wrongSourceTop', 'sameSourceUnsupported', 'decoyTop'])
            aggregate[key] = records.filter(record => record[key]).length;
        aggregate.complete = records.filter(record => record.footprints.every(x => x.complete)).length;
        const footprint = records.flatMap(record => record.footprints);
        for (const [label,samples] of Object.entries({
            wallMs: records.flatMap(record => record.timings),
            transfer: records.flatMap(record => record.transferred),
            shards: footprint.map(record => record.shards),
            postings: footprint.map(record => record.examined),
        })) aggregate[label] = {median: quantile(samples, .5), p95: quantile(samples, .95)};
        return [name, aggregate];
    }));
}
console.log(JSON.stringify({budget, repeats, metrics, rows: Object.fromEntries(reports)}, null, 2));
