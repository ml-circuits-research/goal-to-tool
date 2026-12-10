import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {prepareReferenceIntents,readReferenceIntentResult,readReferenceIntentStop} from '../agenda-routing/reference.mjs';
import {evidenceTools} from '../evidence-qa/index.mjs';
import {createRememberedArticle,rememberedArticleTools} from './index.mjs';

const policy=await readFile(new URL('../agenda-routing/policy.sop',import.meta.url),'utf8');
const routing=await readFile(new URL('routing.sop',import.meta.url),'utf8');
const registry=prepareReferenceIntents([...evidenceTools,...rememberedArticleTools],policy+'\n'+routing);
const title='Canvas Bridge (film)', original='Canvas Bridge is a quiet film directed by Ada Rowe.';
const text='Who directed it?';
const syntax=['@s syntax.nominal head="Who"\n@c syntax.clause form=interrogative verb="directed" subject=$s complement=$o\n@o syntax.nominal head="it"'];
const sop='@g semantic-goal.query concept="direct" tense=past agent=asked theme=$r\n@r semantic-goal.query quantity=1 animacy=nonhuman';
const url='https://example.org/canvas';

function retain(stage,content=original,eligible=true,status='solved') {
    const tool='knowledge.lookup-topic-overview';
    stage.beginTurn(1);
    stage.observe({selectionEligible:eligible,turn:1,response:{status,result:{calls:[{handler:tool}]},observation:{
        tool,status:'ok',epistemic:'observed',complete:true,value:{title,citations:[{id:'canvas',title,url,source:'Fixture encyclopedia',
            text:content,start:0,end:content.length}]}
    }}});
    stage.beginTurn(2);
}
async function solve(content,answer) {
    const rememberedArticle=createRememberedArticle();
    retain(rememberedArticle,content);
    const session=createThinkingSession({...registry,context:{
        rememberedArticle,
        passageSearch:async()=>assert.fail('An independent search must not replace the retained article'),
        passageQA:async()=>({async answer({question,passages}) {
            assert.equal(question,'Who directed Canvas Bridge?');
            assert.deepEqual(passages.map(row=>row.id),['canvas']);
            const start=content.indexOf(answer);
            return {status:'answered',confidence:0.9,answer,evidence:{passageId:'canvas',start,end:start+answer.length}};
        }})
    }});
    const plan=rememberedArticle.ground(sop,{text,syntax});
    return session.submitText(plan.requestText);
}
test('the native agenda retrieves the confirmed article and verifies the fresh answer',async()=>{
    const result=await solve(original,'Ada Rowe');
    assert.deepEqual(result.result.calls.map(call=>call.handler),rememberedArticleTools.map(tool=>tool.name));
    const observation=readReferenceIntentResult(result);
    assert.equal(observation.value.answer,'Ada Rowe');
    assert.equal(observation.value.citations[0].url,url);
    const {text:source,start,end}=observation.value.citations[0];
    assert.equal(source.slice(start,end),'Ada Rowe');
});
test('an answer span attributed to another subject or relation never becomes a verified answer',async()=>{
    for (const source of ['Canvas Bridge is a film. Blue Horizon was directed by Ada Rowe.',
        'Canvas Bridge was produced by Ada Rowe.']) {
        const result=await solve(source,'Ada Rowe');
        assert.equal(readReferenceIntentResult(result),null);
        assert.match(readReferenceIntentStop(result).summary,/did not verify/u);
    }
});
test('the retained subject only binds the next eligible question and rejects mismatched identities',()=>{
    const stage=createRememberedArticle();
    assert.equal(stage.ground(sop,{text,syntax}),null);
    retain(stage,original,false);
    assert.equal(stage.ground(sop,{text,syntax}),null);
    retain(stage,original,true,'tool_stopped');
    assert.equal(stage.ground(sop,{text,syntax}),null);
    retain(stage);
    const grounded=name=>sop.split('\n')[0]+'\n@r semantic-goal.query '+name.split(' ').map(part=>'name='+JSON.stringify(part)).join(' ');
    assert.ok(stage.ground(grounded('Canvas Bridge'),{text,syntax}));
    assert.equal(stage.ground(grounded('Blue Horizon'),{text,syntax}),null);
    assert.equal(stage.ground(grounded('Canvas Bridge'),{text:'Who directed Canvas Bridge?',syntax}),null);
    assert.equal(stage.ground(sop,{text:'Who did not direct it?',syntax}),null);
    assert.equal(stage.resolve('forged'),undefined);
    stage.beginTurn(3);
    assert.equal(stage.ground(sop,{text,syntax}),null);
});
