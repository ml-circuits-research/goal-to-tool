import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {coreCircuit} from '../schema.mjs';
import {coreSchemaText} from './evidence.mjs';

const upstream=process.argv[2]??'../../../../soplang-nlu/lib/schema.mjs';
const {checkCircuit,checkSchema,loadSchema}=await import(new URL(upstream,import.meta.url));
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const outcomeSchema=await read('./schema.sop');
assert.equal(outcomeSchema,coreSchemaText);
for(const [schema,data] of [
    [outcomeSchema,'./outcomes.sop'],
    [outcomeSchema,'./budget-audit.sop'],
    [await read('../benchmark-core.sop'),'./frozen.sop'],
    [await read('../fragment-core.sop'),'./selected.sop']
]){
    assert.deepEqual(checkSchema(schema),[]);
    assert.deepEqual(checkCircuit(coreCircuit(await read(data)),loadSchema(schema)),[],data);
}
console.log('Core checked the compression freeze, selected library, all 600 arm outcomes and the independent budget audit.');
