import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {createReadingSource, evidenceTools, groundPassageQuestion} from '../evidence-qa/index.mjs';
import {createPassageFollowup} from './index.mjs';

const first = 'Who founded the Dawn Beacon Club?';
const firstSop = '@g semantic-goal.query concept="found" tense=past agent=asked theme=$club\n@club semantic-goal.query name="Dawn" name="Beacon" name="Club"';
const firstSyntax = '@a syntax.clause form=interrogative verb="founded" subject=$who complement=$club\n@who syntax.nominal head="Who"\n@club syntax.nominal dependent="the" dependent="Dawn" dependent="Beacon" head="Club"';
const question = 'When was she born?';
const syntax = '@a syntax.clause form=interrogative auxiliary="was" verb="born" modifier="When" subject=$she\n@she syntax.nominal head="she"';
const goal = '@g semantic-goal.query concept="bear" tense=past theme=$p time=asked\n@p semantic-goal.query quantity=1 animacy=human gender=female';
const passageText = 'Yara Stone founded the Dawn Beacon Club. Yara Stone was born in 1963. Elise Green was born in 1963.';

async function fixture(text = passageText, {answerOther = false, selectionEligible = true} = {}) {
    const readingSource = createReadingSource();
    const passage = await readingSource.set(text);
    const followup = createPassageFollowup({readingSource});
    const seen = [];
    const chat = createThinkingSession({definitions:evidenceTools,context:{
        readingSource,
        passageQA:async()=>({answer:async ({question,passages})=>{
            seen.push(question);
            assert.equal(passages[0].id,passage.id);
            const answer = question === first ? 'Yara Stone' : '1963';
            const start = answerOther && question !== first ? text.lastIndexOf(answer) : text.indexOf(answer);
            if (start < 0) return {status:'abstained'};
            return {status:'answered',answer,confidence:0.9,evidence:{passageId:passage.id,start,end:start+answer.length}};
        }})
    }});
    const opening = groundPassageQuestion(firstSop,{text:first,syntax:[firstSyntax],sourceId:passage.id});
    const response = await chat.submit({requestText:opening.requestText});
    followup.observe({turn:1,plan:opening,response,selectionEligible});
    const options = {turn:2,text:question,syntax:[syntax],unread:[],sourceId:passage.id};
    return {readingSource,followup,chat,passage,opening,response,options,seen};
}

test('a scoped verified founder and explicit same-person fact ground a truthful continuation', async () => {
    const {followup,chat,options,seen} = await fixture();
    const plan = followup.ground(goal,options);
    assert.equal(plan.tool,'knowledge.verify-passage-answer');
    assert.equal(plan.evidence.resolvedText,'When was Yara Stone born?');
    assert.equal(plan.evidence.referent,'Yara Stone');
    const response = await chat.submit({requestText:plan.requestText});
    assert.equal(followup.validate({turn:2,plan,response}),true);
    assert.deepEqual(seen,[first,'When was Yara Stone born?']);
    assert.equal(response.observation.value.answer,'1963');
    assert.equal(followup.validate({turn:3,plan,response}),false);
});

test('a verified string at a different person’s source offset is insufficient', async () => {
    const {followup,chat,options} = await fixture(passageText,{answerOther:true});
    const plan = followup.ground(goal,options);
    assert.equal(plan.status,'grounded');
    const response = await chat.submit({requestText:plan.requestText});
    assert.equal(response.status,'solved');
    assert.equal(response.observation.value.answer,'1963');
    assert.equal(followup.validate({turn:2,plan,response}),false);
});

test('replacement, staleness and unverified observations clear the usable antecedent', async () => {
    const {readingSource,followup,response,opening,options} = await fixture();
    assert.equal(followup.ground(goal,{...options,turn:3}).status,'needs_input');
    await readingSource.set(passageText);
    assert.equal(followup.ground(goal,options).status,'needs_input');
    const edited = structuredClone(response);
    edited.result.traceText = '';
    followup.observe({turn:1,plan:opening,response:edited,selectionEligible:true});
    assert.equal(followup.ground(goal,options).status,'needs_input');
    const ineligible = await fixture(passageText,{selectionEligible:false});
    assert.equal(ineligible.followup.ground(goal,ineligible.options).status,'needs_input');
});

test('missing, ambiguous or multiple birth evidence and extra actions receive no read plan', async () => {
    const {followup,options} = await fixture();
    assert.equal(followup.ground(goal,{...options,text:question + ' Close the door.'}).status,'unmatched');
    assert.equal(followup.ground(goal,{...options,unread:['Close the door.']}).status,'unmatched');
    assert.equal(followup.ground(goal.replace('time=asked','location=asked'),options).status,'unmatched');
    for (const text of [
        'Yara Stone and Elise Green founded the Dawn Beacon Club. Yara Stone was born in 1963.',
        'Yara Stone founded the Dawn Beacon Club. Elise Green was born in 1963.',
        'Yara Stone founded the Dawn Beacon Club. Yara Stone was born in 1963. Yara Stone was born in 1962.',
        'Yara Stone founded the Dawn Beacon Club. Yara Stone was born in 1963. A letter says that Yara Stone was born in 1962.',
    ]) {
        const current = await fixture(text);
        assert.equal(current.followup.ground(goal,current.options).status,'needs_input');
    }
});

test('the reader’s copy of the organization can be repaired, a different name cannot', async () => {
    const {followup,options} = await fixture();
    const copied = goal.replace('quantity=1 animacy=human gender=female','name="Dawn" name="Beacon" name="Club"');
    assert.equal(followup.ground(copied,options).status,'grounded');
    assert.equal(followup.ground(copied.replace('Dawn','Other'),options).status,'needs_input');
});
