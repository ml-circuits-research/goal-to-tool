import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {zipSync} from 'fflate';
import {sha256} from '../../knowledge/sha256.mjs';
import {hashes} from './roberta-assets.mjs';

const [input,output] = process.argv.slice(2);
if (!input || !output) throw Error('Use <pinned checkpoint directory> <output ZIP>');
const files = {};
for (const name of Object.keys(hashes).filter(name=>name!=='ort.wasm')) {
    const content = await readFile(resolve(input,name));
    if (await sha256(content)!==hashes[name]) throw Error('Unexpected checkpoint component '+name);
    files[name] = content;
}
const bytes = zipSync(files,{level:6,mtime:new Date('2000-01-01T00:00:00Z')});
await writeFile(output,bytes);
