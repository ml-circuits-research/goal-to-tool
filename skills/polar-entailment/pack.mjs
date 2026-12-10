import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {packEntailmentFiles} from './runtime.mjs';

const [directory,output]=process.argv.slice(2);
if(!output)throw Error('Usage: node pack.mjs ONNX_EXPORT_DIRECTORY OUTPUT_ZIP');
const names=['model.int8.onnx','vocab.txt','training.json'];
const files=Object.fromEntries(await Promise.all(names.map(async name=>[name,await readFile(resolve(directory,name))])));
await writeFile(output,packEntailmentFiles(files));
