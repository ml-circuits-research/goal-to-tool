import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runDialogueHistoryDemo, loadDialogueHistoryInputs } from '../scripts/dialogue-history-demo.mjs';
import { createHistoryExample } from '../examples/dialogue-history/register.mjs';
import { parseNativeFacts } from '../lib/native-facts.mjs';

test('declared history tools retrieve older accepted counts and current counts without replaying old tasks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sop-dialogue-history-'));
  try {
    const { cases } = await runDialogueHistoryDemo(directory);
    const [counts, requests, rejected] = cases;
    assert.deepEqual(counts.responses.map(row => row.status), ['solved','solved','solved','solved']);
    const liveFirst = counts.responses[0].result.facts.find(fact => fact.concept === 'count-report');
    const liveSecond = counts.responses[1].result.facts.find(fact => fact.concept === 'count-report');
    assert.equal(liveFirst.total, 3);
    assert.equal(liveSecond.total, 4);
    assert.deepEqual(counts.responses[1].result.calls.map(call => call.tool), ['words.count','answer.count'], 'A new task runs after correction instead of being satisfied by its old receipt');
    const past = counts.responses[2].result.facts.find(fact => fact.concept === 'historical-count');
    const recent = counts.responses[3].result.facts.find(fact => fact.concept === 'historical-count');
    assert.deepEqual([past.turn, past.total, recent.turn, recent.total], [1, 3, 2, 4]);
    assert.equal(past.sourceOperation, counts.fixture.session.history[0].observations.find(observation => observation.tool === 'answer.count').operation);
    assert.deepEqual(counts.responses[2].result.calls.map(call => call.tool), ['history.lookup-count','history.render-count']);
    assert.equal(counts.responses[2].result.facts.some(fact => fact.concept === 'count-report'), false, 'Historical receipt is not reintroduced as current receipt');
    assert.equal(counts.fixture.documents.calls.filter(call => call.tool === 'words.count').length, 2, 'History reads do not rerun the counting tasks');
    assert.match(counts.responses[2].result.facts.find(fact => fact.concept === 'history-report').text, /turn 1 recorded 3 words/u);
    assert.match(counts.responses[3].result.facts.find(fact => fact.concept === 'history-report').text, /turn 2 recorded 4 words/u);

    assert.deepEqual(requests.responses.map(row => row.status), ['solved','solved']);
    const previous = requests.responses[1].result.facts.find(fact => fact.concept === 'historical-request');
    assert.match(previous.originalCircuit, /count-wrods/u);
    assert.match(previous.effectiveCircuit, /count-words/u);
    assert.equal(previous.requestedConcept, 'count-wrods');
    assert.equal(previous.effectiveConcept, 'count-words');
    assert.equal(previous.status, 'solved');
    assert.equal(requests.fixture.documents.calls.length, 2, 'Inspecting the old request does not execute it');
    assert.deepEqual(requests.responses[1].result.calls.map(call => call.tool), ['history.lookup-request','history.render-request']);

    assert.deepEqual(rejected.responses.map(row => row.status), ['invalid_observation','tool_stopped','solved']);
    const archived = rejected.fixture.session.history[0].observations;
    assert.equal(archived.length, 1);
    assert.equal(archived[0].accepted, false);
    assert.match(archived[0].text, /path="wrong.txt" total=99/u);
    assert.equal(rejected.responses[1].result.facts.some(fact => fact.concept === 'historical-count'), false);
    assert.deepEqual(rejected.responses[1].result.calls.map(call => call.tool), ['history.lookup-count']);
    assert.equal(rejected.responses[2].result.facts.find(fact => fact.concept === 'count-report').total, 3);
    assert.equal(parseNativeFacts(rejected.fixture.session.context.domainContextText, { catalog: rejected.fixture.catalog }).facts.some(fact => fact.path === 'wrong.txt'), false);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the history source uses immutable snapshots and reports absent turns without inventing facts', async () => {
  const input = await loadDialogueHistoryInputs();
  const { session } = createHistoryExample({ catalogText: input.catalog, interpretationText: input.interpretation, bindingText: input.bindings, contextText: input.context, sessionId: 'history_missing_test' });
  await session.submit({ requestText: input.count });
  const snapshot = session.history;
  snapshot[0].observations[0].accepted = false;
  snapshot[0].original = 'not the original request';
  assert.equal(session.history[0].observations[0].accepted, true);
  assert.match(session.history[0].original, /count-words/u);
  const result = await session.submit({ requestText: input['recall-old'].replace('quantity=1', 'quantity=99') });
  assert.equal(result.status, 'tool_stopped');
  assert.equal(result.result.facts.some(fact => fact.concept === 'historical-count'), false);
});
