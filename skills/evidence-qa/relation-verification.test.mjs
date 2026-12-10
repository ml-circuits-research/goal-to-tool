import test from 'node:test';
import assert from 'node:assert/strict';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {createReadingSource,evidenceTools,extractTool,searchTool} from './index.mjs';
import {verifyTool} from './ground.mjs';
import {checkPassageRelation} from './relation-verification.mjs';

const request = (concept, subject, label=concept)=>({
  text:'What is the '+label+' of '+subject+'?',
  sop:'@q semantic-goal.query concept='+JSON.stringify(concept)+' possessor='+JSON.stringify(subject),
  syntax:'@q syntax.clause form=interrogative modifier="what"'
});

function proposalFor(passage,answer,start=passage.text.indexOf(answer)) {
  assert.ok(start>=0);
  return {status:'answered',answer,confidence:.95,
    evidence:{passageId:passage.id,source:passage.source,start,end:start+answer.length,text:answer}};
}

async function execute({question,text,answer,sourceMode='selected',tool=verifyTool}) {
  const readingSource = createReadingSource();
  const passage = sourceMode==='selected' ? await readingSource.set(text) :
    {id:'source:example:lead',title:'Ravelin',url:'https://example.test/ravelin',text,source:'Study corpus'};
  const definitions = tool===verifyTool ? evidenceTools :
    [...evidenceTools,{...evidenceTools.find(row=>row.name===verifyTool),name:tool}];
  const session = createThinkingSession({definitions,context:{
    readingSource,
    passageSearch:()=>({search:async ()=>({passages:[passage],complete:true})}),
    passageQA:()=>({answer:async ()=>proposalFor(passage,answer)})
  }});
  return session.submitText(cognitiveRequest(tool,{...question,...(sourceMode==='selected'&&{sourceId:passage.id})}));
}

const opaqueText = 'Ravelin (officially called the Assembly of Ravelin) is a workshop. Its nickname is The Foundry.';

test('both sources reject a separately labelled official name as a nickname',async ()=>{
  for (const sourceMode of ['selected','retrieved']) {
    const result = await execute({question:request('nickname','Ravelin'),text:opaqueText,
      answer:'Assembly of Ravelin',sourceMode});
    assert.equal(result.status,'tool_stopped');
    assert.deepEqual(result.result.calls.map(call=>call.tool),[searchTool,extractTool,verifyTool]);
    assert.match(result.cnlText,/“official name”.*“nickname”/u);
    assert.equal(result.observation?.value?.answer,undefined);
  }
});

test('supported nickname preserves exact native citation and alias verifier contract',async ()=>{
  const question = request('nickname','Ravelin');
  const alias = 'knowledge.intent.verify-passage-answer';
  for (const tool of [verifyTool,alias]) {
    const result = await execute({question,text:opaqueText,answer:'The Foundry',tool});
    assert.equal(result.status,'solved');
    assert.deepEqual(result.result.calls.map(call=>call.tool),[searchTool,extractTool,tool]);
    const {answer,citations:[proof]} = result.observation.value;
    assert.equal(answer,'The Foundry');
    assert.equal(proof.text,opaqueText);
    assert.equal(opaqueText.slice(proof.start,proof.end),answer);
  }
});

test('exact positive official designation survives the same guard',async ()=>{
  const question = request('name','Ravelin','official name');
  question.sop = question.sop.replace(' possessor=', ' property="official" possessor=');
  const result = await execute({question,text:opaqueText,answer:'Assembly of Ravelin'});
  assert.equal(result.status,'solved');
  assert.equal(result.observation.value.answer,'Assembly of Ravelin');
});

test('adjacent labels cannot cross unrelated values and the family is not naming-specific',()=>{
  const passage = {id:'paper',source:'Study',text:'Glass Gardens was written by Nera Alba and edited by Mikel Ard.'};
  const question = request('author','Glass Gardens');
  assert.equal(checkPassageRelation(question,passage,proposalFor(passage,'Nera Alba').evidence).status,'supported');
  assert.equal(checkPassageRelation(question,passage,proposalFor(passage,'Mikel Ard').evidence).status,'different-relation');
  const partial = {id:'name',source:'Study',text:'The official name is Assembly of Ravelin.'};
  assert.equal(checkPassageRelation(request('nickname','Ravelin'),partial,proposalFor(partial,'Ravelin').evidence).status,'different-relation');
  const municipality = {id:'city',source:'Study',text:'The capital city is Copper Bay.'};
  assert.equal(checkPassageRelation(request('nickname','Ravelin'),municipality,
    proposalFor(municipality,'Copper Bay').evidence).status,'different-relation');
  const quote = {id:'record',source:'Study',text:'Its legal name is Vesper Circle. Its nickname is Night Ring.'};
  assert.equal(checkPassageRelation(request('nickname','Vesper'),quote,proposalFor(quote,'Night Ring').evidence).status,'supported');
});

test('contradictory or competing ownership is not promoted to an observed answer',async ()=>{
  const question = request('nickname','Ravelin');
  const wrongOwner = "Torus's nickname is The Foundry. Ravelin opens on Friday.";
  const wrong = await execute({question,text:wrongOwner,answer:'The Foundry'});
  assert.equal(wrong.status,'tool_stopped');
  assert.match(wrong.cnlText,/different subject/u);
  const text = 'The nickname is not The Foundry.';
  const denied = await execute({question,text,answer:'The Foundry'});
  assert.equal(denied.status,'tool_stopped');
  assert.match(denied.cnlText,/ambiguous/u);
  const ambiguous = request('nickname','Ravelin','official name');
  const mismatch = await execute({question:ambiguous,text:opaqueText,answer:'Assembly of Ravelin'});
  assert.equal(mismatch.status,'tool_stopped');
});

test('ordinary extraction has no added requirement for explicit relation syntax',async ()=>{
  const text = 'Ravelin opened in 1982 after the tiling project.';
  const question = request('open','Ravelin','opening date');
  const result = await execute({question,text,answer:'1982'});
  assert.equal(result.status,'solved');
});

test('the recorded nickname query rejects the official designation through the registered verifier',async ()=>{
  // Minimal excerpt from Simple English Wikipedia, snapshot 20231101.simple, article 27.
  // https://simple.wikipedia.org/w/index.php?curid=27&action=history (CC BY-SA)
  const text = 'Australia (officially called the Commonwealth of Australia) is a country.';
  const answer = 'Commonwealth of Australia';
  const requested = request('nickname','Australia');
  const rejected = await execute({question:requested,text,answer,sourceMode:'retrieved',
    tool:'knowledge.intent.verify-passage-answer'});
  assert.equal(rejected.status,'tool_stopped');
  assert.match(rejected.cnlText,/“official name”.*“nickname”/u);
  const official = request('name','Australia','official name');
  official.sop = official.sop.replace(' possessor=',' property="official" possessor=');
  const verified = await execute({question:official,text,answer,sourceMode:'retrieved',
    tool:'knowledge.intent.verify-passage-answer'});
  assert.equal(verified.status,'solved');
  assert.equal(verified.observation.value.answer,answer);
});
