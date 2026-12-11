import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {schemaSop} from './schema.mjs';

const upstream=process.argv[2]??'../../../../soplang-nlu/lib/schema.mjs';
const {checkCircuit,checkSchema,loadSchema}=await import(new URL(upstream,import.meta.url));
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
for(const [module,names] of [['atomic',['atomic.sop']],['fragment-root',['frozen.sop','outcomes.sop']]]){
    const schema=await read(module+'-schema.sop');
    assert.equal(schema,schemaSop(module));
    assert.deepEqual(checkSchema(schema),[]);
    for(const name of names)assert.deepEqual(checkCircuit(await read(name),loadSchema(schema)),[],name);
}
console.log('Core checked all atomic declarations, frozen originals and per-arm outcomes.');
