import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {factualTools} from '../factual/index.mjs';
import {createReadingSource,evidenceTools,groundPassageQuestion} from '../evidence-qa/index.mjs';
import {prepareReferenceIntents} from './reference.mjs';
import {selectedPassagePlan} from './supplied.mjs';

const source=await readFile(new URL('policy.sop',import.meta.url),'utf8');
const context=prepareReferenceIntents([...factualTools,...evidenceTools],source);
const text='What is the color of the flag?';
const sop='@q semantic-goal.query concept="color" possessor="flag"';
const syntax=['@w syntax.nominal head="What"\n@q syntax.clause form=interrogative verb="is" complement=$w subject=$a\n'+
'@a syntax.nominal dependent="the" head="color"\n@r syntax.relation marker="of" from=$a to=$e\n@e syntax.nominal dependent="the" head="flag"'];
const story='The flag is green. The flag flies above North Hall.';

test('same native goal selects focused span only after a verified first extraction miss',async()=>{
    const readingSource=createReadingSource();
    const selected=await readingSource.set(story);
    const out={status:'answered',answer:'green',confidence:0.9,
        evidence:{passageId:selected.id,start:12,end:17}};
    for(const shouldMiss of [false,true]){
        const passageQA=async()=>({
            async answer(){return shouldMiss ? {status:'abstained',reason:'low-margin'} : out;},
            async focusAnswer(){if(!shouldMiss) throw Error('Unexpected focus');return out;},
        });
        const session=createThinkingSession({...context,context:{readingSource,passageQA}});
        const plan=selectedPassagePlan(groundPassageQuestion(sop,{text,syntax,sourceId:selected.id}),selected.id);
        const response=await session.submitText(plan.requestText);
        assert.equal(response.status,'solved',response.result?.detail);
        assert.equal(response.observation.value.answer,'green');
        assert.deepEqual(response.result.calls.map(call=>call.handler),[
            'knowledge.search-passages','knowledge.extract-selected-passage',
            ...(shouldMiss?['knowledge.focus-selected-passage']:[]),'knowledge.verify-selected-passage']);
        if(shouldMiss)assert.equal(response.result.facts.find(fact=>fact.tool==='knowledge.extract-selected-passage').status,'not-found');
    }
});

test('a stale source or invalid first extraction does not permit focus',async()=>{
    for(const stale of [false,true]){
        const readingSource=createReadingSource(), selected=await readingSource.set(story);
        const plan=selectedPassagePlan(groundPassageQuestion(sop,{text,syntax,sourceId:selected.id}),selected.id);
        if(stale)await readingSource.set('An unrelated passage replaces the flag.');
        const session=createThinkingSession({...context,context:{readingSource,passageQA:async()=>({
            async answer(){return {status:'reader-error'};},async focusAnswer(){throw Error('Unexpected focus');},
        })}});
        const response=await session.submitText(plan.requestText);
        assert.notEqual(response.status,'solved');
        assert.ok(!response.result.calls.some(call=>call.handler==='knowledge.focus-selected-passage'));
    }
});
