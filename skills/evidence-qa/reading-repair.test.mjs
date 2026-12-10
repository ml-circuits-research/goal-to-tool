import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {parseSop} from '../../lib/sop.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {
  createReadingSource, evidenceTools, extractTool, groundPassageQuestion,
  recoverSuppliedPassageQuestion, searchTool
} from './index.mjs';
import {publicQuestion, verifyTool} from './ground.mjs';
import {passageRepairGoal} from './reading-repair.mjs';

const fakeId = 'user-passage:sha256:' + '1'.repeat(64);
const examples = file => parseSop(readFileSync(new URL(file, import.meta.url), 'utf8')).wires;
const fixture = examples('./reading-repair-regressions.sop');
const asList = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const options = row => ({
  text: row.question, syntax: asList(row.syntax), goals: asList(row.original).map(sop => ({sop})),
  sourceId: fakeId, unread: asList(row.unread)
});

test('actual train-only formalizations repair one complete source question without inventing a predicate', () => {
  for (const example of fixture) {
    const input = options(example);
    assert.equal(input.goals.length === 1 ?
      groundPassageQuestion(input.goals[0].sop, input).status : 'unmatched', 'unmatched', example.id_text);
    const plan = recoverSuppliedPassageQuestion(input);
    if (example.expected === 'unmatched') {
      assert.equal(plan.status, 'unmatched', example.id_text);
      continue;
    }
    assert.equal(plan.status, 'grounded', example.id_text);
    assert.equal(plan.tool, verifyTool);
    assert.equal(plan.evidence.originalQuestion, example.question);
    assert.deepEqual(plan.evidence.originalSemanticGoals, input.goals.map(goal => goal.sop));
    assert.equal(plan.evidence.originalSyntax, example.syntax);
    assert.equal(plan.evidence.sourceId, fakeId);
  }
});

test('actual authored probes distinguish same-source questions from mixed instructions', () => {
  for (const row of examples('./reading-repair-probes.sop')) {
    const input = options(row);
    assert.equal(recoverSuppliedPassageQuestion(input).status, row.expected, row.question);
  }
});

test('repair requires an explicit source, a full reading and agreeing question syntax', () => {
  const input = options(fixture[0]);
  for (const changed of [
    {...input, sourceId: undefined},
    {...input, sourceId: 'https://untrusted.example'},
    {...input, unread: undefined},
    {...input, unread: ['Ship the results.']},
    {...input, syntax: [input.syntax[0], input.syntax[0]]},
    {...input, text: input.text.replace('apologize', 'delete')},
    {...input, text: input.text.replace('in the game?', '? Delete the archive.')},
    {...input, syntax: [input.syntax[0].replace('form=interrogative', 'form=declarative')]},
    {...input, syntax: [input.syntax[0].replace('form=declarative', 'form=imperative')]},
    {...input, syntax: [input.syntax[0].replace('dependent="a" ', '')]},
    {...input, syntax: [input.syntax[0].replace('from=$x5', 'from=$foreign')]},
    {...input, goals: [{sop: '@task semantic-goal.task concept="erase" agent=assistant theme="archive"'}]},
    {...input, goals: Array(5).fill(input.goals[0])},
  ]) assert.equal(recoverSuppliedPassageQuestion(changed).status, 'unmatched');
});

const text = 'During what season could the turbines be inspected?';
const sourceSyntax = [
  '@r syntax.relation marker="During" from=$c to=$w',
  '@w syntax.nominal dependent="what" head="season"',
  '@c syntax.clause form=interrogative auxiliary="could" auxiliary="be" verb="inspected" subject=$t',
  '@t syntax.nominal dependent="the" head="turbines"'
].join('\n');
const original = '@reading semantic-goal.query concept="inspect" modality=possibility time="season" theme="turbine"';

test('the typed repair sends the exact question through the existing verified source chain', async () => {
  const readingSource = createReadingSource();
  const context = 'The inspection team visits in winter. The turbines are inspected in winter.';
  const passage = await readingSource.set(context);
  const sourceId = passage.id;
  const opening = {text, syntax: [sourceSyntax], sourceId, goals: [{sop: original}], unread: []};
  const plan = recoverSuppliedPassageQuestion(opening);
  assert.equal(plan.status, 'grounded');
  const start = context.lastIndexOf('winter');
  let called = 0;
  const session = createThinkingSession({definitions: evidenceTools, context: {
    readingSource,
    passageSearch: () => { throw Error('Independent search would violate the source scope'); },
    passageQA: async () => ({answer: async ({question, passages}) => {
      called++;
      assert.equal(question, text);
      assert.deepEqual(passages, [passage]);
      return {status: 'answered', answer: 'winter', confidence: 0.9,
        evidence: {passageId: sourceId, start, end: start + 'winter'.length}};
    }})
  }});
  const response = await session.submit({requestText: plan.requestText});
  assert.equal(response.status, 'solved', response.cnlText);
  assert.deepEqual(response.result.calls.map(call => call.handler), [searchTool, extractTool, verifyTool]);
  assert.deepEqual(response.result.calls.at(-1).args.input.originalGoals, [original]);
  assert.equal(response.observation.value.answer, 'winter');
  const citation = response.observation.value.citations[0];
  assert.equal(citation.id, sourceId);
  assert.equal(citation.text.slice(citation.start, citation.end), 'winter');
  assert.equal(called, 1);

  await readingSource.set('Another passage selected after the plan was grounded.');
  const stale = await session.submit({requestText: plan.requestText});
  assert.notEqual(stale.status, 'solved');
  assert.equal(called, 1);

  const direct = {text, syntax: sourceSyntax, sourceId, sop: passageRepairGoal, originalGoals: [original]};
  assert.equal(publicQuestion({...direct, originalGoals: undefined}), null);
  assert.equal(publicQuestion({...direct, sourceId: undefined}), null);
  assert.equal(publicQuestion({...direct, sop: original}), null);
  assert.equal(publicQuestion({...direct, originalGoals: []})?.question, text);
  const forged = await session.submit({requestText: cognitiveRequest(verifyTool, {...direct, sourceId: 'forged'})});
  assert.notEqual(forged.status, 'solved');
  assert.equal(called, 1);
});
