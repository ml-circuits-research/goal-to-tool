import assert from 'node:assert/strict';
import test from 'node:test';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {cognitiveRequest} from '../../tools/default/index.mjs';
import {interpretInputAnswer, renderInputClarification} from './index.mjs';

const optionsFor = session => ({catalog: session.registered.catalog});

test('a pending statistics question accepts a natural numeric list through the real semantic answer boundary', async () => {
    const session = createThinkingSession({sessionId: 'clarify_statistics'});
    const request = cognitiveRequest('math.statistics.describe', {maxWork: 100});
    const first = await session.submitText(request);
    assert.equal(first.status, 'needs_input');
    assert.equal(first.question.inputPath, '/values');
    assert.equal(session.registered.calls.length, 0);
    const options = optionsFor(session);
    assert.match(renderInputClarification(first.question, options), /Which numbers.*values.*3, 8 and 10/u);

    for (const invalid of ['about 3, 8 and 10', '3 kg, 8 kg and 10 kg', '3, 8 or 10', '1,000', '3, 8 and 10 later', '1e999, 2']) {
        assert.equal(interpretInputAnswer(invalid, first.question, options).ok, false, invalid);
        assert.equal(session.dialogue.pendingQuestion.id, first.question.id);
    }
    assert.equal(session.registered.calls.length, 0);
    const answer = interpretInputAnswer('3, 8 and 10', first.question, options);
    assert.equal(answer.ok, true);
    assert.equal(checkSemanticGoal(answer.sop).ok, true);
    const solved = await session.submitText(answer.sop);
    assert.equal(solved.status, 'solved');
    assert.equal(solved.originalRequestText, request);
    assert.deepEqual(session.registered.calls[0].input, {maxWork: 100, values: [3, 8, 10]});
    assert.equal(solved.observation.value.count, 3);
    assert.equal(solved.observation.value.mean, 7);
    assert.equal(solved.observation.value.median, 8);
});

test('an individual list item gets its own whole-number or decimal question', async () => {
    const session = createThinkingSession({sessionId: 'clarify_item'});
    const options = optionsFor(session);
    const initial = await session.submitText(cognitiveRequest('math.statistics.describe', {values: [1, 'wrong', 3]}));
    assert.equal(initial.question.inputPath, '/values/1');
    assert.match(renderInputClarification(initial.question, options), /item 2 in values/u);
    assert.equal(interpretInputAnswer('2.5 litres', initial.question, options).ok, false);
    const answered = interpretInputAnswer('2.5.', initial.question, options);
    assert.equal(answered.ok, true);
    const result = await session.submitText(answered.sop);
    assert.equal(result.status, 'solved');
    assert.deepEqual(session.registered.calls[0].input.values, [1, 2.5, 3]);
});

test('a whole record prompt lists declared fields and accepts an explicit typed object', async () => {
    const session = createThinkingSession({sessionId: 'clarify_record'});
    const options = optionsFor(session);
    await session.submitText('@hello semantic-goal.expressive concept="hello"\n');
    const first = await session.submitText('@task semantic-goal.task concept="history.list-turns" agent=assistant\n');
    assert.equal(first.question.inputPath, '');
    assert.match(renderInputClarification(first.question, options), /limit \(whole number, optional\).*offset \(whole number, optional\)/u);
    assert.equal(interpretInputAnswer('{"limit":"1"}', first.question, options).ok, false);
    assert.equal(interpretInputAnswer('{"limit":1,"l\\u0069mit":2}', first.question, options).ok, false);
    const answer = interpretInputAnswer('{"limit":1}', first.question, options);
    assert.equal(answer.ok, true);
    const solved = await session.submitText(answer.sop);
    assert.equal(solved.status, 'solved');
    assert.deepEqual(session.registered.calls[0].input, {limit: 1});
});

test('literal repair refuses fractional or out-of-range whole numbers', async () => {
    const session = createThinkingSession({sessionId: 'clarify_integer'});
    const options = optionsFor(session);
    const question = (await session.submitText(cognitiveRequest('math.integer.gcd', {a: 30}))).question;
    assert.match(renderInputClarification(question, options), /whole number/u);
    assert.equal(interpretInputAnswer('2.5', question, options).ok, false);
    assert.equal(interpretInputAnswer('9007199254740992', question, options).ok, false);
    assert.equal(interpretInputAnswer('6', {...question, kind: 'choice'}, options).ok, false);
    const explicit = interpretInputAnswer('+84', question, options);
    assert.equal(explicit.ok, true);
    assert.equal((await session.submitText(explicit.sop)).observation.value.gcd, '6');
});

test('the adapter does not convert replies into answers for an existing write tool', async () => {
    const session = createThinkingSession({sessionId: 'clarify_write'});
    const options = optionsFor(session);
    const response = await session.submitText(cognitiveRequest('memory.retract-fact', {factId: 'f1', reason: 'incorrect'}));
    assert.equal(response.status, 'needs_input');
    assert.equal(response.question.inputPath, '/expectedRevision');
    assert.match(renderInputClarification(response.question, options), /expected revision/u);
    assert.deepEqual(interpretInputAnswer('2', response.question, options), {
        ok: false,
        handled: false,
        reason: 'Use the existing typed reply for this question.',
    });
    assert.equal(session.registered.calls.length, 0);
});
