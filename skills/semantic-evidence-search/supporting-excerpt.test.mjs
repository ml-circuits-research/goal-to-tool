import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {prepareReferenceIntents,readReferenceIntentResult} from '../agenda-routing/reference.mjs';
import {createReadingSource,evidenceTools} from '../evidence-qa/index.mjs';
import {propose} from './supporting-excerpt.mjs';
import {groundSupportingExcerpt,supportingExcerptTools} from './supporting-excerpt-tool.mjs';

const paragraph='Lina carried the sealed lantern to the village square. The rain fell in the afternoon.';
const sentence='Lina carried the sealed lantern to the village square.';
const priorGoal='@g semantic-goal.info concept="carry" agent="Lina" theme="lantern"';
const question={text:'Did Lina carry the lantern?',
    sop:'@g semantic-goal.query concept="carry" polarity=asked agent="Lina" theme="lantern"'};
const assertions=[{start:0,end:sentence.length,text:sentence,goals:[priorGoal]},
    {start:sentence.length+1,end:paragraph.length,text:paragraph.slice(sentence.length+1),
        goals:['@g semantic-goal.info concept="fall" theme="rain"']}];
const agenda=await readFile(new URL('../agenda-routing/policy.sop',import.meta.url),'utf8');
const route=await readFile(new URL('supporting-excerpt-intent.sop',import.meta.url),'utf8');

test('a native evidence read binds a quote to the selected source and retains candidate status',async()=>{
    const readingSource=createReadingSource(), source=await readingSource.set(paragraph);
    const registered=prepareReferenceIntents([...evidenceTools,...supportingExcerptTools],agenda+'\n'+route);
    const session=createThinkingSession({...registered,context:{readingSource,
        semanticEvidenceContext:async()=>({assertions,turn:1,priorReceipts:[]})}});
    const requestText=groundSupportingExcerpt(question,source.id);
    const response=await session.submit({requestText});
    assert.deepEqual(response.result.calls.map(call=>call.handler),supportingExcerptTools.map(tool=>tool.name));
    const observation=readReferenceIntentResult(response);
    assert.equal(observation.epistemic,'candidate');
    assert.equal(observation.value.disposition,'supporting-excerpt');
    const citation=observation.value.citations[0];
    assert.equal(citation.text.slice(citation.start,citation.end),sentence);
    assert.equal(citation.id,source.id);
    await readingSource.set('A different selected passage.');
    const stale=await session.submit({requestText});
    assert.equal(readReferenceIntentResult(stale),null);
});

test('the frozen gate declines common anchors, a near tie, and a mismatched source range',()=>{
    const source={id:'selected',text:paragraph};
    const first={start:0,end:sentence.length,score:.9,components:{semantic:.4},signal:'matched'};
    const tied={status:'ranked',candidates:[first,{score:.83}]};
    assert.equal(propose(source,assertions,question.sop,tied),null);
    const clear={status:'ranked',candidates:[first,{score:.70}]};
    const frequent=[assertions[0],{...assertions[1],goals:[priorGoal]}];
    assert.equal(propose(source,frequent,question.sop,clear),null);
    assert.equal(propose({...source,text:paragraph.replace('Lina','Mira')},assertions,question.sop,clear),null);
    assert.deepEqual(propose(source,assertions,question.sop,clear).anchors,['carry','lina','lantern']);
});
