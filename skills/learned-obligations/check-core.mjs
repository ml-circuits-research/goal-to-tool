import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {coreCircuit,coreSchemaSop} from './schema.mjs';

const upstream=process.argv[2]??'../../../soplang-nlu/lib/schema.mjs';
const {checkCircuit,checkSchema,loadSchema}=await import(new URL(upstream,import.meta.url));
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
for(const [module,file,examples] of [
    ['fragment','fragment-core.sop',['library.sop']],
    ['fragment-benchmark','benchmark-core.sop',['frozen.sop','outcomes.sop']]
]){
    const schema=await read(file);
    assert.equal(schema,coreSchemaSop(module));
    assert.deepEqual(checkSchema(schema),[]);
    for(const name of examples)assert.deepEqual(checkCircuit(coreCircuit(await read(name)),loadSchema(schema)),[],name);
}
console.log('Core checked the frozen requests, fitted library and compact evidence.');
