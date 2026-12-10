import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { encodeInterchangeSop } from '../lib/sop-interchange.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = new URL('../dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await build({
    absWorkingDir: root,
    entryPoints: { runtime: 'lib/index.mjs', tools: 'tools/index.mjs', knowledge: 'knowledge/browser.mjs' },
    outdir: 'dist',
    outExtension: { '.js': '.mjs' },
    chunkNames: 'chunks/[name]-[hash]',
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    bundle: true,
    splitting: true,
});
await copyFile(new URL('../node_modules/sql.js/dist/sql-wasm-browser.wasm', import.meta.url), new URL('sql-wasm-browser.wasm', dist));
const compiled = ['tools', 'bindings', 'interpretation', 'knowledge', 'manifest', 'schema', 'conversation-schema', 'skills'];
const files = Object.fromEntries(await Promise.all(compiled.map(async profile => {
    const name = profile + '.sop';
    return [name, strToU8(await readFile(new URL('../catalog/default/' + name, import.meta.url), 'utf8'))];
})));
files['tools.sop'] = strToU8(encodeInterchangeSop(strFromU8(files['tools.sop']), 'catalog'));
files['knowledge.sop'] = strToU8(encodeInterchangeSop(strFromU8(files['knowledge.sop']), 'knowledge'));
await writeFile(new URL('default-tools.zip', dist), zipSync(files));
await writeFile(new URL('default-knowledge.zip', dist), zipSync({
    'manifest.sop': strToU8(encodeInterchangeSop(await readFile(new URL('../knowledge/default-package.sop', import.meta.url), 'utf8'), 'knowledge')),
    'catalog.sop': files['tools.sop'],
    'knowledge.sop': files['knowledge.sop'],
}));
