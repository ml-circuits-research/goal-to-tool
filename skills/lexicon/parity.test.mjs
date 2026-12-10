import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {groundDefinition, loadLexiconZip, lexicalTools} from './index.mjs';

test('lexical frames require agreement on the entire phrase and a single positive request', () => {
  const sop = '@g semantic-goal.query concept="bank" property="river"';
  assert.equal(
    groundDefinition(sop, {text: 'What is a river bank?'}).status,
    'grounded'
  );
  assert.equal(
    groundDefinition(sop, {text: 'What is a bank?'}).status,
    'unmatched'
  );
  assert.equal(
    groundDefinition(
      '@g semantic-goal.query concept="king" possessor="Spain"',
      {text: 'What is a king?'}
    ).status,
    'unmatched'
  );
  assert.equal(
    groundDefinition(
      '@g semantic-goal.task concept="define" agent=assistant theme="compass"',
      {text: 'Do not define compass.'}
    ).status,
    'unmatched'
  );
});
test('verified definitions carry original SOP world sense IDs and handle ambiguous or absent words', async () => {
  const book = await loadLexiconZip(
    await readFile(new URL('lexicon.zip', import.meta.url))
  );
  const options = {lexicon: async () => book};
  const tool = lexicalTools[0];
  const hit = await tool.run({word: 'compass', partOfSpeech: 'noun'}, options);
  assert.equal(hit.status, 'ok');
  assert.ok(hit.value.senses.length && hit.value.senses.length <= 3);
  assert.ok(
    hit.evidence.every(
      (s) =>
        s.id.startsWith('k.words.compass.') && s.source === book.metadata.source
    )
  );
  const miss = await tool.run({word: 'inexistentword'}, options);
  assert.equal(miss.status, 'not-found');
  assert.equal(miss.complete, false);
});
