import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {strToU8, zipSync} from 'fflate';
import {readZipFiles} from '../../knowledge/zip-files.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {answerWorldFact, groundWorldFact, loadWorldFactsZip, worldFactTools} from './index.mjs';

const bytes = await readFile(new URL('assets/world-facts.zip', import.meta.url));
const store = await loadWorldFactsZip(bytes);
const fields = query => '@q semantic-goal.query ' + query;
const fact = query => answerWorldFact(fields(query), {store});
const grounded = query => groundWorldFact(fields(query), {store});
const values = reply => reply.value.values.map(row => row.value);

test('typed projections resolve the upstream registry, named aliases, and real source lines', async () => {
    const quantity = 'concept="have" tense=present agent=$e theme=$a\n@e semantic-goal.query concept="insect" quantity=several\n@a semantic-goal.query concept="leg" quantity=asked';
    const lookup = fact(quantity);
    assert.equal(lookup.value.scope, 'class');
    assert.deepEqual(values(lookup), [6]);
    assert.equal(lookup.value.schemaSlot, 'k.animals.class.legs');
    assert.match(lookup.evidence[0].url, /classes\.sop#L\d+$/u);
    assert.equal(lookup.evidence[0].named, 'model');
    assert.equal(lookup.evidence[0].license, 'CC0-1.0');
    const session = createThinkingSession({definitions: worldFactTools, context: {worldFacts: store}});
    const plan = grounded(quantity);
    const receipt = await session.submitText(plan.requestText);
    assert.equal(receipt.status, 'solved');
    assert.deepEqual(receipt.result.calls.map(call => call.handler), ['knowledge.lookup-world-fact']);
    assert.deepEqual(receipt.observation.value.citations, lookup.evidence);
    assert.equal(grounded('concept="round" polarity=asked theme="ellipses"').evidence.entity, 'oval');
    assert.equal(values(fact('concept="round" polarity=asked theme="rectangle"'))[0], false);
    assert.equal(values(fact('concept="opposite" possessor="orange"'))[0], 'blue');
});

test('typical animal values and derived shape values keep their scope and attribution', () => {
    const food = fact('concept="eat" agent="parrot" theme=asked');
    assert.equal(food.value.scope, 'typical');
    assert.equal(food.epistemic, 'summary');
    assert.ok(food.evidence.every(row => row.named === 'model' && !row.derived));
    const broader = fact('concept="kind_of" possessor="cube"');
    assert.deepEqual(values(broader), ['cuboid']);
    assert.ok(broader.evidence.every(row => row.derived && row.ruleUrl && /rule k\.kinds\.up/u.test(row.source)));
    const importedPremise = fact('concept="kind_of" possessor="triangle"');
    assert.equal(importedPremise.status, 'not-found');
    assert.equal(importedPremise.complete, false);
    assert.equal(store.lookup('k.colours.colour', 'orange', 'complement')[0].value, 'blue');
});

test('missing, ambiguous, unrelated, and qualified requests do not assert facts', () => {
    assert.equal(grounded('concept="covering" possessor="worm"').status, 'unmatched');
    assert.equal(fact('concept="sound" possessor="unmapped"').status, 'not-found');
    for (const query of [
        'concept="legs" possessor=user',
        'concept="edge" quantity=several possessor="cube"',
        'concept="live" agent="elephant" location=asked frequency="always"',
        'concept="eat" agent=$e theme=asked\n@e semantic-goal.query concept="parrot" quantity=all',
        'concept="eat" agent=$e theme=asked\n@e semantic-goal.query concept="parrot" property="ill"',
        'concept="eat" agent="parrot" theme=asked tense=future',
        'concept="eat" agent="parrot" theme=asked source="Wikipedia"',
        'concept="eat" agent="parrot" theme=asked\n@q2 semantic-goal.task concept="delete" theme="notes"',
        'concept="eat" agent="parrot" theme=asked\n@q2 semantic-goal.query concept="be"',
        'concept="eat" agent="parrot" theme=asked polarity=negative',
        'concept="have" agent="cube" theme=$a\n@a semantic-goal.query concept="face" quantity=1',
        'concept="round" polarity=asked theme="ellipse" certainty=uncertain',
    ]) assert.equal(grounded(query).status, 'unmatched', query);
    assert.throws(() => {
        const controller = new AbortController();
        controller.abort();
        answerWorldFact(fields('concept="round" polarity=asked theme="ellipse"'), {store, signal: controller.signal});
    }, {name: 'AbortError'});
});

test('legacy ZIP metadata and current archive produce identical public receipts', async () => {
    const files = await readZipFiles(bytes, {maxBytes: 2_000_000, maxFiles: 5});
    files.set('registry.sop', files.get('registry.sop').replaceAll(' declared_by=', ' declaredBy='));
    files.set('facts.sop', files.get('facts.sop').replaceAll(' upstream_id=', ' upstreamId=')
        .replaceAll(' rule_url=', ' ruleUrl='));
    const legacy = await loadWorldFactsZip(zipSync(Object.fromEntries(
        [...files].map(([name, text]) => [name, strToU8(text)]))));
    const sop = fields('concept="kind_of" possessor="cube"');
    assert.deepEqual(legacy.counts, store.counts);
    assert.deepEqual(answerWorldFact(sop, {store: legacy}), answerWorldFact(sop, {store}));
});
