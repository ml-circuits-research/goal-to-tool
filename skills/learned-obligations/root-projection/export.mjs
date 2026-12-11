import {exportEvidence} from './evidence.mjs';
const [directory,destination]=process.argv.slice(2);
if(!directory||!destination)throw Error('Supply a saved run directory and a new SOP destination');
await exportEvidence(directory,destination);
