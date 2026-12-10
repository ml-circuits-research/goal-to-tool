import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const reader = fileURLToPath(new URL('../passage-qa/index.mjs', import.meta.url));
const auditCode = 'results.sort((a, b) => b.margin - a.margin);';
const assetSource = fileURLToPath(new URL('../passage-qa/assets.mjs', import.meta.url));
const zip = 'open-qa-reader-assets.zip';
export async function buildOpenQaReader(artifact, output, minimumMargin = 10, {audit = false} = {}) {
    if (!Number.isFinite(minimumMargin) || minimumMargin < -40 || minimumMargin > 40) throw RangeError('Invalid default margin');
    const {hashes, zipSha256} = JSON.parse(await readFile(join(artifact, 'assets.json'), 'utf8'));
    const bytes = await readFile(join(artifact, zip));
    if (createHash('sha256').update(bytes).digest('hex') !== zipSha256 ||
        !['ort.wasm', 'vocab.txt', 'model.int8.onnx'].every(name => /^[a-f0-9]{64}$/u.test(hashes?.[name]))) {
        throw Error('Invalid exported reader assets');
    }
    await mkdir(output, {recursive: true});
    await build({
        stdin: {
            contents: `import {openPassageQA as base} from ${JSON.stringify(reader)};
export function openPassageQA(options = {}) {
    return base({minimumMargin: ${minimumMargin}, ...options});
}`,
            resolveDir: import.meta.dirname
        },
        outfile: join(output, audit ? 'open-qa-reader.audit.mjs' : 'open-qa-reader.mjs'),
        bundle: true,
        platform: 'browser',
        format: 'esm',
        target: 'es2022',
        external: ['node:*'],
        plugins: [{
            name: 'local-reader-model',
            setup(builder) {
                if (audit) builder.onLoad({filter: /passage-qa\/index\.mjs$/}, async ({path}) => {
                    if (path !== reader) return undefined;
                    const original = await readFile(path, 'utf8');
                    if (original.split(auditCode).length !== 2 || !original.includes('{assets, minimumMargin = DEFAULT_MARGIN}')) {
                        throw Error('Passage reader audit hook no longer matches the shared runtime');
                    }
                    return {contents: original.replace('{assets, minimumMargin = DEFAULT_MARGIN}',
                        '{assets, minimumMargin = DEFAULT_MARGIN, observe}')
                        .replace(auditCode, auditCode + '\n        observe?.(results);'), resolveDir: join(path, '..')};
                });
                builder.onLoad({filter: /assets\.mjs$/}, ({path}) => path === assetSource
                    ? {contents: 'export const hashes = ' + JSON.stringify(hashes)}
                    : undefined);
            }
        }]
    });
    await writeFile(join(output, zip), bytes);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
    const [, , artifact, output, ...args] = process.argv;
    const margin = args.find(value => value !== '--audit');
    if (!artifact || !output) throw Error('Usage: node build.mjs <export directory> <output directory> [default margin] [--audit]');
    await buildOpenQaReader(artifact, output, margin === undefined ? 10 : Number(margin), {audit: args.includes('--audit')});
}
