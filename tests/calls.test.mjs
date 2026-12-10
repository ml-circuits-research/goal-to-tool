import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog} from '../lib/contracts.mjs';
import {decodeSelectedCall} from '../lib/calls.mjs';

const catalog=loadCatalog(`
@head_fact fact.spec concept="head" mode="state"
@head_theme fact.slot fact=$head_fact role="theme" datatype="path" required=true
@head_lines fact.slot fact=$head_fact role="quantity" datatype="integer" required=true
@head_text fact.slot fact=$head_fact role="property" datatype="text" required=true
@head_key fact.key fact=$head_fact role="theme" order=1
@head tool.spec name="cmd.head" handler="cmd.head" kind="read" cost=1 retries=0 idempotent=true executable="head"
@path tool.param tool=$head name="path" variable=?path datatype="path" required=true
@lines tool.param tool=$head name="lines" variable=?lines datatype="integer" required=true
@quiet tool.param tool=$head name="quiet" variable=?quiet datatype="boolean" required=false default=false
@text tool.output tool=$head name="text" variable=?text datatype="text"
@result sg.pattern concept="head" theme=?path quantity=?lines property=?text
@promise tool.provide tool=$head pattern=$result
@ok tool.outcome tool=$head name="ok" action="continue" applied="none"
@observed tool.observe outcome=$ok pattern=$result required=true
@flag tool.argv tool=$head order=1 value="-n"
@amount tool.argv tool=$head order=2 value=?lines
@separator tool.argv tool=$head order=3 value="--"
@filename tool.argv tool=$head order=4 value=?path
`);
const circuit=`
@plan agent.plan execution="example" revision=0 beliefRevision=0 complete=true cost=1 reason="test"
@call agent.call plan=$plan tool="cmd.head" contract="head" ready=true selected=true operation="op_1" executable="head"
@arg_path agent.argument call=$call name="path" value="/work/input.txt"
@arg_lines agent.argument call=$call name="lines" value=3
@arg_quiet agent.argument call=$call name="quiet" value=true
@output agent.output call=$call name="text" datatype="text"
@argv_1 agent.argv call=$call order=1 value="-n"
@argv_2 agent.argv call=$call order=2 value=3
@argv_3 agent.argv call=$call order=3 value="--"
@argv_4 agent.argv call=$call order=4 value="/work/input.txt"
`;

test('an executable SOP circuit decodes typed ground arguments and contract argv',()=>{
 const call=decodeSelectedCall(circuit,catalog);
 assert.equal(call.tool,catalog.toolById.get('head'));
 assert.deepEqual(call.args,{path:'/work/input.txt',lines:3,quiet:true});
 assert.equal(call.operation,'op_1');assert.deepEqual(call.argv,['-n','3','--','/work/input.txt']);
 assert.equal(decodeSelectedCall(circuit.replace('@arg_quiet agent.argument call=$call name="quiet" value=true\n',''),catalog).args.quiet,false);
});

test('a selected call cannot consume an unresolved output or a nonlocal reference',()=>{
 const producer='@producer agent.call plan=$plan tool="cmd.head" contract="head" ready=true selected=false executable="head"\n@future agent.output call=$producer name="text" datatype="text"\n';
 const deferred=circuit.replace('name="path" value="/work/input.txt"','name="path" value=$future')+producer;
 assert.throws(()=>decodeSelectedCall(deferred,catalog),/producer dependency/);
 assert.throws(()=>decodeSelectedCall(deferred+'@dependency agent.dependency before=$producer after=$call\n',catalog),/grounded arguments/);
 assert.throws(()=>decodeSelectedCall(circuit.replace('name="path" value="/work/input.txt"','name="path" value=$absent'),catalog),/local agent.output/);
 assert.throws(()=>decodeSelectedCall(circuit+producer+'@dependency agent.dependency before=$producer after=$call\n',catalog),/unresolved dependency/);
});

test('changed argument types, command tokens, catalog identities and selection are rejected',()=>{
 assert.throws(()=>decodeSelectedCall(circuit.replace('name="lines" value=3','name="lines" value="3"'),catalog),/argument datatype/);
 assert.throws(()=>decodeSelectedCall(circuit.replace('order=4 value="/work/input.txt"','order=4 value="/work/other.txt"'),catalog),/argv does not match/);
 assert.throws(()=>decodeSelectedCall(circuit.replace('executable="head"','executable="sh"'),catalog),/executable must match/);
 assert.throws(()=>decodeSelectedCall(circuit.replace('contract="head"','contract="unknown"'),catalog),/contract must match/);
 assert.throws(()=>decodeSelectedCall(circuit.replace('selected=true','selected=false'),catalog),/exactly one selected/);
 assert.throws(()=>decodeSelectedCall(circuit.replace('ready=true','ready=false'),catalog),/must be ready/);
});
