import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

export async function buildQuestionEquivalence(outfile = fileURLToPath(new URL('./dist/question-equivalence.mjs', import.meta.url))) {
    await build({
        entryPoints: [fileURLToPath(new URL('./index.mjs', import.meta.url))],
        outfile,
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        external: ['node:*']
    });
}

if (process.argv[1] === import.meta.filename) await buildQuestionEquivalence(process.argv[2]);
