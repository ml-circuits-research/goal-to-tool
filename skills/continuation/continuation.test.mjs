import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createThinkingSession } from '../../lib/thinking-session.mjs';
import { parseSop } from '../../lib/sop.mjs';
import { cognitiveRequest, createSkillGrounder } from '../../tools/index.mjs';
import { createContinuationGrounder } from './index.mjs';

const fixture = path => readFile(new URL(path, import.meta.url), 'utf8');
const examples = parseSop(await fixture('observed.sop')).wires;
const exact = createSkillGrounder({ catalogText: await fixture('../../catalog/default/skills.sop') });
const effect = (tool, input) => ({ tool, requestText: cognitiveRequest(tool, input) });
const reading = example => ({ syntax: [example.syntax], text: example.text });

test('held-out browser readings preserve exact operand order and abstain on lossy or unrelated turns', async () => {
    const chat = createThinkingSession({ sessionId: 'continuation_benchmark' });
    const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground: exact });
    const plan = effect('math.statistics.describe', { values: [1, 3, 5] });
    const response = await chat.submitText(plan.requestText);
    stage.observe({ plan, response });
    const index = new Map(examples.map(row => [row.id.$ref, row]));
    for (const row of examples) {
        const result = stage.ground(row.goal, reading(row));
        assert.equal(result.status, row.status, row.text);
        if (result.status === 'unmatched') {
            assert.equal(result.reason, row.detail, row.text);
            assert.equal(result.requestText, undefined);
            continue;
        }
        assert.equal(result.evidence.previousOperation, response.result.calls[0].operation);
        assert.equal(result.evidence.operand, 'values');
        assert.deepEqual(result.evidence.value, JSON.parse(row.detail), row.text);
        const actual = await chat.submitText(result.requestText);
        assert.equal(actual.status, 'solved', actual.cnlText);
        assert.deepEqual(actual.observation.input.values, result.evidence.value);
    }
    const known = index.get('case_0');
    assert.equal(stage.ground(known.goal, { ...reading(known), text: 'Do the same with 99, 9 and 13.' }).status, 'unmatched');
    assert.equal(stage.ground(known.goal, { ...reading(known), syntax: [] }).status, 'unmatched');
    stage.observe();
    assert.equal(stage.ground(known.goal, reading(known)).reason, 'missing-fresh-continuation-antecedent');
    stage.observe({ plan, response: { ...response, result: { ...response.result, observations: [] } } });
    assert.equal(stage.ground(known.goal, reading(known)).status, 'unmatched');
});

test('the continuation uses the actual scalar operand of a different read-only tool', async () => {
    const chat = createThinkingSession({ sessionId: 'continuation_scalar',
        historySource: () => [{ order: 1, status: 'unmatched', text: 'first' }, { order: 2, status: 'unmatched', text: 'second' }] });
    const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground: exact });
    const plan = effect('history.get-request', { turn: 1 });
    stage.observe({ plan, response: await chat.submitText(plan.requestText) });

    const example = examples.find(row => row.text === 'Repeat that with 2.');
    const next = stage.ground(example.goal, reading(example));
    assert.equal(next.status, 'grounded', next.reason);
    assert.equal(next.evidence.operand, 'turn');
    assert.equal(next.evidence.value, 2);
    const run = await chat.submitText(next.requestText);
    assert.equal(run.status, 'solved');
    assert.equal(run.observation.value.turn, 2);
    assert.equal(run.observation.value.text, 'second');

    const list = examples.find(row => row.text === 'Repeat that with 2, 8 and 20.');
    assert.equal(stage.ground(list.goal, reading(list)).reason, 'replacement-does-not-satisfy-operand-schema');
});

test('a previous success with extra supplied arguments cannot silently retain or discard them', async () => {
    const chat = createThinkingSession({ sessionId: 'continuation_extra' });
    const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground: exact });
    const multiple = effect('math.statistics.describe', { values: [1, 3, 5], maxWork: 100 });
    const result = await chat.submitText(multiple.requestText);
    assert.equal(result.status, 'solved');
    stage.observe({ plan: multiple, response: result });
    assert.equal(stage.ground(examples[0].goal, reading(examples[0])).reason, 'missing-fresh-continuation-antecedent');
});
