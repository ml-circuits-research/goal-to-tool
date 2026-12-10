import {copyFile, mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {assetsName} from './assets.mjs';

export async function buildPassageQA(output = fileURLToPath(new URL('./dist/', import.meta.url))) {
    await mkdir(output, {recursive: true});
    await build({
        entryPoints: [fileURLToPath(new URL('./index.mjs', import.meta.url))],
        outfile: join(output, 'passage-qa.mjs'),
        bundle: true,
        platform: 'browser',
        format: 'esm',
        target: 'es2022',
        external: ['node:*'],
    });
    await copyFile(new URL('./source/' + assetsName, import.meta.url), join(output, assetsName));
}
if (process.argv[1] === import.meta.filename) await buildPassageQA(process.argv[2]);
