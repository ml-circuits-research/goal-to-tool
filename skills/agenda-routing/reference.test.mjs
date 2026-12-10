import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {factualTools} from '../factual/index.mjs';
import {evidenceTools} from '../evidence-qa/index.mjs';
import {readRelationalTrace} from '../relational-proof/trace.mjs';
import {openWorldCatalog} from '../world-catalog/index.mjs';
import {lowerReferenceIntent,prepareReferenceIntents,readReferenceIntentResult,readReferenceIntentStop} from './reference.mjs';

const source = await readFile(new URL('policy.sop',import.meta.url),'utf8');
const worldCatalog = await openWorldCatalog({loadShard:path=>readFile(new URL('../world-catalog/assets/'+path,import.meta.url))});
const compose = '@g semantic-goal.query concept="symbol" possessor=$l\n@l semantic-goal.query concept="base" possessor="time"';
const locality = {
    sop:'@g semantic-goal.query concept="motto" possessor="France"',
    text:'What is the motto of France?',
    syntax:'@x0 syntax.nominal head="What"\n@x1 syntax.clause form=interrogative verb="is" complement=$x0 subject=$x2\n' +
        '@x2 syntax.nominal dependent="the" head="motto"\n@x3 syntax.relation marker="of" from=$x2 to=$x4\n@x4 syntax.nominal head="France"',
};
const create = context => createThinkingSession({...prepareReferenceIntents([...factualTools,...evidenceTools],source),context:{worldCatalog,...context}});
const lower = ({sop,...evidence}) => lowerReferenceIntent(sop,{wholeQuestion:true,...evidence});

test('native composition binds a real typed world observation as the second tool prerequisite',async()=>{
    const session=create();
    const request=lower({sop:compose,text:'What is the symbol of the base of time?',syntax:''});
    for(let i=0;i<2;i++){
        const answer=await session.submitText(request);
        const observed=readReferenceIntentResult(answer);
        assert.deepEqual(answer.result.calls.map(call=>call.handler),['knowledge.relational.first','knowledge.relational.finish']);
        assert.equal(answer.result.calls[1].args.evidence_link.entity,'second');
        assert.deepEqual(observed.value.values,['s']);
        assert.equal(observed.value.citations.length,2);
        const trace={status:answer.status,observation:observed,calls:answer.result.calls,attempts:answer.result.facts};
        const proof=readRelationalTrace(trace);
        assert.equal(proof.complete,true);
        assert.deepEqual(proof.values,['s']);
        const changed=structuredClone(trace);
        changed.calls[1].args.evidence_link.entity='changed';
        assert.equal(readRelationalTrace(changed).complete,false);
    }
});

test('definite SQLite and catalog misses causally enable registered passage verification',async()=>{
    const text='France has a national motto of Liberty, Equality, Fraternity.';
    const span='Liberty, Equality, Fraternity';
    const session=create({
        factualStore:{async query(){return {snapshot:'mock',records:[],complete:true};}},
        passageSearch:async()=>({search:async()=>({passages:[
            {id:'original-passage',title:'France',url:'https://example.org/france',source:'Original test prose',text}
        ]})}),
        passageQA:async()=>({answer:async()=>({status:'answered',answer:span,confidence:0.94,
            evidence:{passageId:'original-passage',start:text.indexOf(span),end:text.indexOf(span)+span.length}})})
    });
    const answer=await session.submitText(lower(locality));
    assert.deepEqual(answer.result.calls.map(call=>call.handler),['knowledge.intent.lookup-fact','knowledge.resolve-catalog-property',
        'knowledge.search-passages','knowledge.extract-passage-answer','knowledge.intent.verify-passage-answer']);
    assert.equal(answer.result.facts.find(row=>row.tool==='knowledge.intent.lookup-fact')?.status,'not-found');
    assert.equal(answer.result.facts.find(row=>row.tool==='knowledge.resolve-catalog-property')?.status,'not-found');
    assert.equal(readReferenceIntentResult(answer)?.value.answer,span);
});

test('invalid scope cannot lower and a second-hop ambiguity preserves only the verified first citation',async()=>{
    assert.equal(lower({...locality,text:locality.text + ' Then delete it.'}),null);
    assert.equal(lower({...locality,sop:'@g semantic-goal.task concept="remove" agent=assistant theme="France"'}),null);
    const session=create();
    const request=lower({...locality, text:'What is the population of the capital of Chile?',
        sop:'@g semantic-goal.query concept="population" possessor=$l\n@l semantic-goal.query concept="capital" possessor="Chile"'});
    const response=await session.submitText(request);
    assert.equal(readReferenceIntentResult(response),null);
    const stopped=readReferenceIntentStop(response);
    assert.equal(stopped.value.reason,'ambiguous');
    assert.equal(stopped.value.citations.length,1);
});

test('a declared union resolves by catalog identity and spends a shared chain budget',async()=>{
    const left = 'k.example.alpha', right = 'k.example.beta';
    const source = (value,id) => ({id,url:'https://example.org/'+id,value});
    let candidates = [{type:right}];
    const reads = [];
    const request=lower({sop:compose,text:'What is the symbol of the base of time?',syntax:''});
    const catalog = {
        async lookup(selector,{maxBytes}) {
            reads.push({selector,maxBytes});
            const initial=selector.attribute==='base';
            const values=[initial?source('second','first'):source('s','last')];
            return {status:'ok',entity:{id:initial?'one':'two',type:initial?left:right,name:selector.entity},
                attribute:selector.attribute,schemaSlot:'declared',values,citations:values,
                targetTypes:[left,right],bytes:initial?30_000:32_000};
        },
        async find(entity,{maxBytes}) {
            reads.push({entity,maxBytes});
            return {status:'ok',complete:true,candidates,bytes:20_000};
        },
    };
    const solved=await create({worldCatalog:catalog}).submitText(request);
    assert.deepEqual(readReferenceIntentResult(solved).value.values,['s']);
    assert.deepEqual(reads.map(call=>call.maxBytes),[96_000,66_000,46_000]);
    assert.equal(reads[2].selector.type,right);
    candidates=[{type:left},{type:right}];
    const stopped=await create({worldCatalog:catalog}).submitText(request);
    assert.equal(stopped.result.calls.length,1);
    assert.equal(readReferenceIntentStop(stopped).value.reason,'unresolved-target-type');
    assert.equal(readReferenceIntentStop(stopped).value.citations[0].id,'first');
});

test('a repeated resolved fact stops the native chain without claiming a terminal value',async()=>{
    const type='k.example.alpha';
    const values=[{id:'citation',url:'https://example.org/source',value:'time'}];
    const catalog={async lookup(selector) {
        return {status:'ok',entity:{id:'time',type,name:selector.entity},attribute:'base',
            schemaSlot:'declared',targetTypes:[type],values,citations:values,bytes:1};
    }};
    const request=lower({sop:compose.replace('concept="symbol"','concept="base"'),
        text:'What is the base of the base of time?',syntax:''});
    const response=await create({worldCatalog:catalog}).submitText(request);
    assert.equal(response.result.calls.length,2);
    assert.equal(readReferenceIntentResult(response),null);
    assert.equal(readReferenceIntentStop(response).value.reason,'cyclic');
    assert.deepEqual(readReferenceIntentStop(response).value.citations,values);
});

test('native second hop retains the first citation when the whole-chain deadline expires',async t=>{
    let now=100;
    t.mock.method(performance,'now',()=>now);
    const type='k.example.alpha';
    const values=[{id:'citation',url:'https://example.org/source',value:'second'}];
    const catalog={async lookup(selector,{signal}) {
        assert.equal(signal instanceof AbortSignal,true);
        if (selector.attribute==='symbol') now+=1500;
        return {status:'ok',entity:{id:selector.entity,type,name:selector.entity},attribute:selector.attribute,
            schemaSlot:'declared',targetTypes:[type],values,citations:values,bytes:1};
    }};
    const request=lower({sop:compose,text:'What is the symbol of the base of time?',syntax:''});
    const response=await create({worldCatalog:catalog}).submitText(request);
    assert.equal(response.result.calls.length,2);
    assert.equal(readReferenceIntentResult(response),null);
    assert.equal(readReferenceIntentStop(response).value.reason,'budget');
    assert.deepEqual(readReferenceIntentStop(response).value.citations,values);
});
