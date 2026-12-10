import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createThinkingSession } from '../../lib/thinking-session.mjs';
import { evidenceTools, groundPassageQuestion, extractTool, searchTool } from '../evidence-qa/index.mjs';
import { verifyTool } from '../evidence-qa/ground.mjs';
import { createPassageDialogue, passageDialogueTools, recallTool } from './index.mjs';

const knowledgeText = await readFile(new URL('knowledge.sop', import.meta.url), 'utf8');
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
    const stage = createPassageDialogue({ knowledgeText });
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
    assert.equal(stage.ground(direct.sop, direct).status, 'grounded');
    stage.observe();
    assert.equal(stage.ground(sourceQuestion.sop, sourceQuestion).status, 'needs_input');
});

test('a named relationship can resolve the entity, but a new chain must verify the follow-up', async () => {
    for (const allowFollowup of [true, false]) {
        const { stage, chat, seed } = harness({ allowFollowup });
        const earlier = await seed();
        const plan = stage.ground(direct.sop, direct);
        assert.equal(plan.status, 'grounded');
        assert.equal(plan.evidence.resolvedText, 'Where was Herbert Wells born?');
        assert.equal(plan.evidence.previousExecution, earlier.result.executionId);
        const response = await chat.submitText(plan.requestText);
        if (allowFollowup) {
            assert.equal(response.status, 'solved', response.cnlText);
            assert.equal(response.observation.value.answer, 'Bromley');
            assert.deepEqual(response.result.calls.map(row => row.tool), [searchTool, extractTool, verifyTool]);
        } else {
            assert.notEqual(response.status, 'solved');
            assert.deepEqual(response.result.calls.map(row => row.tool), [searchTool, extractTool]);
        }
    }
});

test('an ambiguous or disagreeing reference requests a name and unsupported source scope abstains', async () => {
    const { stage, chat, seed } = harness();
    const before = await seed();
    const option = {
        text: 'Where was he born?',
        sop: '@q semantic-goal.query concept="bear" tense=past theme="Machine" location=asked',
        syntax: ['@c syntax.clause form=interrogative modifier="Where" auxiliary="was" verb="born" subject=$a\n@a syntax.nominal head="he"'],
    };
    const unclear = stage.ground(option.sop, option);
    assert.equal(unclear.status, 'needs_input');
    assert.equal(unclear.requestText, undefined);
    assert.match(unclear.message, /using their name/);
    assert.equal(stage.ground(sourceQuestion.sop, { ...sourceQuestion, text: 'Do not quote your source.' }).status, 'unmatched');
    assert.equal(stage.ground(sourceQuestion.sop, { ...sourceQuestion, text: 'Quote your source for a different answer.' }).status, 'unmatched');
    assert.equal(chat.registered.calls.length, before.result.calls.length);
});

test('it can refer to a single named subject with an explicit nonhuman type, and gender is never guessed', async () => {
    const chapter = {
        text: 'What year was the film Metropolis released?',
        sop: '@q semantic-goal.query concept="release" tense=past theme=$m time=asked\n@m semantic-goal.info concept="film" name="Metropolis"',
        syntax: ['@q syntax.clause form=interrogative verb="released" subject=$m\n@m syntax.nominal dependent="the" dependent="film" head="Metropolis"'],
    };
    const followup = {
        text: 'Where was it filmed?',
        sop: '@q semantic-goal.query concept="film" tense=past theme=$m location=asked\n@m semantic-goal.query quantity=1 animacy=nonhuman',
        syntax: ['@q syntax.clause form=interrogative modifier="Where" verb="filmed" subject=$m\n@m syntax.nominal head="it"'],
    };
    const stage = createPassageDialogue({ knowledgeText });
    const excerpt = { ...book, title: 'Metropolis (1927 film)', text: 'The film was released in 1927.' };
    const chat = createThinkingSession({ definitions: [...evidenceTools, ...passageDialogueTools],
        context: {
            passageSearch: async () => ({ search: async () => ({ passages: [excerpt] }) }),
            passageQA: async () => ({ answer: async () => ({ status: 'answered', answer: '1927', confidence: 0.98,
                evidence: { passageId: excerpt.id, start: 25, end: 29 } }) }),
        } });
    const plan = groundPassageQuestion(chapter.sop, chapter);
    const response = await chat.submitText(plan.requestText);
    assert.equal(response.status, 'solved', response.cnlText);
    stage.observe({ plan, response });
    const next = stage.ground(followup.sop, followup);
    assert.equal(next.status, 'grounded');
    assert.equal(next.evidence.resolvedText, 'Where was Metropolis filmed?');
    const inconsistent = stage.ground(followup.sop.replace('nonhuman', 'human gender=female'), {
        text: 'Where was she filmed?', syntax: [followup.syntax[0].replace('"it"', '"she"')],
    });
    assert.equal(inconsistent.status, 'needs_input');
    assert.equal(inconsistent.requestText, undefined);
});

test('supplied source recall is tied to the active passage and exact verified receipt', async () => {
    const {createReadingSource} = await import('../evidence-qa/reading-source.mjs');
    const readingSource = createReadingSource();
    const source = await readingSource.set('The Time Machine was written by Herbert Wells.');
    const start = source.text.indexOf('Herbert Wells');
    const stage = createPassageDialogue({knowledgeText, readingSource});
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
