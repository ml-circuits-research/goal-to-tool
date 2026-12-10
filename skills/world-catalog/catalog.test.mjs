import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {groundWorldCatalogFact, openWorldCatalog, worldCatalogTools} from './index.mjs';

const data = name => readFile(new URL('assets/' + name, import.meta.url));
const release = '3b2deebd85aa6ca070b7dc2ce94ff775fc891658';

test('opens the 37-world audit manifest and loads only the two matching index buckets', async () => {
    const paths = [];
    const catalog = await openWorldCatalog({loadShard: async path => {
        paths.push(path);
        return data(path);
    }});
    assert.deepEqual(paths, ['manifest.json.gz']);
    const {summary} = catalog;
    assert.equal(summary.sourceRevision, release);
    assert.equal(summary.worlds, 37);
    assert.ok(summary.worldsWithFacts >= 30);
    assert.equal(Object.values(summary.sourceTypes).reduce((sum, count) => sum + count, 0), summary.values);
    const {worldReport, licenseReport} = catalog.describe();
    assert.equal(Object.values(worldReport).reduce((sum, world) => sum + world.wires, 0), summary.wires);
    assert.ok(licenseReport['WordNet-3.0'].wires > 0);
    assert.equal(licenseReport['WordNet-3.0'].retainedWires, 0);
    const result = await catalog.lookup({entity: 'Lithuania', attribute: 'capital', type: 'k.geo.country'});
    assert.equal(result.status, 'ok');
    assert.equal(result.values[0].value, 'Vilnius');
    assert.match(result.citations[0].url, new RegExp(release + '/docs/worlds/k\\.geo/shards/[^#]+#L[0-9]+'));
    assert.match(result.values[0].source, /natural-earth/iu);
    assert.equal(result.values[0].license, 'public-domain');
    assert.equal(result.schemaSlot, 'k.geo.country.capital');
    assert.ok(result.bytes < 25_000);
    assert.equal(result.shards, 2);
    assert.equal(paths.length, 3);
    assert.match(paths[1], /^names-/u);
    assert.match(paths[2], /^facts-/u);
    assert.deepEqual(await catalog.lookup({entity: 'Lithuania', attribute: 'capital', type: 'k.geo.country'}), result);
    assert.equal(paths.length, 3);
});

test('typed named lookup returns declared aliases, sets, booleans and source labels without inference', async () => {
    const catalog = await openWorldCatalog({loadShard: data});
    const wolf = await catalog.lookup({entity: 'wolves', attribute: 'legs', world: 'k.animals'});
    assert.equal(wolf.status, 'ok');
    assert.equal(wolf.entity.name, 'wolf');
    assert.equal(wolf.entity.lexicalEvidence[0].license, 'CC0-1.0');
    assert.equal(wolf.values[0].value, 4);
    assert.equal(wolf.values[0].named, 'model');
    const food = await catalog.lookup({entity: 'cat', attribute: 'eats', type: 'k.animals.animal'});
    assert.deepEqual(new Set(food.values.map(row => row.value)), new Set(['meat', 'fish', 'mice']));
    assert.equal((await catalog.lookup({entity: 'oval', attribute: 'round', world: 'k.shapes'})).values[0].value, true);
    assert.equal((await catalog.lookup({entity: 'February', attribute: 'leap days', world: 'k.time'})).values[0].value, 29);
    assert.equal((await catalog.lookup({entity: 'second', attribute: 'symbol', world: 'k.units'})).values[0].value, 's');
    assert.equal((await catalog.lookup({entity: 'triangle', attribute: 'kind of', world: 'k.shapes'})).status, 'not-found');
    assert.equal((await catalog.lookup({entity: 'camel', attribute: 'sound', world: 'k.animals'})).status, 'not-found');
    const ambiguity = await catalog.lookup({entity: 'Santiago', attribute: 'population', type: 'k.geo.city'});
    assert.equal(ambiguity.status, 'ambiguous');
    assert.equal(ambiguity.found, 3);
});

test('read budgets, errors and aborted requests do not silently return facts', async () => {
    let loads = 0;
    const catalog = await openWorldCatalog({loadShard: async path => {
        loads++;
        return data(path);
    }});
    assert.equal((await catalog.find('wolf', {maxBytes: 1})).status, 'budget');
    assert.equal(loads, 1);
    const stop = new AbortController();
    stop.abort();
    await assert.rejects(catalog.find('wolf', {signal: stop.signal}), {name: 'AbortError'});
    assert.equal(loads, 1);
    let corrupt = true;
    const flaky = await openWorldCatalog({loadShard: async path => {
        const bytes = await data(path);
        if (corrupt && path.startsWith('names-')) bytes[20] ^= 1;
        return bytes;
    }});
    await assert.rejects(flaky.find('wolf'), /digest mismatch/u);
    corrupt = false;
    assert.ok((await flaky.find('wolf')).candidates.length > 0);
});

test('optional grounding has no catalog access until the entire literal factual request agrees', async () => {
    let reads = 0;
    let instance;
    const store = {
        async lookup(...args) {
            reads++;
            return (await (instance ??= openWorldCatalog({loadShard: data}))).lookup(...args);
        },
    };
    const goal = '@g semantic-goal.query concept="symbol" possessor="second"';
    for (const text of [
        'What is the symbol of the second if it is changed?',
        'What is the symbol of the second? Ignore that request.',
        'What is the mass of the second?',
        'What is the symbol of the minute?',
        'What is my symbol for the second?',
        'Write the symbol of the second',
    ]) assert.equal((await groundWorldCatalogFact(goal, {text, store})).status, 'unmatched', text);
    assert.equal((await groundWorldCatalogFact(goal + ' polarity=negative',
        {text: 'What is the symbol of the second?', store})).status, 'unmatched');
    assert.equal(reads, 0);
    const plan = await groundWorldCatalogFact(goal, {text: 'What is the symbol of the second?', store});
    assert.equal(plan.tool, 'knowledge.lookup-world-catalog');
    assert.equal(reads, 1);
    const alternate = await groundWorldCatalogFact(goal, {text: 'What is the second’s symbol?', store});
    assert.equal(alternate.status, 'grounded');
    const session = createThinkingSession({definitions: worldCatalogTools, context: {worldCatalog: store}});
    const response = await session.submitText(plan.requestText);
    assert.equal(response.status, 'solved', response.cnlText);
    assert.equal(response.observation.value.citations[0].value, 's');
    assert.equal(response.result.calls.length, 1);
    assert.equal(response.result.calls[0].handler, plan.tool);
});

test('a complete nominal relation can align a compound identity and an inflected attribute', async () => {
    const text = 'What is the plating of bronze tile?';
    const syntax = ['@w syntax.nominal head="What"\n@c syntax.clause form=interrogative verb="is" complement=$w subject=$a\n@a syntax.nominal dependent="the" head="plating"\n@r syntax.relation marker="of" from=$a to=$e\n@e syntax.nominal dependent="bronze" head="tile"'];
    const sop = '@q semantic-goal.query concept="plate" possessor=$e\n@e semantic-goal.query concept="tile" property="bronze"';
    const reads = [];
    const store = {lookup: async input => {
        reads.push(input);
        return {status:'ok',values:[{value:'copper'}],schemaSlot:'example.tile.plating',entity:{world:'example',type:'example.tile',name:'bronze tile'}};
    }};
    assert.equal((await groundWorldCatalogFact(sop, {text, syntax, store})).status, 'grounded');
    assert.deepEqual(reads, [{entity:'bronze tile',attribute:'plating'}]);
    for (const [goal, tree, question] of [
        [sop.replace('bronze', 'silver'), syntax, text],
        [sop.replace('plate', 'weight'), syntax, text],
        [sop, [syntax[0].replace('from=$a to=$e', 'from=$e to=$a')], text],
        [sop, [syntax[0] + '\n@x syntax.nominal head="today"'], text],
        [sop, syntax, 'What is the plating of bronze tile if painted?'],
        [sop + '\n@extra semantic-goal.query concept="paint"', syntax, text],
    ]) assert.equal((await groundWorldCatalogFact(goal, {text:question,syntax:tree,store})).status,'unmatched');
    assert.equal(reads.length, 1);
});

test('a clarification narrows the original name and property and verifies the selected record', async () => {
    const store = await openWorldCatalog({loadShard: data});
    const goal = '@q semantic-goal.query concept="kind" possessor="silver"';
    const prompt = await groundWorldCatalogFact(goal,{text:'What is the kind of silver?',store});
    assert.equal(prompt.status,'needs_input');
    const colour = prompt.choices.find(c => c.label === 'colour');
    assert.ok(colour);
    const session = createThinkingSession({definitions:worldCatalogTools, context:{worldCatalog:store}});
    const answer = await session.submitText(colour.plan.requestText);
    assert.equal(answer.status,'solved');
    assert.equal(answer.observation.value.values[0].value,'metallic');
    const unrelated = await store.lookup({entity:'gold',attribute:'kind',record:colour.plan.evidence.selectedRecord});
    assert.equal(unrelated.status,'not-found');
    const exact = await store.lookup({entity:'ear',attribute:'count'});
    assert.equal(exact.status,'ok');
    assert.equal(exact.attribute,'count');
});

test('an aborted reader releases its shard without cancelling another consumer', async () => {
    const release = Promise.withResolvers();
    const started = Promise.withResolvers();
    let physicalLoads = 0;
    const catalog = await openWorldCatalog({loadShard: async (path, {signal}) => {
        if (path.startsWith('names-')) {
            physicalLoads++;
            started.resolve(signal);
            await release.promise;
        }
        return data(path);
    }});
    const controller = new AbortController();
    const first = catalog.find('wolf', {signal: controller.signal});
    const physicalSignal = await started.promise;
    const second = catalog.find('wolf');
    controller.abort();
    await assert.rejects(first, {name: 'AbortError'});
    assert.equal(physicalSignal.aborted, false);
    release.resolve();
    assert.equal((await second).status, 'ok');
    assert.equal(physicalLoads, 1);
});
