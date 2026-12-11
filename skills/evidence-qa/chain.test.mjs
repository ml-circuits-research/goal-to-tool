import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {
  evidenceTools,
  groundPassageQuestion,
  searchTool,
  extractTool
} from './index.mjs';
import {publicQuestion, verifyTool} from './ground.mjs';
const question = 'who painted the night watch';
const info =
  '@g semantic-goal.info concept="paint" tense=past agent=asked theme=$t\n@t semantic-goal.query concept="watch" property="night"';
const syntax =
  '@who syntax.nominal head="who"\n@c syntax.clause form=nonfinite verb="painted" subject=$who complement=$t\n@t syntax.nominal dependent="the" dependent="night" head="watch"';
const input = {text: question, syntax, sop: info};
const passage = {
  id: 'wiki:77',
  title: 'The Night Watch',
  text: 'Rembrandt painted The Night Watch in 1642.',
  url: 'https://example.org/77',
  source: 'Example encyclopedia'
};
const prediction = {
  status: 'answered',
  answer: 'Rembrandt',
  confidence: 0.92,
  evidence: {passageId: passage.id, start: 0, end: 9}
};
const plan = groundPassageQuestion(info, {syntax: [syntax], text: question});
async function run(candidate) {
  const session = createThinkingSession({
    definitions: evidenceTools,
    context: {
      passageSearch: async () => ({
        search: async () => ({passages: [passage], complete: true})
      }),
      passageQA: async () => ({answer: async () => candidate})
    }
  });
  return session.submit({requestText: plan.requestText});
}
test('public question recovery requires the open semantic slot and linked interrogative syntax', () => {
  assert.ok(plan.evidence.recoveredQuestion);
  assert.equal(
    publicQuestion({...input, syntax: '@a syntax.nominal head="who"'}),
    null
  );
  assert.equal(
    publicQuestion({
      ...input,
      sop: info.replace('agent=asked', 'agent="Goya"')
    }),
    null
  );
  assert.equal(publicQuestion({...input, text: 'Who painted my watch?'}), null);
});
test('symbolic replanning satisfies the search and extraction prerequisites and verifies the retrieved span', async () => {
  const response = await run(prediction);
  assert.equal(response.status, 'solved', response.cnlText);
  assert.equal(response.cnlText, prediction.answer);
  assert.deepEqual(
    response.result.calls.map((c) => c.handler),
    [searchTool, extractTool, verifyTool]
  );
  const [citation] = response.observation.value.citations;
  assert.equal(
    citation.text.slice(citation.start, citation.end),
    response.cnlText
  );
});
test('a plausible answer with incorrect source offsets cannot satisfy the goal', async () => {
  const response = await run({
    ...prediction,
    evidence: {...prediction.evidence, start: 1}
  });
  assert.notEqual(response.status, 'solved');
  assert.equal(response.result.calls.at(-1).handler, verifyTool);
});
test('an abstaining reader stops the plan before verification', async () => {
  const response = await run({status: 'abstained'});
  assert.notEqual(response.status, 'solved');
  assert.deepEqual(
    response.result.calls.map((c) => c.handler),
    [searchTool, extractTool]
  );
});

test('a passage about a different named entity cannot enter extraction', async () => {
  const request = groundPassageQuestion(
    '@g semantic-goal.query concept="write" agent=asked theme=$t\n@t semantic-goal.query name="Aurelia" name="Bay"',
    {
      text: 'Who wrote Aurelia Bay?',
      syntax: [syntax]
    }
  );
  const session = createThinkingSession({
    definitions: evidenceTools,
    context: {
      passageSearch: async () => ({
        search: async () => ({passages: [passage], complete: true})
      })
    }
  });
  const response = await session.submit({requestText: request.requestText});
  assert.equal(response.status, 'tool_stopped');
  assert.deepEqual(
    response.result.calls.map((c) => c.handler),
    [searchTool]
  );
});

test('prepositional interrogatives need a linked interrogative slot in supplied-passage mode', () => {
  const sourceId='user-passage:sha256:'+'c'.repeat(64);
  const input={sourceId,text:'During which season did the crew visit?',
    sop:'@g semantic-goal.query concept="visit" tense=past time="season"',
    syntax:'@c syntax.clause form=interrogative auxiliary="did" verb="visit"\n@r syntax.relation marker="During" from=$c to=$season\n@season syntax.nominal dependent="which" head="season"'};
  assert.equal(publicQuestion(input)?.sourceId,sourceId);
  assert.equal(publicQuestion({...input, syntax:input.syntax.replace('from=$c','from=$other')}),null);
  assert.equal(publicQuestion({...input, sourceId:undefined}),null);
});

test('passage verification preserves an explicit year target and requires the recorded date and subject',async()=>{
  const sop='@q semantic-goal.query concept="die" tense=past agent=$owner time=$year\n'+
    '@owner semantic-goal.query name="Nola" name="Mercer"\n'+
    '@year semantic-goal.query concept="year" identity=asked';
  const query={sop,text:'In which year did Nola Mercer die?',syntax:''};
  const frame=publicQuestion(query);
  assert.equal(frame.typedProperty.requestedRole,'year');
  assert.deepEqual(frame.typedProperty.evidence.requestedTarget.reference,{$ref:'year'});
  assert.equal(publicQuestion({...query,sop:sop.replace('concept="year"','concept="month"')}),null);
  assert.equal(publicQuestion({...query,sop:sop+' time=1880'}),null);
  const tool=evidenceTools.find(row=>row.name===verifyTool);
  const context=text=>{
    const record={id:'authored-date',title:'Nola Mercer',text,url:'https://example.test/date',source:'Authored local evidence'};
    const answer='18 October 1894', start=text.indexOf(answer);
    return {evidence:{retrieval:{passages:[record]},proposal:{passageId:record.id,answer,start,end:start+answer.length,confidence:1}}};
  };
  const request=groundPassageQuestion(sop,{text:query.text,syntax:['']});
  assert.equal(request.evidence.originalSemanticGoal,sop);
  // Exercise the public tool return via the native session's usual dependencies.
  const session=createThinkingSession({definitions:evidenceTools,context:{
    passageSearch:async()=>({search:async()=>({passages:context('Nola Mercer died on 18 October 1894.').evidence.retrieval.passages,complete:true})}),
    passageQA:async()=>({answer:async()=>{
      const {answer,confidence,...evidence}=context('Nola Mercer died on 18 October 1894.').evidence.proposal;
      return {status:'answered',answer,confidence,evidence};
    }})
  }});
  assert.ok(tool);
  const accepted=await session.submit({requestText:request.requestText});
  assert.equal(accepted.status,'solved',accepted.cnlText);
  assert.equal(accepted.observation.value.answer,'1894');
  assert.equal(accepted.observation.value.citations[0].text,'Nola Mercer died on 18 October 1894.');
  assert.deepEqual(accepted.observation.value.requestedTarget.reference,{$ref:'year'});
});
