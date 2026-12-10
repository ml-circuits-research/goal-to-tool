import assert from 'node:assert/strict';
import test from 'node:test';
import {createPassageReaderV2} from './index.mjs';

const passage = {id:'archive',source:'Local archive',title:'Inspection notes',url:'#inspection',
    text:'The committee met at noon. Lin Park repaired the damaged pump seal with a wooden clamp. Then the office filed a report.'};
const request = {question:'What did Lin Park use to repair the damaged pump seal?',passages:[passage]};
const low = {status:'abstained',reason:'low-margin'};
const baseline = {answer:async ()=>low};
function span(input,answer) {
    const start = input.text.indexOf(answer);
    assert.ok(start>=0);
    return {status:'answered',answer,margin:11,evidence:{passageId:input.id,source:input.source,
        start,end:start+answer.length,text:answer}};
}

test('views corroborate identical original coordinates',async ()=>{
    const views = [];
    const focusedReader = {answer:async ({passages:[input]})=>{
        views.push(input.text);
        return span(input,'a wooden clamp');
    }};
    const adapted = createPassageReaderV2({reader:baseline,focusedReader});
    const result = await adapted.answer(request);
    assert.equal(views.length,2);
    assert.notEqual(views[0],views[1]);
    assert.equal(result.strategy,'corroborated-window');
    assert.deepEqual(result.evidence,{passageId:passage.id,source:passage.source,title:passage.title,url:passage.url,
        start:passage.text.indexOf('a wooden clamp'),end:passage.text.indexOf('a wooden clamp')+'a wooden clamp'.length,
        text:'a wooden clamp'});
});

test('different spans in the same source cannot rescue an abstention',async ()=>{
    let calls = 0;
    const focusedReader = {answer:async ({passages:[input]})=>span(input,calls++?'clamp':'a wooden clamp')};
    const adapted = createPassageReaderV2({reader:baseline,focusedReader});
    assert.deepEqual(await adapted.answer(request),low);
});

test('rescue policy preserves a source-verified baseline span without any focused calls',async ()=>{
    const expected = span(passage,'a wooden clamp');
    const adapted = createPassageReaderV2({reader:{answer:async ()=>expected},focusedReader:{
        answer:async ()=>assert.fail('unexpected focused work'),
    }});
    assert.equal(await adapted.answer(request),expected);
});
