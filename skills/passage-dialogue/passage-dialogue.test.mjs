import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createThinkingSession } from '../../lib/thinking-session.mjs';
import { evidenceTools, groundPassageQuestion, extractTool, searchTool } from '../evidence-qa/index.mjs';
import { verifyTool } from '../evidence-qa/ground.mjs';
import { createPassageDialogue, passageDialogueTools, recallTool } from './index.mjs';

const prior = {
    text: 'Who wrote The Time Machine?',
    sop: '@q semantic-goal.query concept="write" tense=past agent=asked theme=$b\n@b semantic-goal.info name="The" name="Time" name="Machine"',
    syntax: ['@a syntax.nominal head="Who"\n@c syntax.clause form=interrogative verb="wrote" subject=$a complement=$b\n@b syntax.nominal dependent="The" dependent="Time" head="Machine"'],
};
const direct = {
    text: 'Where was the author born?',
    sop: '@q semantic-goal.query concept="bear" tense=past theme=$a location=asked\n@a semantic-goal.query concept="author"',
    syntax: ['@c syntax.clause form=interrogative modifier="Where" auxiliary="was" verb="born" subject=$a\n@a syntax.nominal dependent="the" head="author"'],
};
const sourceQuestion = {
    text: 'Quote your source.',
    sop: '@q semantic-goal.task concept="quote" agent=assistant theme=$s\n@s semantic-goal.query concept="source" possessor=assistant',
    syntax: ['@q syntax.clause form=imperative verb="Quote" complement=$s\n@s syntax.nominal dependent="your" head="source"'],
};
const book = {
    id: 'simplewiki:1:lead', title: 'The Time Machine', url: 'https://example.test/book',
    source: 'Controlled test passage', license: 'CC BY-SA 3.0', snapshot: '20231101.simple',
    text: 'This story is an example used to test source continuity in the dialogue tool. The Time Machine was written by Herbert Wells.',
};
const author = {
    id: 'simplewiki:2:lead', title: 'Herbert Wells', url: 'https://example.test/author', source: 'Controlled test passage',
    text: 'Herbert Wells was born at Bromley. The example tests a literal supporting span.',
};

function harness({ allowFollowup = true } = {}) {
    const stage = createPassageDialogue();
    const chat = createThinkingSession({
        definitions: [...evidenceTools, ...passageDialogueTools],
        context: {
            passageDialogue: stage,
            passageSearch: async () => ({ async search(question) {
                return { passages: [question === prior.text ? book : author], complete: true };
            } }),
            passageQA: async () => ({ async answer({ question, passages }) {
                const answer = question === prior.text ? 'Herbert Wells' : 'Bromley';
                if (question !== prior.text && !allowFollowup) return { status: 'abstained' };
                const [passage] = passages;
                const start = passage.text.indexOf(answer);
                return { status: 'answered', answer, confidence: 0.96,
                    evidence: { passageId: passage.id, start, end: start + answer.length } };
            } }),
        },
    });
    async function seed() {
        const plan = groundPassageQuestion(prior.sop, prior);
        const response = await chat.submitText(plan.requestText);
        assert.equal(response.status, 'solved', response.cnlText);
        stage.observe({ plan, response });
        return response;
    }
    return { stage, chat, seed };
}

test('source recall reads one recorded citation and quotes unchanged source text', async () => {
    const { stage, chat, seed } = harness();
    assert.equal(stage.ground(sourceQuestion.sop, sourceQuestion).status, 'needs_input');
    await seed();
    const plan = stage.ground(sourceQuestion.sop, sourceQuestion);
    assert.equal(plan.status, 'grounded');
    assert.equal(plan.tool, recallTool);
    const response = await chat.submitText(plan.requestText);
    assert.equal(response.status, 'solved', response.cnlText);
    assert.deepEqual(response.result.calls.map(row => row.tool), [recallTool]);
    const [citation] = response.observation.value.citations;
    assert.equal(citation.text.slice(citation.start, citation.end), 'Herbert Wells');
    assert.equal(citation.text, book.text.slice(citation.excerptStart));
    assert.equal(citation.license, 'CC BY-SA 3.0');
    assert.match(response.cnlText, /The Time Machine/);
    assert.ok(response.cnlText.includes(book.url));
    stage.observe({ plan, response });
    assert.equal(stage.ground(direct.sop, direct).status, 'unmatched');
    stage.observe();
    assert.equal(stage.ground(sourceQuestion.sop, sourceQuestion).status, 'needs_input');
});

test('source recall never replaces an unresolved owner, while a named new target still verifies', async () => {
    const { stage, chat, seed } = harness();
    await seed();
    assert.equal(stage.ground(direct.sop, direct).status, 'unmatched');
    const explicit = {
        ...direct,
        text: 'Where was Herbert Wells born?',
        sop: direct.sop.replace('concept="author"', 'name="Herbert" name="Wells"'),
    };
    const plan = groundPassageQuestion(explicit.sop, explicit);
    assert.equal(plan.evidence.originalSemanticGoal, explicit.sop);
    const response = await chat.submitText(plan.requestText);
    assert.equal(response.status, 'solved', response.cnlText);
    assert.equal(response.observation.value.answer, 'Bromley');
    assert.deepEqual(response.result.calls.map(row => row.tool), [searchTool, extractTool, verifyTool]);
});

test('an unresolved reference and unsupported citation scope do not dispatch reads', async () => {
    const { stage, chat, seed } = harness();
    const before = await seed();
    const option = {
        text: 'Where was he born?',
        sop: '@q semantic-goal.query concept="bear" tense=past theme="Machine" location=asked',
        syntax: ['@c syntax.clause form=interrogative modifier="Where" auxiliary="was" verb="born" subject=$a\n@a syntax.nominal head="he"'],
    };
    const unclear = stage.ground(option.sop, option);
    assert.equal(unclear.status, 'unmatched');
    assert.equal(unclear.requestText, undefined);
    assert.equal(stage.ground(sourceQuestion.sop, { ...sourceQuestion, text: 'Do not quote your source.' }).status, 'unmatched');
    assert.equal(stage.ground(sourceQuestion.sop, { ...sourceQuestion, text: 'Quote your source for a different answer.' }).status, 'unmatched');
    assert.equal(chat.registered.calls.length, before.result.calls.length);
});

test('supplied source recall is tied to the active passage and exact verified receipt', async () => {
    const {createReadingSource} = await import('../evidence-qa/reading-source.mjs');
    const readingSource = createReadingSource();
    const source = await readingSource.set('The Time Machine was written by Herbert Wells.');
    const start = source.text.indexOf('Herbert Wells');
    const stage = createPassageDialogue({readingSource});
    const chat = createThinkingSession({
        definitions: [...evidenceTools, ...passageDialogueTools],
        context: {readingSource, passageDialogue: stage, passageQA: async () => ({
            answer: async () => ({status: 'answered', answer: 'Herbert Wells', confidence: 0.97,
                evidence: {passageId: source.id, start, end: start + 'Herbert Wells'.length}})
        })}
    });
    const plan = groundPassageQuestion(prior.sop, {...prior, sourceId: source.id});
    const response = await chat.submitText(plan.requestText);
    assert.equal(response.status, 'solved');
    stage.observe({plan, response});
    const recall = stage.ground(sourceQuestion.sop, sourceQuestion);
    assert.equal(recall.status, 'grounded');
    const observed = await chat.submitText(recall.requestText);
    assert.equal(observed.observation.value.citations[0].sourceType, 'user');
    assert.equal(observed.observation.value.citations[0].url, '#reading-source');
    await readingSource.set('Another passage.');
    assert.equal(stage.readSource('citation_1'), null);
    assert.equal(stage.ground(sourceQuestion.sop, sourceQuestion).status, 'needs_input');
});
