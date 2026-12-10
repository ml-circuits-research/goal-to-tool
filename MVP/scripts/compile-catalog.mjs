import {readFile,writeFile} from 'node:fs/promises';
import {compileAuthorCatalog} from '../src/authoring.mjs';
const [source,target]=process.argv.slice(2);
if(!source||!target)throw Error('Usage: node scripts/compile-catalog.mjs source.sop output.sop');
await writeFile(target,compileAuthorCatalog(await readFile(source,'utf8')));
