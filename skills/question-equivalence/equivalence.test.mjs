import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createQuestionEquivalence} from './index.mjs';

const original = {question: 'who wrote the frost garden', answer: ['Nora Flynn']};
const same = {question: 'Who wrote the Frost Garden?', answer: ['nora flynn', 'N. Flynn']};
const different = {question: 'Who wrote the Frost Garden?', answer: ['Maya Desai']};
const comparison = 'which person wrote the frost garden';

test('ranker preserves provenance for compatible duplicates and suppresses disagreements', () => {
    const result = createQuestionEquivalence([original, same]).lookup(comparison);
    assert.equal(result.status, 'equivalent');
    assert.deepEqual(result.candidates.map(row => row.recordId), ['nq-open-train:1', 'nq-open-train:2']);
    assert.equal(result.candidates[0].answer, original.answer[0]);
    assert.match(result.candidates[1].citation, /#L2$/u);
    assert.deepEqual(createQuestionEquivalence([original, different]).lookup(comparison), {
        status: 'ambiguous', candidates: []
    });
});

test('ranker withholds records for changed roles, dates, scope, entities and order', () => {
    const index = createQuestionEquivalence([original, {
        question: 'what connects glass bay to fern grove', answer: ['A bridge']
    }]);
    for (const question of [
        'who directed the frost garden',
        'who wrote the frost garden in 1992',
        'who wrote the frost garden with Nora Flynn',
        'who did not write the frost garden',
        'who wrote the fern garden',
        'what connects fern grove to glass bay'
    ]) {
        assert.deepEqual(index.lookup(question), {status: 'unmatched', candidates: []}, question);
    }
});
