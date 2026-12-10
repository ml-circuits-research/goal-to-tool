import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const output = resolve(process.argv[2]??fileURLToPath(new URL('./dist',import.meta.url)));
await mkdir(output,{recursive:true});
await build({
    entryPoints:{
        'passage-reader-v2':fileURLToPath(new URL('./index.mjs',import.meta.url)),
        'roberta-passage-reader':fileURLToPath(new URL('./roberta.mjs',import.meta.url)),
    },
    outdir:output,outExtension:{'.js':'.mjs'},platform:'browser',format:'esm',target:'es2022',bundle:true,
    external:['node:*'],
});
