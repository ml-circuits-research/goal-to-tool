import assert from 'node:assert/strict';
import test from 'node:test';
import {rankSemanticEvidence} from './index.mjs';
import {semanticEvidenceSearchTools} from './tool.mjs';
import {createReadingSource} from '../evidence-qa/reading-source.mjs';

const first = 'Lina followed Tomas.';
const second = 'Tomas followed Lina.';
const third = 'Garland.';
const passage = [first, second, third].join(' ');
const source = {id: 'passage', text: passage};
const sentence = (text, goals) => {
    const start = passage.indexOf(text);
    return {start, end: start + text.length, text, goals};
};
const follow = (id, agent, theme, type = 'info') =>
    '@' + id + ' semantic-goal.' + type + ' concept="follow" agent="' + agent + '" theme="' + theme + '"';
const assertions = [sentence(first, [follow('a', 'Lina', 'Tomas')]),
    sentence(second, [follow('b', 'Tomas', 'Lina')]), sentence(third)];
const question = {text: 'Did Tomas follow Lina?', sop: follow('q', 'Tomas', 'Lina', 'query')};
const rank = options => rankSemanticEvidence({source, assertions, question, ...options});
const prior = {id: source.id, start: assertions[2].start, end: assertions[2].end, turn: 4, verified: true};

test('roles distinguish equal lexical matches and keep literal ranges', () => {
    const ranked = rank();
    assert.equal(ranked.status, 'ranked');
    const [best, next, zero] = ranked.candidates;
    assert.equal(best.text, second);
    assert.equal(best.components.lexical, next.components.lexical);
    assert.equal(best.components.semantic, 1);
    assert.ok(next.components.semantic < best.components.semantic);
    assert.equal(best.score, best.components.lexical + .35);
    assert.equal(passage.slice(best.start, best.end), second);
    assert.deepEqual(zero.pedigree.sentenceSemantic, ['missing']);
    assert.equal(zero.signal, 'missing');
    assert.equal(zero.score, 0);
});

test('invalid and absent readings retain lexical candidates and explicit provenance', () => {
    const absent = rank({question: {text: 'comet'}});
    assert.equal(absent.hasSignal, false);
    assert.deepEqual(absent.candidates.map(x=>x.text), [first, second, third]);
    assert.equal(absent.candidates[0].pedigree.questionSemantic, 'missing');
    const invalid = rank({question: {text: 'Garland', sop: 'invalid'}});
    assert.equal(invalid.candidates[0].text, third);
    assert.equal(invalid.candidates[0].pedigree.questionSemantic, 'invalid');
    assert.equal(invalid.candidates[0].signal, 'matched');
});

test('history uses latest attributable verified observation and discounts by age', () => {
    for (const age of [1, 2, 3]) {
        const ranked = rank({turn: 4 + age, priorReceipts: [prior,
            {...prior, turn: 4 + age - 1, id: 'foreign'},
            {...prior, turn: 4 + age - 1, verified: false},
            {...prior, turn: 4 + age - 1, text: 'forged quote'},
            {...prior, turn: 4 + age - 1, end: passage.length + 1}]});
        assert.equal(ranked.priorReceipt.age, age);
        const hit = ranked.candidates.find(candidate => candidate.text === third);
        assert.equal(hit.components.history, 1);
        assert.equal(hit.score, .35 / age);
        assert.equal(hit.pedigree.priorReceipt.id, source.id);
    }
    assert.equal(rank({turn: 8, priorReceipts: [prior]}).priorReceipt, null);
    assert.equal(rank({turn: 4, priorReceipts: [prior]}).priorReceipt, null);
    assert.equal(rank({turn: 5, priorReceipts: [prior,
        {...prior, start: 0, end: first.length}]}).priorReceipt, null);
});

test('rejects forged offsets, out-of-order or uncovered text, and oversized bounds', () => {
    assert.equal(rank({assertions: [{...assertions[0], text: 'forged'}, ...assertions.slice(1)]}).reason,
        'invalid-sentence-range');
    assert.equal(rank({assertions: [assertions[1], assertions[0], assertions[2]]}).reason, 'non-whitespace-gap');
    assert.equal(rank({assertions: assertions.slice(0, 2)}).reason, 'non-whitespace-gap');
    assert.equal(rank({source: {id:'emoji', text:'🎯.'}, assertions: [{start: 0, end: 1, text:'\uD83C'}]}).reason,
        'invalid-sentence-range');
    assert.equal(rank({limit: 257}).reason, 'invalid-options');
});

test('native read uses host context only and detects a concurrent source change', async () => {
    const [tool] = semanticEvidenceSearchTools;
    const readingSource = createReadingSource();
    const selected = await readingSource.set(passage);
    const input = {sourceId: selected.id, text: 'comet', priorReceipts: [{...prior, id:selected.id}]};
    const observed = await tool.run(input, {readingSource, semanticEvidenceContext: async selectedSource => {
        assert.strictEqual(selectedSource, selected);
        return {assertions, turn: 5};
    }});
    assert.equal(observed.epistemic, 'candidate');
    assert.equal(observed.value.hasSignal, false);
    assert.deepEqual(observed.evidence, []);
    const changed = await tool.run(input, {readingSource, semanticEvidenceContext: async () => {
        await readingSource.set('Another source.');
        return {assertions, turn: 5};
    }});
    assert.equal(changed.status, 'invalid');
    assert.equal(changed.value.reason, 'changed-source');
});
