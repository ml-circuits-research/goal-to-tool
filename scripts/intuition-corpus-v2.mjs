/** Versioned synthetic corpus with independently rechecked support sets. */
import { random, solveCandidates } from '../lib/intuition/dataset.mjs';

const partitions = [
    { split: 'train', seed: 420001, count: 54, motifs: ['horn-weave', 'route-weave', 'bound-weave', 'horn-cycle', 'route-cycle', 'bound-cycle'] },
    { split: 'validation', seed: 830001, count: 24, motifs: ['horn-merge', 'route-merge', 'bound-merge'] },
    { split: 'test', seed: 1270001, count: 28, motifs: ['horn-mirror', 'route-mirror', 'bound-mirror'] },
];

function episode({ split, family, seed, index }) {
    const rng = random(seed);
    const id = 'v2_' + family.replaceAll('-', '_') + '_' + index;
    const node = n => 'item_' + (seed * 193 + n * 71).toString(36);
    const pool = [];
    const add = (concept, roles) => pool.push({ id: id + '_c' + pool.length, concept, roles });
    const depth = 3 + Math.floor(rng() * (split === 'test' ? 6 : 5));
    const mirror = family.includes('-mirror');
    const bridge = family.endsWith('bridge');
    const cyclic = family.includes('-cycle') || mirror || bridge;
    let goal;
    if (family.startsWith('horn')) {
        const known = [node(0), node(1), node(2), node(3), node(4)];
        for (const atom of known) add('assertion', { atom, polarity: 'positive' });
        for (let step = 0; step < depth; step++) {
            const next = node(20 + step), branch = node(40 + step), prior = step ? node(19 + step) : node(0);
            add('rule', { head: branch, body: [known[1 + step % 4], known[1 + ((step + 1) % 4)]] });
            add('rule', { head: next, body: [prior, branch] });
            add('rule', { head: next, body: [prior, node(60 + step)] });
            add('rule', { head: node(60 + step), body: [node(80 + step)] });
            if (cyclic) add('rule', { head: node(80 + step), body: [node(60 + step)] });
            if (mirror || bridge) add('rule', { head: next, body: [prior, node(100 + step)], polarity: 'negative' });
            if (bridge) add('rule', { head: next, body: [node(0), node(280 + step)] });
        }
        const target = node(19 + depth);
        for (let noise = 0; noise < 22; noise++) {
            add('rule', { head: noise % 3 === 0 ? target : node(120 + noise), body: [node(180 + noise), known[noise % 5]] });
            if (noise % 4 === 0) add('assertion', { atom: node(180 + noise), polarity: 'negative' });
        }
        goal = { concept: 'prove', target, known };
    } else {
        const bound = family.startsWith('bound');
        const concept = bound ? 'bound' : 'edge';
        const weight = bound ? 'offset' : 'cost';
        const edge = (from, to, value) => add(concept, { from: node(from), to: node(to), [weight]: value });
        let maxCost = 0;
        for (let step = 0; step < depth; step++) {
            const cost = (bridge ? 0 : 1) + Math.floor(rng() * 4);
            maxCost += cost;
            edge(step, step + 1, cost);
            edge(step, 30 + step, 0);
            edge(30 + step, step + 1, cost + 1);
            edge(30 + step, 60 + step, 0);
            if (cyclic) edge(60 + step, step, 0);
            if (mirror || bridge) edge(step + 1, step, 0);
            if (bridge && step + 2 <= depth) edge(step, step + 2, 9 + step);
            if (mirror && bridge) {
                edge(step + 1, 250 + step, 0);
                edge(250 + step, step, 0);
            }
        }
        for (let index = 0; index < 16; index++) {
            edge(0, 90 + index, 0);
            edge(120 + index, depth, 0);
            if (index % 2 === 0) edge(90 + index, 120 + index, maxCost + 2 + index);
        }
        goal = { concept: bound ? 'bound' : 'route', start: node(0), target: node(depth), maxCost };
    }
    for (let index = pool.length - 1; index > 0; index--) {
        const other = Math.floor(rng() * (index + 1));
        [pool[index], pool[other]] = [pool[other], pool[index]];
    }
    const oracle = solveCandidates(goal, pool);
    if (!oracle.solved || !oracle.complete) throw new Error('Missing verified proof for ' + id);
    const support = new Set(oracle.support);
    const labels = pool.map(candidate => ({
        candidate: candidate.id, relevance: support.has(candidate.id) ? 1 : 0,
        basis: support.has(candidate.id) ? 'verified-proof-support' : 'unused-in-this-verified-proof',
    }));
    return { id, group: id, split, family, seed, goal, candidates: pool, labels, oracle };
}

export function generateIntuitionCorpusV2() {
    return partitions.flatMap(({ split, seed, count, motifs }) => motifs.flatMap((family, familyIndex) =>
        Array.from({ length: count }, (_, index) => episode({ split, family, seed: seed + 1000 * familyIndex + index, index }))));
}

export function generateIntuitionCorpusV3() {
    const base = generateIntuitionCorpusV2().filter(episode => episode.split !== 'test');
    const additional = [
        { split: 'train', seed: 2210001, count: 28, motifs: ['horn-bridge', 'route-bridge', 'bound-bridge'] },
        { split: 'validation', seed: 3510001, count: 20, motifs: ['horn-cycle-val', 'route-cycle-val', 'bound-cycle-val'] },
        { split: 'test', seed: 4470001, count: 30, motifs: ['horn-mirror-bridge', 'route-mirror-bridge', 'bound-mirror-bridge'] },
    ];
    return [...base, ...additional.flatMap(({ split, seed, count, motifs }) => motifs.flatMap((family, familyIndex) =>
        Array.from({ length: count }, (_, index) => episode({ split, family, seed: seed + 1000 * familyIndex + index, index }))))];
}

if (process.argv[1] && process.argv[2]) {
    const { pathToFileURL } = await import('node:url');
    const { resolve } = await import('node:path');
    if (pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
        const { writeFile } = await import('node:fs/promises');
        const { datasetToSop } = await import('../lib/intuition/dataset.mjs');
        await writeFile(process.argv[2], datasetToSop(process.argv[3] === 'v3' ? generateIntuitionCorpusV3() : generateIntuitionCorpusV2()));
    }
}
