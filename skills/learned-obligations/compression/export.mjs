import {exportEvidence} from './evidence.mjs';

const [directory,destination]=process.argv.slice(2);
if(!directory||!destination)throw Error('Supply the run directory and the evidence SOP destination');
await exportEvidence(directory,destination);
