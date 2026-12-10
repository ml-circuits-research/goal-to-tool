import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {
  createReadingSource,
  evidenceTools,
  extractTool,
  groundPassageQuestion,
  maxReadingSourceLength,
  searchTool
} from './index.mjs';
import {verifyTool} from './ground.mjs';

const text = 'Where did she leave the painted compass?';
const sop = '@g semantic-goal.query concept="leave" tense=past agent=$person theme=$item location=asked\n@person semantic-goal.query quantity=1 animacy=human gender=female\n@item semantic-goal.query concept="compass" property="painted"';
const syntax = ['@g syntax.clause form=finite verb="leave" modifier="Where" subject=$s complement=$t\n@s syntax.nominal head="she"\n@t syntax.nominal head="compass" dependent="painted"'];
const reading = '🎨 Mina took the painted compass ashore before supper. She left it in Cedar Cove.';
const answer = 'Cedar Cove';
const planFor = sourceId => groundPassageQuestion(sop, {text, syntax, sourceId});
const attemptNames = response => response.result.calls.map(call => call.handler);

function host(readingSource, answerReading) {
  let externalCalls = 0, readerCalls = 0;
  const session = createThinkingSession({
    definitions: evidenceTools,
    context: {
      readingSource,
      passageSearch: async () => {
        externalCalls++;
        throw Error('An explicitly scoped question cannot use the encyclopedia');
      },
      passageQA: async () => ({answer: query => {
        readerCalls++;
        return answerReading(query);
      }})
    }
  });
  return {
    async submit(plan) {
      const response = await session.submit({requestText: plan.requestText});
      assert.equal(externalCalls, 0);
      return response;
    },
    readerCalls: () => readerCalls
  };
}

function proposal({passages}) {
  const [passage] = passages;
  const start = passage.text.indexOf(answer);
  return {
    status: 'answered',
    answer,
    confidence: 0.94,
    evidence: {passageId: passage.id, start, end: start + answer.length}
  };
}

test('reading selection is immutable, local to a session, and race-safe', async () => {
  const source = createReadingSource();
  const first = await source.set(reading);
  assert.equal(first.id, 'user-passage:sha256:' + createHash('sha256').update(reading).digest('hex'));
  assert.ok(Object.isFrozen(first));
  assert.equal(source.current(), first);
  assert.equal(source.get(first.id), first);
  assert.equal(createReadingSource().get(first.id), null);
  await assert.rejects(source.set('x'.repeat(maxReadingSourceLength + 1)));
  await assert.rejects(source.set('\uD800'));
  assert.equal(source.current(), first);
  const pending = source.set('The first change.');
  const later = source.set('The latest change.');
  assert.equal(await pending, null);
  assert.equal(source.get(first.id), null);
  const next = await later;
  assert.equal(next.title, first.title);
  assert.notEqual(next.id, first.id);
  assert.equal(source.current(), next);
  const cancelled = source.set('This selection will be cancelled.');
  source.clear();
  assert.equal(await cancelled, null);
  assert.equal(source.current(), null);
  assert.equal(source.get(next.id), null);
});

test('referential factual question is read only against its active source and verifies literal UTF-16 span', async () => {
  const source = createReadingSource();
  const selected = await source.set(reading);
  assert.equal(planFor(undefined).status, 'unmatched');
  assert.equal(planFor('user-passage:sha256:injected').status, 'unmatched');
  assert.equal(groundPassageQuestion(sop, {text: 'Where should I leave it?', syntax, sourceId: selected.id}).status, 'unmatched');
  assert.equal(groundPassageQuestion(sop, {text: 'Where did she leave it? Rewrite the passage.', syntax, sourceId: selected.id}).status, 'unmatched');
  const plan = planFor(selected.id);
  assert.equal(plan.status, 'grounded');
  assert.equal(plan.evidence.sourceId, selected.id);
  const local = host(source, request => {
    assert.equal(request.question, text);
    assert.deepEqual(request.passages, [selected]);
    return proposal(request);
  });
  const response = await local.submit(plan);
  assert.equal(response.status, 'solved', response.cnlText);
  assert.deepEqual(attemptNames(response), [searchTool, extractTool, verifyTool]);
  const [citation] = response.observation.value.citations;
  assert.equal(citation.id, selected.id);
  assert.equal(citation.sourceType, 'user');
  assert.equal(citation.title, 'Your passage');
  assert.equal(citation.url, '#reading-source');
  assert.equal(citation.text, reading);
  assert.equal(citation.text.slice(citation.start, citation.end), answer);
  assert.equal(local.readerCalls(), 1);
});

test('stale, absent, and forged source IDs never fall through to outside retrieval', async () => {
  const source = createReadingSource();
  const original = await source.set(reading);
  const updated = await source.set('Mina left the painted compass in Granite Harbor.');
  const local = host(source, proposal);
  const oldPlan = planFor(original.id);
  const missing = await local.submit(oldPlan);
  assert.equal(missing.status, 'tool_stopped');
  assert.deepEqual(attemptNames(missing), [searchTool]);
  const unknown = await local.submit(planFor('user-passage:sha256:' + 'a'.repeat(64)));
  assert.deepEqual(attemptNames(unknown), [searchTool]);
  const forged = await host({get: () => original}, proposal).submit(oldPlan);
  assert.deepEqual(attemptNames(forged), [searchTool]);
  source.clear();
  const cleared = await local.submit(planFor(updated.id));
  assert.deepEqual(attemptNames(cleared), [searchTool]);
  assert.equal(local.readerCalls(), 0);
});

test('abstention, replacement during inference, and a mismatched span produce no citation', async () => {
  const source = createReadingSource();
  const selected = await source.set(reading);
  const plan = planFor(selected.id);
  const noAnswer = await host(source, () => ({status: 'abstained'})).submit(plan);
  assert.deepEqual(attemptNames(noAnswer), [searchTool, extractTool]);
  assert.notEqual(noAnswer.status, 'solved');
  const invalid = await host(source, request => {
    const prediction = proposal(request);
    prediction.evidence.passageId = 'wiki:other';
    return prediction;
  }).submit(plan);
  assert.deepEqual(attemptNames(invalid), [searchTool, extractTool, verifyTool]);
  assert.notEqual(invalid.status, 'solved');
  const replaced = await host(source, async request => {
    await source.set('The compass was never found.');
    return proposal(request);
  }).submit(plan);
  assert.deepEqual(attemptNames(replaced), [searchTool, extractTool]);
  assert.notEqual(replaced.status, 'solved');
});
