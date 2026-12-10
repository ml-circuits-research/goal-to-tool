import test from 'node:test';
import assert from 'node:assert/strict';
import {createGeneralPolarReader,createReadingSource} from './index.mjs';

const good={entailment:.99,neutral:.005,contradiction:.005};
const wrong={entailment:.005,neutral:.005,contradiction:.99};
const neutral={entailment:.01,neutral:.98,contradiction:.01};
const text='The first bell is on the tower. The first bell is beside the clock. The first bell is large. The first bell is old. The first bell is brass.';

test('runs only one or three literal windows and returns a scoped witness',async()=>{
    const store=createReadingSource(),source=await store.set(text),counts=[];
    const model={classify:async premises=>{
        counts.push(premises.length);
        return premises.map(()=>good);
    }};
    for(const mode of ['one','three']){
        const reader=createGeneralPolarReader({readingSource:store,model,threshold:.98,mode});
        const result=await reader.answer({text:'Is the first bell brass?',turn:1,sourceId:source.id});
        assert.equal(result.answer,'yes');
        const [span]=result.evidence;
        assert.equal(span.sourceId,source.id);
        assert.equal(span.text,text.slice(span.start,span.end));
    }
    assert.deepEqual(counts,[1,3]);
});

test('opposed mode checks clausal negation and rejects unsupported agreement',async()=>{
    const store=createReadingSource(),source=await store.set(text);
    const ask={text:'Is the first bell brass?',turn:1,sourceId:source.id};
    for(const [opposite,expected] of [[wrong,'yes'],[good,'unknown'],[neutral,'unknown']]){
        const model={classify:async(premises,claim)=>premises.map(()=>
            claim.startsWith('It is not the case that ')?opposite:good)};
        const reader=createGeneralPolarReader({readingSource:store,model,threshold:.98,mode:'opposed'});
        assert.equal((await reader.answer(ask)).answer,expected);
    }
});
