import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReadingSource} from '../evidence-qa/reading-source.mjs';
import {proposeDialogueEvidence,sourceRankInputs,temporalIndices} from './index.mjs';
import model from './weights.mjs';
import {createDialogueEvidenceTool,dialogueEvidenceTool} from './tool.mjs';

const text='The archive opened in 1936. 📚 Mira attached the receipt to the lid. A brass key had been left in the cabinet.';
const question='Where was the key left?';

test('proposal preserves original UTF-16 spans and source identity',()=>{
  const rows=proposeDialogueEvidence({question,text,sourceId:'source',weights:model.full,limit:3,
    priorQuestions:['Who attached the receipt?']});
  assert.equal(rows.length,3);
  for(const row of rows){
    assert.equal(row.sourceId,'source');
    assert.equal(text.slice(row.start,row.end),row.text);
    assert.ok(Number.isFinite(row.score));
  }
  assert.ok(rows.every((row,index)=>index===0 || rows[index-1].score>=row.score));
  assert.deepEqual(proposeDialogueEvidence({question,text,sourceId:'source',limit:1000,weights:model.full}),[]);
  assert.ok(temporalIndices.every(index=>model.noTemporal[index]===0));
});

test('prior lexical retrieval changes evidence features without an answer dependency', ()=>{
  const first=sourceRankInputs({text,question,priorQuestions:['When did the archive open?']});
  const later=sourceRankInputs({text,question,priorQuestions:['Who attached the receipt to the lid?']});
  assert.deepEqual(first.map(row=>row.lexical),later.map(row=>row.lexical));
  assert.notDeepEqual(first.map(row=>row.proximity),later.map(row=>row.proximity));
});

test('native proposal is scoped to the active source and has candidate epistemic status',async ()=>{
  const readingSource=createReadingSource();
  const active=await readingSource.set(text);
  const context={readingSource, priorUserQuestions:id=>{
    assert.equal(id,active.id);
    return ['Who attached the receipt to the lid?'];
  }};
  const output=await dialogueEvidenceTool.run({question,sourceId:active.id},context);
  assert.equal(output.status,'ok');
  assert.equal(output.epistemic,'candidate');
  assert.ok(output.value.candidates.length>0);
  assert.equal(output.value.answer,undefined);
  assert.equal(output.value.polarity,undefined);
  assert.ok(output.evidence.every(row=>row.id===active.id));
  await readingSource.set('The selected passage changed.');
  const stale=await dialogueEvidenceTool.run({question,sourceId:active.id},context);
  assert.equal(stale.status,'not-found');
});

test('the optional lexical fallback does not return evidence from a changed source', async()=>{
  const readingSource=createReadingSource();
  const active=await readingSource.set(text);
  const response=await createDialogueEvidenceTool({strategy:'lexical'}).run({question,sourceId:active.id},{
    readingSource,async priorUserQuestions(){
      await readingSource.set('A different source was selected.');
      return ['Where is the wrong source?'];
    }
  });
  assert.equal(response.status,'not-found');
  assert.throws(()=>createDialogueEvidenceTool({strategy:'unknown'}),RangeError);
});

test('the lexical evidence proposal dispatches through the native thinking session', async()=>{
  const {createThinkingSession}=await import('../../lib/thinking-session.mjs');
  const {cognitiveRequest}=await import('../../tools/default/catalog.mjs');
  const readingSource=createReadingSource();
  const active=await readingSource.set(text);
  const session=createThinkingSession({definitions:[dialogueEvidenceTool],context:{readingSource,
    priorUserQuestions:()=>['Who attached the receipt?']}});
  const requestText=cognitiveRequest(dialogueEvidenceTool.name,{sourceId:active.id,question});
  const response=await session.submit({requestText});
  assert.equal(response.status,'solved');
  assert.equal(response.observation.epistemic,'candidate');
  assert.equal(response.observation.value.sourceId,active.id);
  assert.ok(response.observation.value.candidates.length);
  assert.equal(response.observation.value.answer,undefined);
});
