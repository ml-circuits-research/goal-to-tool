import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {buildPassageQA} from './build.mjs';

test('offline reader grounds exact offsets and abstains on missing roles and dates', async context => {
    const directory = await mkdtemp(join(tmpdir(), 'passage-qa-test-'));
    context.after(() => rm(directory, {recursive:true, force:true}));
    await buildPassageQA(directory);
    const {openPassageQA} = await import(pathToFileURL(join(directory, 'passage-qa.mjs')));
    const assets = await readFile(join(directory, 'passage-qa-assets.zip'));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = () => { throw Error('Unexpected network request'); };
    const passage = {
        id: 'programme',
        text: 'The film was directed by Nora Flynn. Jean-Paul Roy wrote the screenplay.',
        source: 'Festival programme',
        title: 'Winter season',
        url: 'https://example.org/programme'
    };
    const ask = (reader, question, text = passage.text) => reader.answer({
        question, passages: [{...passage, text}]
    });
    try {
        const reader = await openPassageQA({assets});
        try {
            const found = await ask(reader, 'Who directed the film?');
            assert.equal(found.status, 'answered');
            assert.equal(found.answer, 'Nora Flynn');
            assert.deepEqual(found.evidence, {
                passageId: passage.id, source: passage.source, title: passage.title, url: passage.url,
                start: passage.text.indexOf(found.answer), end: passage.text.indexOf(found.answer) + found.answer.length,
                text: found.answer
            });
            assert.equal((await ask(reader, 'Who directed the film?', 'Nora Flynn wrote the screenplay. Jean-Paul Roy edited it.')).status, 'abstained');
            const selected = {...passage, sourceType:'user',
                id:'user-passage:sha256:' + createHash('sha256').update(passage.text).digest('hex')};
            const answer = await reader.answer({question:'Who directed the film?',passages:[selected]});
            assert.equal(answer.answer, found.answer);
            assert.deepEqual(answer.evidence, {...found.evidence,passageId:selected.id});
            assert.equal(answer.strategy, undefined);
            const changed = {...selected,text:'Nora Flynn wrote the screenplay. Jean-Paul Roy edited it.'};
            const mismatch = await reader.focusAnswer({question:'Who directed the film?',passages:[changed]});
            assert.equal(mismatch.reason, 'ineligible-selected-source');
            assert.equal(mismatch.strategy, undefined);
            assert.equal((await ask(reader, 'Who was mayor in 2001?', 'Nora Flynn was mayor in 2002.')).reason, 'missing-context');
            assert.equal((await ask(reader, 'When did Nora direct the film?', 'Nora won an award in 2019. She graduated in 2015.')).status, 'abstained');
            assert.equal((await reader.answer({question: 'Who directed the film?', passages: [passage, passage]})).reason, 'input-budget');
            const controller = new AbortController();
            controller.abort();
            await assert.rejects(reader.answer({question: 'Who directed the film?', passages: [passage]}, {
                signal: controller.signal
            }), {name: 'AbortError'});
        } finally {
            await reader.close();
        }
    } finally {
        globalThis.fetch = originalFetch;
    }
});
