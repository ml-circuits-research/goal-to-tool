import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCatalog } from '../lib/contracts.mjs';
import { data } from '../lib/terms.mjs';
import { checkSemanticGoal } from '../lib/semantic-goal.mjs';
import { makeSemanticToolObservation, parseObservation } from '../lib/observations.mjs';
import { makeNativeObservation, parseNativeObservation } from '../lib/native-facts.mjs';

const catalog=loadCatalog(`
@record type.spec name=Record kind=record closed=false
@city fact.spec concept="city-record" mode=state
@identity fact.slot fact=$city role="record_id" datatype=string required=true
@country fact.slot fact=$city role="country" datatype=string required=true
@claims fact.slot fact=$city role="claims" datatype=Record required=true
@id fact.key fact=$city role=record_id order=1
`);
const frame={operation:'run_1',tool:'read-city',outcome:'ok',catalog};
const selected={concept:'city-record',record_id:'238',country:'Peru',polarity:'negative',
    claims:data({nested:[null,-34.75,1e-7,false,{'$ref':'literal-only'}],span:'Words in a citation'})};
const page={source:'published-example',snapshot:'2026-12-10',scope:{concept:'city-record',country:'Peru'},
    cursor:'p1',nextCursor:'p2',complete:false,count:1,observedAt:1200.8};

test('semantic tool result preserves the same declared facts, identities and coverage as native observation',()=>{
    const source=makeSemanticToolObservation({...frame,facts:[selected],coverage:page});
    assert.match(source,/^@observation semantic-goal.info concept="tool-result"/u);
    assert.ok(checkSemanticGoal(source,{mode:'circuit'}).ok);
    const actual=parseObservation(source,frame);
    const native=parseNativeObservation(makeNativeObservation({...frame,facts:[selected],coverage:page}),frame);
    assert.deepEqual(actual.facts,native.facts);
    assert.deepEqual(actual.coverage,native.coverage);
    assert.equal(actual.facts[0].record_id,'238');
    assert.equal(actual.facts[0].polarity,'negative');
});

test('semantic tool result refuses bad identity, missing role, undeclared fact or forged coverage',()=>{
    const raw=makeSemanticToolObservation({...frame,facts:[selected],coverage:page});
    assert.throws(()=>parseObservation(raw,{...frame,tool:'another-tool'}),/identity/u);
    assert.throws(()=>parseObservation(raw.replace('property="city-record"','property="phantom"'),frame),/Undeclared fact/u);
    assert.throws(()=>parseObservation(raw.replace('property="record_id"','property="fake"'),frame),/missing state identity/u);
    assert.throws(()=>parseObservation(raw.replace(' given=$fact_1',''),frame),/listed once|Invalid semantic/u);
    assert.throws(()=>makeSemanticToolObservation({...frame,facts:[selected],coverage:{...page,complete:true}}),/coverage/u);
});
