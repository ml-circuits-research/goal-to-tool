import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createSkillGrounder} from '../../tools/skill-grounder.mjs';
import {createDialogueGrounder} from './index.mjs';

const catalogText = readFileSync(new URL('../../catalog/default/skills.sop', import.meta.url), 'utf8');
const strict = createSkillGrounder({catalogText});
const start = () => createDialogueGrounder({ground: strict});

const local = `@g semantic-goal.task concept="display" agent=assistant theme=$m
@m semantic-goal.task concept="task" quantity=all location=$l
@l semantic-goal.query concept="session"`;

test('local scopes and plural records map to the corresponding read-only tool', () => {
    const session = start();
    const plan = session.ground(local);
    assert.equal(plan.status, 'grounded');
    assert.equal(plan.tool, 'task.list');
    assert.equal(plan.projection, 'local-record-query');
    assert.equal(strict(plan.requestText).status, 'grounded');
});

test('open-question status from a predicate is preserved in the tool input', () => {
    const session = start();
    const plan = session.ground(`@g semantic-goal.query concept="question" property=$p quantity=several
@p semantic-goal.query concept="remain" tense=present manner="unanswered"`);
    assert.equal(plan.status, 'grounded');
    assert.equal(plan.tool, 'question.list');
    assert.match(plan.requestText, /property="status" theme="open"/u);
});

test('resolved context narrows an existing read and never repeats a stale request', () => {
    const session = start();
    const prior = session.ground(`@g semantic-goal.task concept="enumerate" agent=assistant theme=$q
@q semantic-goal.query concept="question" quantity=several`);
    assert.equal(prior.tool, 'question.list');
    const continuation = `@g semantic-goal.answer concept="question" property="unresolved" focus=only topic=$q
@q semantic-goal.query concept="reply" possessor=assistant inferred=concept inferred=possessor`;
    assert.equal(session.ground(continuation).status, 'ambiguous');
    session.observe({plan: prior, response: {status: 'solved', observation: {input: {}}}});
    assert.equal(session.ground(continuation.replace('concept="question"', 'concept="delivery"')).status, 'unmatched');
    const narrowed = session.ground(continuation);
    assert.equal(narrowed.tool, 'question.list');
    assert.equal(narrowed.projection, 'continued-query');
    assert.match(narrowed.requestText, /property="status" theme="open"/u);
    session.observe({plan: narrowed, response: {status: 'solved', observation: {input: {status: 'open'}}}});
    const repeat = session.ground(`@g semantic-goal.query concept="show" agent=assistant theme=$q frequency="again"
@q semantic-goal.query concept="question" quantity=several`, {syntax: `@g syntax.clause form=imperative verb="show" modifier="again" complement=$q
@q syntax.nominal head="them"`});
    assert.equal(repeat.projection, 'continued-query');
    assert.match(repeat.requestText, /property="status" theme="open"/u);
    session.observe({plan: {status: 'unmatched'}});
    assert.equal(session.ground(continuation).status, 'ambiguous');
});

test('unsupported restrictions, negation and mutations stay ungrounded', () => {
    const session = start();
    const mutations = [
        local.replace('concept="display"', 'concept="erase"'),
        local.replace('quantity=all', 'quantity=none'),
        local.replace('quantity=all', 'quantity=3'),
        local.replace('concept="session"', 'concept="session" possessor="Felix"'),
        local.replace('agent=assistant', 'agent=user'),
        local.replace('concept="display"', 'concept="display" polarity=negative'),
        local.replace('concept="session"', 'concept="session" property="other"'),
    ];
    for (const goal of mutations) assert.notEqual(session.ground(goal).status, 'grounded', goal);
});

test('syntax qualifiers can block a scope the semantic reader omitted', () => {
    const session = start();
    const goal = local.replace('location=$l\n@l semantic-goal.query concept="session"', '');
    const syntax = `@g syntax.clause form=imperative verb="Display" complement=$m
@m syntax.nominal dependent="all" head="tasks"
@r syntax.relation marker="in" from=$m to=$l
@l syntax.nominal head="workspace"
@r2 syntax.relation marker="'s" from=$l to=$p
@p syntax.nominal head="Felix"`;
    assert.equal(session.ground(goal, {syntax}).status, 'unmatched');
});

test('a relative clause about knowledge requires agreement on who holds the facts',()=>{
  const request='@g semantic-goal.query concept="show" agent=assistant theme=$f\n@f semantic-goal.query concept="fact" property=$k quantity=several\n@k semantic-goal.query concept="know" tense=present agent=assistant';
  const syntax='@v syntax.clause form=imperative verb="show" complement=$f\n@f syntax.nominal head="facts"\n@a syntax.nominal head="you"\n@c syntax.clause form=declarative verb="know" subject=$a\n@r syntax.relation from=$f to=$c';
  assert.equal(start().ground(request,{syntax}).tool,'memory.list-facts');
  assert.equal(start().ground(request,{syntax:syntax.replace('head="you"','head="Maria"')}).status,'unmatched');
  assert.equal(start().ground(request.replace('present agent=assistant','present agent=user'),{syntax}).status,'unmatched');
});

test('history scope distinguishes a multiword temporal modifier from distance',()=>{
  const request='@g semantic-goal.query concept="list" agent=assistant theme=$t manner="far"\n@t semantic-goal.query concept="turn" quantity=several';
  const syntax='@v syntax.clause form=imperative verb="list" modifier="so" modifier="far" complement=$n\n@n syntax.nominal head="turns"';
  assert.equal(start().ground(request,{syntax}).tool,'history.list-turns');
  assert.equal(start().ground(request,{syntax:syntax.replace('modifier="so" ','')}).status,'unmatched');
});

test('workspace compounds and exclusive status require matching syntax and tool input', () => {
    const goal = `@g semantic-goal.task concept="enumerate" agent=assistant theme=$records
@records semantic-goal.query concept="task" property="completed" property="workspace" quantity=several`;
    const syntax = `@g syntax.clause form=imperative verb="Enumerate" complement=$records
@records syntax.nominal dependent="only" dependent="completed" dependent="workspace" head="tasks"`;
    const session = start();
    const plan = session.ground(goal, {syntax});
    assert.equal(plan.tool, 'task.list');
    assert.match(plan.requestText, /property="status" theme="completed"/u);
    for (const unsupported of [
        syntax.replace('"workspace"', '"external"'),
        syntax.replace('"completed"', '"active"'),
        syntax.replace('dependent="completed"', 'dependent="completed" dependent="cancelled"'),
        syntax + '\n@rel syntax.relation marker="for" from=$records to=$team\n@team syntax.nominal head="marketing"',
    ]) {
        assert.equal(session.ground(goal, {syntax: unsupported}).status, 'unmatched');
    }
    assert.equal(session.ground(goal).status, 'unmatched');
});

test('only combined with a count does not widen the request to all records', () => {
    const goal = `@g semantic-goal.query concept="display" agent=assistant theme=$r
@r semantic-goal.query concept="question" property="open" quantity=several`;
    const syntax = `@g syntax.clause form=imperative verb="Display" complement=$r
@r syntax.nominal dependent="only" dependent="three" dependent="open" head="questions"`;
    assert.equal(start().ground(goal, {syntax}).status, 'unmatched');
});

test('split history compounds require a local conversation noun and a turn collection', () => {
    const goal = `@g semantic-goal.task concept="enumerate" agent=assistant theme=$t recipient=$s
@t semantic-goal.query concept="turn" quantity=several
@s semantic-goal.query concept="session"`;
    const syntax = `@g syntax.clause form=imperative verb="Enumerate" complement=$s complement=$t
@s syntax.nominal dependent="this" head="session"
@t syntax.nominal head="turns"`;
    const session = start();
    assert.equal(session.ground(goal, {syntax}).tool, 'history.list-turns');
    assert.equal(session.ground(goal, {syntax: syntax.replace('"this"', '"other"')}).status, 'unmatched');
    assert.equal(session.ground(goal, {syntax: syntax.replace('"turns"', '"messages"')}).status, 'unmatched');
});

test('history summaries distinguish shared local scope from another owner', () => {
    const goal = `@g semantic-goal.task concept="recap" agent=assistant theme=$h
@h semantic-goal.query concept="history" property="session" possessor=user`;
    const syntax = `@g syntax.clause form=imperative verb="Recap" complement=$h
@h syntax.nominal dependent="our" dependent="session" head="history"`;
    const session = start();
    assert.equal(session.ground(goal, {syntax}).tool, 'history.summarize');
    assert.equal(session.ground(goal.replace(' possessor=user', ''), {
        syntax: syntax.replace('"our"', '"their"'),
    }).status, 'unmatched');
    assert.equal(session.ground(goal.replace('user', '"Lewis"'), {syntax}).status, 'unmatched');
});

test('an explicit local replacement supersedes a simple stale source', () => {
    const goal = `@g semantic-goal.query concept="retrieve" agent=assistant theme=$r manner="instead"
@r semantic-goal.query concept="fact" quantity=several source=$s
@s semantic-goal.query concept="drive"`;
    const syntax = `@g syntax.clause form=imperative verb="Retrieve" modifier="instead" complement=$r
@r syntax.nominal head="facts"
@scope syntax.relation marker="within" from=$r to=$s
@s syntax.nominal dependent="current" head="session"`;
    const session = start();
    assert.equal(session.ground(goal, {syntax}).tool, 'memory.list-facts');
    for (const contrast of [
        syntax.replace('modifier="instead"', ''),
        syntax.replace('"current"', '"another"'),
        syntax.replace('"session"', '"drive"'),
        syntax + '\n@r2 syntax.relation marker="from" from=$r to=$d\n@d syntax.nominal head="drive"',
    ]) assert.equal(session.ground(goal, {syntax: contrast}).status, 'unmatched');
    assert.equal(session.ground(goal + ' possessor="Lewis"', {syntax}).status, 'unmatched');
});
