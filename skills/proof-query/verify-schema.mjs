import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {proofWorkspaceSchema} from './workspace.mjs';

const upstream = pathToFileURL(resolve(process.argv[2] ?? '../soplang-nlu','lib/schema.mjs'));
const {checkCircuit,checkSchema,loadSchema} = await import(upstream);
const schema = readFileSync(new URL('./schema.sop',import.meta.url),'utf8');
const board = readFileSync(new URL('./example.sop',import.meta.url),'utf8');
assert.equal(schema,proofWorkspaceSchema);
assert.deepEqual(checkSchema(schema),[]);
assert.deepEqual(checkCircuit(board,loadSchema(schema),{order:true,complete:true}),[]);
process.stdout.write('The upstream SOP checker accepted the proof-board schema, example and local proposition references.\n');
