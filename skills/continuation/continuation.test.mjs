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
    assert.equal(stage.ground(known.goal, reading(known)).status, 'needs_input');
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

test('an explicit orphaned operand is usable only through the next named operation’s typed question', async () => {
    const chat = createThinkingSession({ sessionId: 'continuation_recovery' });
    const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground: exact });
    const example = examples.find(row => row.text === 'Repeat that with 2, 8 and 20.');
    stage.beginTurn();
    const mismatched = stage.ground(example.goal, { ...reading(example), text: 'Repeat that with 2, 8 and 21.' });
    assert.equal(mismatched.status, 'unmatched');
    const clarification = stage.ground(example.goal, reading(example));
    assert.equal(clarification.status, 'needs_input');
    assert.match(clarification.message, /which operation/i);
    assert.equal(clarification.requestText, undefined);
    assert.equal(stage.retainPending({ ...clarification }), false);
    assert.equal(stage.retainPending(clarification), true);
    assert.equal(stage.retainPending(clarification), false);
    assert.equal(chat.registered.calls.length, 0);

    stage.observe();
    stage.beginTurn();
    const plan = exact('@goal semantic-goal.task concept="calculate" agent=assistant theme="average"');
    const response = await chat.submitText(plan.requestText);
    assert.equal(response.status, 'needs_input', response.cnlText);
    assert.equal(chat.registered.calls.length, 0);
    const handoff = stage.takePending({ plan, response });
    assert.equal(handoff?.questionId, response.question.id);
    assert.deepEqual(handoff.evidence.value, [2, 8, 20]);
    assert.equal(stage.takePending({ plan, response }), null);
    assert.equal(chat.registered.calls.length, 0);
    const resolved = await chat.submitText(handoff.sop);
    assert.equal(resolved.status, 'solved');
    assert.equal(resolved.observation.value.mean, 10);
});

test('unselected, expired and incompatible pending replacements are discarded', async () => {
    const chat = createThinkingSession({ sessionId: 'continuation_recovery_expiry' });
    const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground: exact });
    const example = examples[0];
    const plan = exact('@goal semantic-goal.task concept="calculate" agent=assistant theme="average"');
    const response = await chat.submitText(plan.requestText);
    stage.beginTurn();
    const unselected = stage.ground(example.goal, reading(example));
    stage.beginTurn();
    assert.equal(stage.retainPending(unselected), false);
    assert.equal(stage.takePending({ plan, response }), null);

    stage.retainPending(stage.ground(example.goal, reading(example)));
    stage.beginTurn();
    stage.beginTurn();
    assert.equal(stage.takePending({ plan, response }), null);

    stage.retainPending(stage.ground(example.goal, reading(example)));
    stage.beginTurn();
    const incompatible = effect('history.get-request', {});
    const other = createThinkingSession({ sessionId: 'continuation_incompatible' });
    const question = await other.submitText(incompatible.requestText);
    assert.equal(question.status, 'needs_input');
    assert.equal(stage.takePending({ plan: incompatible, response: question }), null);
    assert.equal(stage.takePending({ plan, response }), null);
    assert.equal(other.registered.calls.length, 0);
});

test('context-inferred reply is eligible only for an explicit reference with the same numeric operands',async()=>{
    const chat=createThinkingSession({sessionId:'inferred_reply'});
    const stage=createContinuationGrounder({catalog:chat.registered.catalog,ground:exact});
    const plan=effect('math.statistics.describe',{values:[4,6]});
    stage.observe({plan,response:await chat.submitText(plan.requestText)});
    const example=examples.find(row=>row.text==='Repeat that with 2, 8 and 20.');
    const lines=example.goal.split('\n');
    const id=lines[1].split(' ')[0];
    const sop=lines[0]+'\n'+id+' semantic-goal.query concept="reply" possessor=assistant inferred=concept inferred=possessor';
    assert.equal(stage.ground(sop,reading(example)).status,'grounded');
    assert.equal(stage.ground(sop.replace(' inferred=concept',''),reading(example)).status,'unmatched');
    assert.equal(stage.ground(sop.replace('possessor=assistant','possessor=user'),reading(example)).status,'unmatched');
});

test('numeric noun fragments bind through declared operations with exact syntax and surface operands', async () => {
    const chat = createThinkingSession({ sessionId: 'numeric_nominal' });
    const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground: exact });
    // Both fragment shapes were observed in the packaged brainVSS reader.
    const numbers = [
        '@n1 syntax.nominal head="5"',
        '@n2 syntax.nominal head="14"',
        '@n3 syntax.nominal head="38"',
        '@items syntax.coordination conjunction="and" conjunct=$n1 conjunct=$n2 conjunct=$n3',
    ];
    function fragment(name, attached = true) {
        return {
            text: name + ' 5, 14 and 38.',
            syntax: [[
                '@name syntax.nominal head="' + name + '"', ...numbers,
                ...(attached ? ['@edge syntax.relation from=$name to=$items'] : []),
                '@phrase syntax.clause form=fragment complement=$name' + (attached ? '' : ' complement=$items'),
            ].join('\n')],
        };
    }
    const nominal = '@q semantic-goal.query name="Average" property="5" property="14" property="38"';
    const plan = stage.ground(nominal, fragment('Average'));
    assert.equal(plan.status, 'grounded', plan.reason);
    const response = await chat.submitText(plan.requestText);
    assert.equal(response.observation.value.mean, 19);
    assert.deepEqual(response.observation.input.values, [5, 14, 38]);
    assert.equal(stage.ground('@q semantic-goal.query name="Mean"', fragment('Mean', false)).tool, plan.tool);
    assert.equal(stage.ground(nominal, { ...fragment('Average'), text: 'Average only 5, 14 and 38.' }).status, 'unmatched');
    assert.equal(stage.ground(nominal, { ...fragment('Average'), text: 'Average 5, 14 or 38.' }).status, 'unmatched');
    assert.equal(stage.ground(nominal, { ...fragment('Average'), text: 'Average 5, 14 and 38 metres.' }).status, 'unmatched');
    assert.equal(stage.ground(nominal, { ...fragment('Average'), text: 'Average 5, 14 and 39.' }).status, 'unmatched');
    assert.equal(stage.ground(nominal.replace('"38"', '"39"'), fragment('Average')).status, 'unmatched');
    assert.equal(stage.ground(nominal.replaceAll('Average', 'Median'), fragment('Median')).status, 'unmatched');
    assert.equal(stage.ground(nominal + ' polarity=negative', fragment('Average')).status, 'unmatched');
    assert.equal(chat.registered.calls.length, 1);
});

test('a contextual old operand is eligible only inside the verified continuation lineage', async () => {
    const chat = createThinkingSession({ sessionId: 'verified_numeric_lineage' });
    const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground: exact });
    async function execute(plan) {
        assert.equal(plan.status, 'grounded', plan.reason);
        const response = await chat.submitText(plan.requestText);
        assert.equal(response.status, 'solved');
        stage.observe({ plan, response });
        stage.beginTurn();
        return response;
    }
    const starting = exact('@g semantic-goal.query concept="compute" theme=$a topic=5 topic=14 topic=38\n@a semantic-goal.query concept="mean"');
    const initial = await execute(starting);
    const ordinary = examples.find(row => row.text === 'Repeat that with 2, 8 and 20.');
    const second = await execute(stage.ground(ordinary.goal, reading(ordinary)));
    const converted = ordinary.goal.replace('quantity=1 animacy=nonhuman', 'concept="mean" possessor=5 possessor=14 possessor=38');
    assert.notEqual(converted, ordinary.goal);
    const result = stage.ground(converted, reading(ordinary));
    assert.equal(result.status, 'grounded', result.reason);
    assert.equal(result.evidence.previousOperation, second.result.calls[0].operation);
    assert.equal(result.evidence.referencedOperation, initial.result.calls[0].operation);
    assert.equal(stage.ground(converted.replace('"mean"', '"median"'), reading(ordinary)).status, 'unmatched');
    assert.equal(stage.ground(converted.replace('possessor=14', 'possessor=15'), reading(ordinary)).status, 'unmatched');
    assert.equal(stage.ground(converted + ' polarity=negative', reading(ordinary)).status, 'unmatched');
    assert.equal(stage.ground(converted, { ...reading(ordinary), text: 'Repeat that with 2, 8 or 20.' }).status, 'unmatched');

    // A newly requested computation with identical last operands is a new lineage.
    const newRequest = exact('@g semantic-goal.query concept="compute" theme=$a topic=2 topic=8 topic=20\n@a semantic-goal.query concept="mean"');
    await execute(newRequest);
    assert.equal(stage.ground(converted, reading(ordinary)).status, 'unmatched');
    stage.observe();
    assert.equal(stage.ground(converted, reading(ordinary)).status, 'unmatched');
});
