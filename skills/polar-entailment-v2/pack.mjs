import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {zipSync} from 'fflate';
import {sha256} from '../../knowledge/sha256.mjs';
import {modelInputs} from './model.mjs';

const [folder,output]=process.argv.slice(2);
if(!output)throw Error('Usage: node pack.mjs PINNED_ASSET_DIRECTORY ASSETS_ZIP');
const files=Object.fromEntries(await Promise.all(Object.entries(modelInputs).map(async ([name,digest])=>{
    const bytes=await readFile(resolve(folder,name));
    if(await sha256(bytes)!==digest)throw Error('Bad digest for '+name);
    return [name,bytes];
})));
await writeFile(output,zipSync(files,{mtime:new Date(2000,0,1)}));
