import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCatalog,matchesDatatype,validateFact,normalizeFact} from '../src/contracts.mjs';
import {typesCompatible} from '../src/types.mjs';
import {makeObservation,parseObservation,emitSemantic,parseContext} from '../src/observations.mjs';
import {createValueWriter,decodeValueReference} from '../src/values.mjs';
import {decodeSelectedCall} from '../src/calls.mjs';
import {parseSop} from '../src/sop.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {data,unboxData,isData,unify,v,subst} from '../src/terms.mjs';

const TYPES=`
@limit type.spec name="Limit" kind="scalar" base="integer" minimum=1 maximum=3
@mode type.spec name="Mode" kind="scalar" base="string"
@replace type.enum of=$mode value="replace"
@append type.enum of=$mode value="append"
@paths type.spec name="Paths" kind="list" item="path" minimum=0 maximum=2
@options type.spec name="Options" kind="record" closed=true
@options_paths type.field of=$options name="paths" datatype="Paths" required=true
@options_limit type.field of=$options name="limit" datatype="Limit" required=true
@options_mode type.field of=$options name="mode" datatype="Mode" required=true
@maybe type.spec name="MaybeOptions" kind="union"
@maybe_options type.option of=$maybe datatype="Options"
@maybe_null type.option of=$maybe datatype="null"
`;
const payload={paths:['/work/a','/work/b'],limit:2,mode:'replace'};

test('non-plain application objects are rejected before normalization can discard their contents',()=>{
 class Custom {constructor(){this.entry='value';}}
 for(const value of [new Map([['entry','lost']]),new Set(['lost']),new Date(0),new Custom()]){
  assert.throws(()=>data(value),/plain records/);
  assert.throws(()=>normalizeFact({concept:'payload',theme:value}),/plain records/);
 }
 const dollarKey=data({'$data':'literal'});assert.deepEqual(unboxData(dollarKey),{'$data':'literal'});
});

test('nested values and arbitrary record keys round-trip through valid semantic-goal circuits',()=>{
 const native={'':[],'two words':{},nested:[null,true,false,1.25,'',[],[7],{unicode:'țară'}],ref:{$ref:'literal'},variable:{$var:'literal'},opaque:{$data:'literal'},['__proto__']:'ordinary-key'};
 const text=makeObservation({operation:'typed_roundtrip',tool:'structured.read',outcome:'ok',facts:[{concept:'payload',theme:'example',property:data(native)}]});
 assert.equal(checkSemanticGoal(text).ok,true);
 const facts=parseObservation(text).facts;assert.equal(facts.length,1);assert.ok(isData(facts[0].property));assert.deepEqual(unboxData(facts[0].property),native);
 assert.match(text,/concept="value-list" quantity=0/);assert.match(text,/concept="value-record" quantity=0/);
 assert.match(text,/concept="value-field" property=\$/);
});

test('structured inputs are opaque data and still bind symbolic variables',()=>{
 const writer=createValueWriter('input_value'),reference=writer.write(data({$var:'ordinary-data'}));
 const text=emitSemantic([{id:'task',type:'semantic-goal.task',concept:'consume',agent:'assistant',theme:reference},...writer.wires]);
 assert.equal(checkSemanticGoal(text).ok,true);
 const decoded=decodeValueReference(reference,parseSop(text).wires).value,env=new Map();
 assert.equal(unify(v('argument'),decoded,env),true);assert.deepEqual(unboxData(subst(v('argument'),env)),{$var:'ordinary-data'});
 assert.equal(unify(decoded,data({$var:'different'}),new Map()),false);
});

test('malformed, cyclic, repeated and oversized value representations are rejected',()=>{
 const writer=createValueWriter('list'),ref=writer.write(data(['a','b']));
 const text=emitSemantic(writer.wires);
 assert.throws(()=>decodeValueReference(ref,parseSop(text.replace('quantity=2 theme=','quantity=3 theme=')).wires),/count mismatch/);
 assert.throws(()=>decodeValueReference(ref,parseSop(text.replace('concept="value-item" quantity=2','concept="value-item" quantity=1')).wires),/Duplicate/);
 const cycle=parseSop('@list semantic-goal.info concept="value-list" quantity=1 theme=$item\n@item semantic-goal.info concept="value-item" quantity=1 theme=$list\n').wires;
 assert.throws(()=>decodeValueReference({$ref:'list'},cycle),/Cyclic/);
 assert.throws(()=>parseContext('@x semantic-goal.info concept="payload" theme="a" theme="b"\n'),/Repeated state roles/);
 assert.throws(()=>createValueWriter('bounded',{maxNodes:2}).write(data([1,2])),/node budget/);
 assert.throws(()=>makeObservation({operation:'op',tool:'read',outcome:'ok',facts:[{concept:'payload',theme:{$ref:'not-a-value'}}]}),/ground normalized/);
});

test('named scalar ranges, enums, lists, records and unions constrain values without coercion',()=>{
 const catalog=loadCatalog(TYPES),types=catalog.types;
 assert.equal(matchesDatatype(data(payload),'Options',types),true);
 assert.equal(matchesDatatype(null,'MaybeOptions',types),true);
 assert.equal(matchesDatatype(data(payload),'MaybeOptions',types),true);
 for(const bad of [{...payload,limit:4},{...payload,limit:'2'},{...payload,mode:'delete'},{...payload,extra:true},{...payload,paths:['a','b','c']}])assert.equal(matchesDatatype(data(bad),'Options',types),false);
 assert.equal(typesCompatible(['Limit','number'],types),true);assert.equal(typesCompatible(['Limit','Mode'],types),false);
 assert.throws(()=>loadCatalog(TYPES.replace('base="integer"','base="unknown"')),/Unknown datatype/);
 assert.throws(()=>loadCatalog(TYPES.replace('base="integer"','base="Limit"')),/Recursive/);
 assert.throws(()=>loadCatalog(TYPES.replace('value="append"','value=7')),/Enum member/);
});

const CONTRACT=TYPES+`
@input_fact fact.spec concept="prepared" mode="state"
@input_theme fact.slot fact=$input_fact role="theme" datatype="Options" required=true
@input_body fact.slot fact=$input_fact role="property" datatype="text" required=true
@input_key fact.key fact=$input_fact role="theme" order=1
@done_fact fact.spec concept="processed" mode="state"
@done_theme fact.slot fact=$done_fact role="theme" datatype="Options" required=true
@done_body fact.slot fact=$done_fact role="property" datatype="text" required=true
@done_key fact.key fact=$done_fact role="theme" order=1
@consume tool.spec name="consume-options" handler="plugin.consume" kind="pure" cost=1 retries=0 idempotent=true
@consume_input tool.param tool=$consume name="options" variable=?options datatype="Options" required=true
@consume_body tool.local tool=$consume variable=?body datatype="text"
@consume_output tool.output tool=$consume name="answer" variable=?answer datatype="text"
@need_pattern sg.pattern concept="prepared" theme=?options property=?body
@result_pattern sg.pattern concept="processed" theme=?options property=?answer
@consume_need tool.need tool=$consume order=1 pattern=$need_pattern
@consume_provide tool.provide tool=$consume pattern=$result_pattern
@consume_ok tool.outcome tool=$consume name="ok" action="continue" applied="none"
@consume_observe tool.observe outcome=$consume_ok pattern=$result_pattern required=true
`;
test('contracts require explicit locals and compatible variable types at every declared use',()=>{
 const catalog=loadCatalog(CONTRACT);assert.equal(catalog.toolById.get('consume').locals[0].variable,'body');
 assert.equal(validateFact({concept:'prepared',theme:data(payload),property:'bytes'},catalog),true);
 assert.throws(()=>loadCatalog(CONTRACT.replace('@consume_body tool.local tool=$consume variable=?body datatype="text"','')),/explicit tool.local/);
 assert.throws(()=>loadCatalog(CONTRACT.replace('variable=?body datatype="text"','variable=?body datatype="integer"')),/Incompatible datatype/);
 assert.throws(()=>loadCatalog(CONTRACT.replace('concept="prepared" theme=?options property=?body','concept="prepared" theme=?options property=?answer')),/Output variable cannot occur in preconditions/);
 assert.throws(()=>loadCatalog(CONTRACT.replace('datatype="Options" required=true\n@consume_body','datatype="Options" required=false\n@consume_body')),/Optional semantic input requires/);
 const optional=CONTRACT+'\n@optional tool.param tool=$consume name="unused" variable=?unused datatype="boolean" required=false\n';
 assert.equal(loadCatalog(optional).toolById.get('consume').params.length,2);
 assert.throws(()=>loadCatalog(CONTRACT.replace('variable=?answer datatype="text"','variable=?answer datatype="text" scope="global"')),/Output scope/);
});

test('compiled SOP calls decode typed record carriers and reject invalid records',()=>{
 const catalog=loadCatalog(CONTRACT),writer=createValueWriter('options'),value=writer.write(data(payload));
 const prefix='@plan agent.plan execution="typed" revision=0 beliefRevision=0 complete=true cost=1 reason="test"\n@call agent.call plan=$plan tool="consume-options" contract="consume" ready=true selected=true operation="op"\n';
 const circuit=prefix+'@arg agent.argument call=$call name="options" value=$'+value.$ref+'\n'+emitSemantic(writer.wires);
 const call=decodeSelectedCall(circuit,catalog);assert.deepEqual(unboxData(call.args.options),payload);assert.deepEqual(call.argv,[]);
 assert.throws(()=>decodeSelectedCall(circuit.replace('theme="replace"','theme="invalid"'),catalog),/argument datatype/);
});

test('alternative outcomes and row outputs preserve union types without contradictory call bindings',()=>{
 const source=`
@value_type type.spec name="Result" kind="union"
@number_option type.option of=$value_type datatype="integer"
@text_option type.option of=$value_type datatype="text"
@number_fact fact.spec concept="number-result" mode="receipt"
@number_quantity fact.slot fact=$number_fact role="quantity" datatype="integer" required=true
@text_fact fact.spec concept="text-result" mode="receipt"
@text_property fact.slot fact=$text_fact role="property" datatype="text" required=true
@compute tool.spec name="compute" handler="compute" kind="pure" cost=1 retries=0 idempotent=true
@result tool.output tool=$compute name="result" variable=?result datatype="Result"
@number sg.pattern concept="number-result" quantity=?result
@text sg.pattern concept="text-result" property=?result
@provide tool.provide tool=$compute pattern=$number
@numeric tool.outcome tool=$compute name="numeric" action="continue" applied="none"
@numeric_observed tool.observe outcome=$numeric pattern=$number required=true
@textual tool.outcome tool=$compute name="textual" action="continue" applied="none"
@textual_observed tool.observe outcome=$textual pattern=$text required=true
`;
 assert.equal(loadCatalog(source).tools.length,1);
 const shared=source.replace('outcome=$textual pattern=$text','outcome=$numeric pattern=$text');
 assert.throws(()=>loadCatalog(shared),/Incompatible datatype uses/);
 assert.equal(loadCatalog(shared.replace('variable=?result datatype="Result"','variable=?result datatype="Result" scope="row"')).tools.length,1);
});
