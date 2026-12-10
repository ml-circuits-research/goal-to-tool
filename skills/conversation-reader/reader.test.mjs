import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createConversationReader,createReadingSource,loadConversationReaderZip} from './index.mjs';

const binary=readFileSync(new URL('./conversation-reader.zip',import.meta.url));
const fixture='The Amber panel is composed of glass. The Amber panel is not made of steel. The Indigo panel is built from steel.';

test('portable learned reader returns yes and explicit no with exact scoped source offsets',async()=>{
  const model=await loadConversationReaderZip(new Blob([binary]));
  assert.equal(model.parameters,24806);
  assert.equal(model.threshold,.7);
  const source=createReadingSource(), selected=await source.set(fixture);
  const reader=createConversationReader({readingSource:source,model});
  const one=reader.answer({text:'Is the Amber panel made of glass?',turn:1,sourceId:selected.id});
  const two=reader.answer({text:'Is it made of steel?',turn:2,sourceId:selected.id});
  assert.deepEqual([one.answer,two.answer],['yes','no']);
  for(const item of [one,two]){
    const citation=item.evidence[0];
    assert.equal(citation.sourceId,selected.id);
    assert.equal(citation.text,fixture.slice(citation.start,citation.end));
    assert.match(citation.text,/Amber panel/u);
  }
  const three=reader.answer({text:'Is the Indigo panel made of steel?',turn:3,sourceId:selected.id});
  assert.equal(three.answer,'yes');
  assert.equal(three.resolvedSubject,'indigo panel');
  assert.equal(reader.answer({text:'Is it made of glass?',turn:4,sourceId:selected.id}).answer,'unknown');
});

test('opposite polarity at the same anchors forces unknown before a confident model can choose a clause',async()=>{
  const source=createReadingSource();
  const selected=await source.set('Cedar tool lies in Quarry room. Cedar tool is not found within Quarry room.');
  let scored=0;
  const reader=createConversationReader({readingSource:source,scorer:()=>{scored++;return 1;}});
  const response=reader.answer({text:'Is Cedar tool in Quarry room?',turn:1,sourceId:selected.id});
  assert.equal(response.reason,'competing-evidence');
  assert.equal(response.answer,'unknown');
  assert.deepEqual(response.evidence,[]);
  assert.equal(scored,0);
});

test('unrelated, swapped, superseded and missing evidence do not establish a polarity',async()=>{
  const source=createReadingSource();
  const passage=await source.set('Bronze cage is named after Granite Hall. Amber box contains Violet blade.');
  const model=await loadConversationReaderZip(binary);
  const reader=createConversationReader({readingSource:source,model});
  assert.equal(reader.answer({text:'Is Bronze cage made of Granite Hall?',turn:1,sourceId:passage.id}).answer,'unknown');
  assert.equal(reader.answer({text:'Does Violet blade contain Amber box?',turn:2,sourceId:passage.id}).answer,'unknown');
  assert.equal(reader.answer({text:'Does Amber box contain Violet blade?',turn:3,sourceId:passage.id}).answer,'yes');
  await source.set(passage.text);
  assert.equal(reader.answer({text:'Does it contain Violet blade?',turn:4,sourceId:passage.id}).reason,
    'missing-verified-antecedent');
  assert.equal(reader.answer({text:'Does Amber box contain Violet blade?',turn:5,sourceId:'other'}).reason,'no-selected-source');
  assert.equal(reader.answer({text:'Does Amber box contain Violet blade? Move it.',turn:6,sourceId:passage.id}).reason,
    'unsupported-question');
});
