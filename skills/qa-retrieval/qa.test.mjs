import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {zipSync, unzipSync} from 'fflate';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildQuestionIndex} from './build.mjs';
import {createQuestionGrounder, isQuestionCandidate, loadQuestionIndex, qaTools} from './index.mjs';

test('offline build is deterministic and the loader enforces the training snapshot identity', async t => {
    const folder = await mkdtemp(join(tmpdir(), 'qa-index-'));
    t.after(() => rm(folder, {recursive: true, force: true}));
    const path = join(folder, 'questions.zip');
    const first = await buildQuestionIndex(path);
    assert.deepEqual(await buildQuestionIndex(path), first);
    assert.equal(first.rows, 87925);
    assert.ok(first.bytes < 15 * 1024 * 1024);
    const bytes = await readFile(path), index = await loadQuestionIndex(bytes);
    assert.equal(index.size, first.rows);
    const files = unzipSync(bytes);
    files['NQ-open.train.jsonl'][0] = 0;
    await assert.rejects(loadQuestionIndex(zipSync(files)), /pinned Natural Questions Open training index/u);
});

test('standalone questions retrieve only confirmed exact or literal grammatical equivalents', async t => {
    const folder = await mkdtemp(join(tmpdir(), 'qa-behavior-'));
    t.after(() => rm(folder, {recursive: true, force: true}));
    const path = join(folder, 'questions.zip');
    await buildQuestionIndex(path);
    const index = await loadQuestionIndex(await readFile(path));
    const {input} = qaTools[0].sample;
    const ground = createQuestionGrounder(index);
    assert.equal(isQuestionCandidate(input.sop, input.text), true);
    assert.equal(ground(input.sop.replace('query', 'task'), {text: input.text}).status, 'unmatched');
    assert.equal(ground(input.sop + ' given=$a\n@a semantic-goal.info concept="history"', {text: input.text}).status, 'unmatched');
    assert.equal(ground(input.sop, {text: input.text + '? And where did they film a sequel?'}).status, 'unmatched');

    const positives = [
        ['Could you tell me “where did they film hot tub time machine?”', 'Fernie Alpine Resort'],
        ['Who is the author of the song I drive your truck?', 'Jimmy Yeary'],
        ["What is Farmington New Mexico's population?", '41,629'],
        ['In what year did the Christmas story come out?', '1983'],
    ];
    for (const [text, answer] of positives) {
        assert.equal(index.lookup(text, {exactOnly: true}).status, 'unmatched', text);
        const reply = index.lookup(text);
        assert.equal(reply.match, 'paraphrase', text);
        assert.equal(reply.answer, answer, text);
    }

    const changed = ['when did the roman empire invade the huns', 'what is farmington new mexico’s population in 1900',
        'who did not write the song i drive your truck', 'who published the song i drive your truck',
        'in what year did the christmas story sequel come out'];
    for (const text of changed) {
        assert.notEqual(index.lookup(text).status, 'answered', text);
    }
    const related = index.lookup('which person wrote the song i drive your truck');
    assert.equal(related.status, 'related');
    assert.equal(related.sourceQuestion, 'who wrote the song i drive your truck');
    assert.equal('answer' in related, false);
    assert.equal(isQuestionCandidate(input.sop, 'who is currently the president of france'), false);

    const session = createThinkingSession({definitions: qaTools, context: {questionIndex: index}});
    const plan = ground(input.sop, {text: input.text});
    const reply = await session.submit({requestText: plan.requestText});
    assert.equal(reply.status, 'solved');
    assert.equal(reply.observation.value.match, 'exact');
    assert.equal(reply.observation.value.answer, 'Fernie Alpine Resort');
    assert.equal(reply.observation.value.recordId, 'nq-open-train:1');
    assert.match(reply.observation.evidence[0].citation, /\/NQ-open\.train\.jsonl#L1$/u);
    assert.equal(reply.cnlText, 'The training annotation lists “Fernie Alpine Resort”. Source Natural Questions Open (train).');
});
