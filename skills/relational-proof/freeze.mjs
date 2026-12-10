import {createHash} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import frozen from './frozen.mjs';
import {selectTransferPanels} from './transfer/panels.mjs';
import {normalizeName} from '../world-catalog/format.mjs';

const assets = new URL('../world-catalog/assets/', import.meta.url);
const read = path => JSON.parse(gunzipSync(readFileSync(new URL(path, assets))));
const manifest = read('manifest.json.gz');
const records = new Map();
const names = new Map();
for (const path of readdirSync(assets).sort()) {
    if (/^facts-/u.test(path)) for (const record of read(path)) records.set(record[0], record);
    if (/^names-/u.test(path)) for (const [name, matches] of read(path)) names.set(name, matches);
}
const followup = process.argv.includes('--followup');
const rank = (value, version = 'v1') => createHash('sha256')
    .update('relational-proof-20261210-' + version + '\n' + value).digest('hex');
const reserved = new Set(frozen.rows.map(row => row.id));
const display = value => value.replaceAll('_', ' ');
const clean = value => /^[\p{L}\p{N}][\p{L}\p{N} -]{0,70}$/u.test(value);
function options(entity, slot, types) {
    return [...new Set((names.get(normalizeName(entity)) ?? []).filter(([id, type]) =>
        (!types || types.includes(type)) && records.has(id) && manifest.types[type].slots[slot]).map(row => row[0]))];
}
function one(properties, slot) {
    const found = properties[slot];
    if (found?.length !== 1 || found[0][0].length !== 1) return null;
    const [[value], source, line] = found[0];
    return {value, citation: manifest.sources[source].path + '#L' + line};
}
const worlds = new Map();
for (const [id, type, entity, , properties] of records.values()) {
    if (!clean(entity)) continue;
    for (const first of Object.keys(properties)) {
        const targets = manifest.types[type].slots[first].target;
        const initial = one(properties, first);
        if (!targets.length || !clean(display(first)) || typeof initial?.value !== 'string' ||
            options(entity, first).length !== 1) continue;
        for (const targetId of new Set((names.get(normalizeName(initial.value)) ?? [])
            .filter(([, t]) => targets.includes(t)).map(row => row[0]))) {
            const [, nextType, , , nextProps] = records.get(targetId);
            if (targetId === id) continue;
            for (const last of Object.keys(nextProps)) {
                if (!clean(display(last)) || options(initial.value, last, targets).length !== 1 ||
                    !manifest.types[nextType].slots[last] || !one(nextProps, last)) continue;
                const terminal = one(nextProps, last);
                if (!['boolean', 'number', 'string'].includes(typeof terminal.value) || terminal.value === initial.value) continue;
                const world = manifest.types[type].world;
                const key = [id,first,last].join('|');
                const oldId = rank(key).slice(0,16);
                if (followup && reserved.has(oldId)) continue;
                const row = {id: followup ? rank(key, 'v2').slice(0,16) : oldId, world,
                    ...(followup && {identity: oldId}),
                    entity, attributes: [display(first), display(last)],
                    question: 'What is the ' + display(last) + ' of the ' + display(first) + ' of ' + entity + '?',
                    intermediate: initial, terminal};
                if (!worlds.has(world)) worlds.set(world, []);
                worlds.get(world).push(row);
            }
        }
    }
}
if (process.argv.includes('--transfer-panels')) {
    const follow = (await import('./followup.mjs')).default;
    const excluded = new Set([...frozen.rows,...follow.rows].map(row => row.identity ?? row.id));
    console.log(JSON.stringify(selectTransferPanels(worlds, excluded, rank)));
} else {
    const rows = [...worlds.values()].flatMap(entries => entries.sort((a,b) => a.id.localeCompare(b.id)).slice(0, 2));
    console.log('export default ' + JSON.stringify({revision: manifest.revision, rows: rows.sort((a,b) => a.id.localeCompare(b.id))}, null, 2));
}
