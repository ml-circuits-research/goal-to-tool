import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/index.mjs';
import {cognitiveRequest, defaultTools} from '../../tools/default/index.mjs';
import {createSkillGrounder} from '../../tools/skill-grounder.mjs';
import {createDialogueGrounder} from '../dialogue/index.mjs';
import {isHistorySelectionRequest} from '../dialogue/history-reference.mjs';
import {createHistorySelection, historySelectionTools, summarizeSelectionTool} from './index.mjs';

const definitions = [...defaultTools, ...historySelectionTools];
const catalogText = readFileSync(new URL('../../catalog/default/skills.sop', import.meta.url), 'utf8');
const ground = createSkillGrounder({catalogText, definitions});
const list = 'history.list-turns';
const summaryGoal = '@g semantic-goal.task concept="recap" agent=assistant theme="them"';
const summarySyntax = '@r syntax.clause form=imperative verb="Recap" complement=$p\n@p syntax.nominal head="them"';
const history = [
    {order: 4, status: 'solved'},
    {order: 7, status: 'unmatched'},
    {order: 11, status: 'needs_input'},
];

function fixture(turns = history) {
    const archived = structuredClone(turns);
    const historySelection = createHistorySelection();
    const dialogue = createDialogueGrounder({ground, historySelection});
    const session = createThinkingSession({
        definitions, historySource: () => archived, context: {historySelection},
    });
    return {archived, historySelection, dialogue, session};
}

async function capture({historySelection, dialogue, session}, turn = 12) {
    historySelection.beginTurn(turn);
    const response = await session.submitText(cognitiveRequest(list, {}));
    dialogue.observe({plan: {tool: list}, response, turn, selectionEligible: true});
    return response;
}

test('an accepted list gives a typed checked summary of its exact immutable selection', async () => {
    const host = fixture();
    const response = await capture(host);
    response.observation.value.rows[0].status = 'mutated';
    host.archived[0].status = 'changed';
    host.archived.push({order: 12, status: 'solved'});
    assert.equal(host.historySelection.previous(12), null);
    host.historySelection.beginTurn(13);
    const selection = host.historySelection.previous(13);
    assert.throws(() => { selection.rows[0].status = 'mutated'; }, TypeError);
    assert.throws(() => { selection.source.turn = 9; }, TypeError);

    const plan = host.dialogue.ground(summaryGoal, {syntax: summarySyntax, turn: 13});
    assert.equal(plan.tool, summarizeSelectionTool);
    const summary = await host.session.submitText(plan.requestText);
    assert.equal(summary.status, 'solved', summary.cnlText);
    assert.equal(summary.observation.epistemic, 'summary');
    assert.equal(summary.observation.status, 'ok');
    assert.deepEqual(summary.observation.value.turnIds, [4, 7, 11]);
    assert.deepEqual(summary.observation.value.statusCounts, {solved: 1, unmatched: 1, needs_input: 1});
    assert.deepEqual(summary.observation.evidence, [{
        tool: list, executionId: response.result.executionId,
        operation: response.result.calls[0].operation, turn: 12, turnIds: [4, 7, 11],
    }]);
    assert.deepEqual(summary.result.calls.map(call => call.tool), [summarizeSelectionTool]);
    assert.equal(host.archived.length, 4);
    assert.equal(host.archived[0].status, 'changed');
});

test('the typed receipt expires after one following user turn and is session-local', async () => {
    const host = fixture();
    await capture(host);
    host.historySelection.beginTurn(13);
    const plan = host.dialogue.ground(summaryGoal, {syntax: summarySyntax, turn: 13});
    assert.equal(plan.tool, summarizeSelectionTool);
    assert.equal(host.dialogue.ground(summaryGoal, {syntax: summarySyntax, turn: 14}).status, 'needs_input');

    const another = fixture();
    await capture(another);
    another.historySelection.beginTurn(13);
    const crossSession = await another.session.submitText(plan.requestText);
    assert.notEqual(crossSession.status, 'solved');

    host.historySelection.beginTurn(14);
    const expired = await host.session.submitText(plan.requestText);
    assert.notEqual(expired.status, 'solved');
    assert.equal(host.historySelection.previous(14), null);
});

test('an unrelated outcome and a multi-plan list cannot supply an antecedent', async () => {
    const host = fixture();
    const response = await capture(host);
    host.historySelection.beginTurn(13);
    host.dialogue.observe();
    assert.equal(host.dialogue.ground(summaryGoal, {syntax: summarySyntax, turn: 13}).reason,
        'missing-history-selection');
    host.dialogue.observe({plan: {tool: list}, response, turn: 13, selectionEligible: false});
    host.historySelection.beginTurn(14);
    assert.equal(host.historySelection.previous(14), null);
});

test('modified, unaccepted, partial and oversized list receipts are ineligible', async () => {
    const host = fixture();
    const response = await capture(host);
    const event = {plan: {tool: list}, response, turn: 12, selectionEligible: true};
    for (const modify of [
        value => { value.observation.value.rows[0].status = 'fake'; },
        value => { value.result.traceText = ''; },
        value => { value.result.calls[0].handler = 'unexpected'; },
        value => { value.observation.complete = false; },
        value => { value.observation.value.rows[0].turn = 12; },
        value => { value.observation.value.rows[0].status = {other: {nested: {value: true}}}; },
        value => { value.observation.value.rows = Array(51).fill(value.observation.value.rows[0]); },
    ]) {
        const candidate = structuredClone(response);
        modify(candidate);
        const isolated = createHistorySelection();
        isolated.beginTurn(12);
        isolated.observe({...event, response: candidate});
        isolated.beginTurn(13);
        assert.equal(isolated.previous(13), null);
    }
});

test('syntax and semantic goals must agree on one unqualified plural reference', () => {
    assert.equal(isHistorySelectionRequest(summaryGoal, summarySyntax), true);
    const goal = `@g semantic-goal.task concept="provide" agent=assistant recipient=user theme=$s
@s semantic-goal.task concept="overview" property="short" possessor=$p
@p semantic-goal.query concept="reply" possessor=assistant inferred=concept`;
    const syntax = `@g syntax.clause form=imperative verb="Provide" complement=$s complement=$m
@s syntax.nominal dependent="a" dependent="short" head="overview"
@m syntax.nominal head="me"
@r syntax.relation marker="of" from=$s to=$p
@p syntax.nominal head="these"`;
    assert.equal(isHistorySelectionRequest(goal, syntax), true);
    for (const candidate of [
        syntax.replace('head="these"', 'head="those" dependent="two"'),
        syntax.replace('form=imperative', 'form=imperative negation=true'),
        syntax + '\n@x syntax.nominal head="yesterday"',
        [syntax, syntax],
        syntax + ' '.repeat(8192),
    ]) assert.equal(isHistorySelectionRequest(goal, candidate), false);
    assert.equal(isHistorySelectionRequest(summaryGoal.replace('them', 'budget'), summarySyntax), false);
    assert.equal(isHistorySelectionRequest(summaryGoal.replace('them', 'it'), summarySyntax.replace('them', 'it')), false);
    assert.equal(isHistorySelectionRequest(goal + '\n@extra semantic-goal.query concept="garden"', syntax), false);
    assert.equal(isHistorySelectionRequest(goal.replace('agent=assistant', 'agent=user'), syntax), false);
});

test('a checked final page refers only to the returned tail rows', async () => {
    const host = fixture();
    host.historySelection.beginTurn(12);
    const response = await host.session.submitText(cognitiveRequest(list, {offset: 1}));
    assert.equal(response.status, 'solved', response.cnlText);
    host.dialogue.observe({plan: {tool: list}, response, turn: 12, selectionEligible: true});
    host.historySelection.beginTurn(13);
    const plan = host.dialogue.ground(summaryGoal, {syntax: summarySyntax, turn: 13});
    assert.equal(plan.tool, summarizeSelectionTool);
    const summary = await host.session.submitText(plan.requestText);
    assert.deepEqual(summary.observation.value.turnIds, [7, 11]);
    assert.deepEqual(summary.observation.value.statusCounts, {unmatched: 1, needs_input: 1});
});
