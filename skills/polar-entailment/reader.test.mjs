import test from 'node:test';
import assert from 'node:assert/strict';
import {convertPolar,sourceWindows} from './language.mjs';
import {createPolarEntailment,createReadingSource} from './index.mjs';

const text='A bell rings in the western tower. The bell is made of bronze. The old log says the bell is not made of bronze.';
const yes={entailment:.985,neutral:.01,contradiction:.005};
const no={entailment:.005,neutral:.01,contradiction:.985};

test('inversion retains the words of one affirmative question and literal source offsets',()=>{
    const frame=convertPolar('Does the bell ring in the western tower?',{story:text});
    assert.deepEqual(frame,{subject:'The bell',proposition:'The bell does ring in the western tower.',method:'source-anchor'});
    for(const span of sourceWindows({id:'selected',text},frame))
        assert.equal(text.slice(span.start,span.end),span.text);
    assert.equal(convertPolar('Does the bell ring; close the tower?',{story:text}),null);
    assert.equal(convertPolar('Does the bell not ring?',{story:text}),null);
    assert.equal(convertPolar('Does it ring?',{story:text}),null);
});

test('scope and turn order bind the prior supported subject',async()=>{
    const store=createReadingSource(),first=await store.set(text);
    const model={classify:async premises=>premises.map(()=>yes)};
    const reader=createPolarEntailment({readingSource:store,model,threshold:.98});
    assert.equal((await reader.answer({text:'Is the bell made of bronze?',sourceId:first.id,turn:1})).answer,'yes');
    assert.equal((await reader.answer({text:'Does it ring in the tower?',sourceId:first.id,turn:2})).method,
        'prior-verified-subject');
    assert.equal((await reader.answer({text:'Does it ring in the tower?',sourceId:first.id,turn:4})).answer,'unknown');
    const next=await store.set('A clock chimes in the hall.');
    assert.equal((await reader.answer({text:'Does it ring in the tower?',sourceId:next.id,turn:5})).answer,'unknown');
    assert.equal((await reader.answer({text:'Is the bell made of bronze?',sourceId:first.id,turn:6})).answer,'unknown');
});

test('competing polarity abstains and stale asynchronous evidence cannot establish a referent',async()=>{
    const store=createReadingSource(),first=await store.set(text);
    const model={classify:async premises=>premises.map(premise=>premise.includes('not made')?no:yes)};
    const reader=createPolarEntailment({readingSource:store,model,threshold:.98});
    assert.equal((await reader.answer({text:'Is the bell made of bronze?',sourceId:first.id,turn:1})).reason,
        'competing-evidence');
    let resume;
    const delayed={classify:premises=>new Promise(resolve=>{resume=()=>resolve(premises.map(()=>yes));})};
    const inFlight=createPolarEntailment({readingSource:store,model:delayed,threshold:.98});
    const pending=inFlight.answer({text:'Is the bell made of bronze?',sourceId:first.id,turn:2});
    await store.set('A lamp hangs above a doorway.');
    resume();
    assert.equal((await pending).reason,'stale-reading-source');
});
