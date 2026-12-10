import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {zipSync} from 'fflate';
import {hashes, assetsName} from './assets.mjs';

const [exportDir, runtimeDir] = process.argv.slice(2);
if (!exportDir || !runtimeDir) throw Error('Usage: node prepare-assets.mjs <model export dir> <onnxruntime-web dist>');
const files = Object.fromEntries(await Promise.all(Object.entries({
    'model.int8.onnx': join(exportDir, 'model.int8.onnx'),
    'vocab.txt': join(exportDir, 'vocab.txt'),
    'ort.wasm': join(runtimeDir, 'ort-wasm-simd-threaded.wasm'),
}).map(async ([name, path]) => {
    const data = await readFile(path);
    if (createHash('sha256').update(data).digest('hex') !== hashes[name]) throw Error('Digest mismatch for ' + name);
    return [name, data];
})));
for (const name of ['NOTICE.txt', 'MINILM-LICENSE.txt', 'ORT-LICENSE.txt', 'ORT-ThirdPartyNotices.txt']) {
    files[name] = await readFile(new URL('./source/' + name, import.meta.url));
}
const zip = zipSync(files, {level: 9, mtime: new Date(2000, 0, 1)});
await writeFile(new URL('./source/' + assetsName, import.meta.url), zip);
console.log(zip.length, createHash('sha256').update(zip).digest('hex'));
