import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {build} from 'esbuild';
import {unzipSync} from 'fflate';

const ZIP = new URL('./assets/english-passages.zip', import.meta.url);
const PIN = 'df39f97bd5725e2b58c47c7eeb53270ada322ace29d2531fec6dd6827a810ee5';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export async function buildEnglishPassages(output = fileURLToPath(new URL('./dist/', import.meta.url))) {
    const asset = await readFile(ZIP);
    if (sha256(asset) !== PIN) throw Error('Invalid English passage deployment ZIP');
    const files = unzipSync(asset);
    const manifest = JSON.parse(gunzipSync(files['manifest.json.gz']));
    if (Object.keys(files).length !== Object.keys(manifest.shards).length + 2) throw Error('Unexpected passage ZIP contents');
    const shards = Object.entries(manifest.shards);
    for (const [name, size] of shards) {
        if (!/^(?:p\d{3}|r\d{4})\.json\.gz$/u.test(name) || files[name]?.length !== size ||
            sha256(files[name]) !== manifest.shardSha256[name]) throw Error('Invalid English passage shard ' + name);
    }

    const folder = join(output, 'english-passages');
    await mkdir(folder, {recursive: true});
    await Promise.all([...shards.map(([name]) => name), 'manifest.json.gz', 'ATTRIBUTION.txt'].map(
        name => writeFile(join(folder, name), files[name])));
    await build({
        entryPoints: [fileURLToPath(new URL('./index.mjs', import.meta.url))],
        outfile: join(output, 'english-passages.mjs'),
        bundle: true,
        platform: 'browser',
        format: 'esm',
        target: 'es2022'
    });
}

if (process.argv[1] === import.meta.filename) await buildEnglishPassages(process.argv[2]);
