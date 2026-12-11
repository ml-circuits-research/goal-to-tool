import assert from 'node:assert/strict';
import test from 'node:test';
import {arenaEpisodes,createArenaWorld,evaluateArena,reviseArenaWorld} from './world.mjs';
import {runArenaEpisode} from './episode.mjs';

test('sealed worlds expose every declared capability before selecting any scoped goal',()=>{
    const world=createArenaWorld(108);
    const before=world.catalogText;
    const goals=arenaEpisodes(world);
    assert.equal(new Set(goals.map(row=>row.concept)).size,3);
    assert.ok(world.operators.some(tool=>tool.disabled));
    assert.ok(world.operators.some(tool=>tool.forbidden));
    assert.ok(world.operators.some(tool=>tool.operation==='sum'));
    assert.ok(world.operators.some(tool=>tool.concept.startsWith('unrelated-')));
    assert.ok(world.operators.filter(tool=>tool.concept==='answer-chain').length>=2);
    for(const concrete of [world.source,world.revision,...world.entities])
        assert.ok(!before.includes(concrete));
    assert.equal(world.catalogText,before);
    assert.equal(createArenaWorld(108).catalogText,before);
    assert.notEqual(createArenaWorld(10000,{split:'dev'}).source,world.source);
});

test('independent optimum counts a common prerequisite once and considers alternative producers',async()=>{
    const world=createArenaWorld(100);
    const episode=arenaEpisodes(world)[1];
    assert.equal(episode.concept,'answer-shared');
    const usable=world.operators.filter(tool=>!tool.disabled&&!tool.forbidden&&!tool.faulty);
    const price=concept=>Math.min(...usable.filter(tool=>tool.concept===concept).map(tool=>tool.cost));
    const shared=usable.find(tool=>tool.concept===episode.concept&&tool.operation==='sum');
    // The direct shortcut is prohibited in this world. The two affine
    // branches can start from one, rather than two, paid raw observations.
    const expected=price('raw-a')+price('corrected-a')+price('other-a')+shared.cost;
    assert.equal(evaluateArena(world,episode).optimum,expected);
    const result=await runArenaEpisode(world,episode);
    assert.equal(result.kind,'verified');
    assert.equal(result.spentCost,expected);
    assert.ok(result.run.calls.every(call=>usable.some(tool=>tool.name===call.tool)));
});

test('changed source values move the answer and missing or wrong receipts do not become training proofs',async()=>{
    const world=createArenaWorld(101);
    const episode=arenaEpisodes(world)[0];
    const revised=reviseArenaWorld(world,episode.entity);
    const laterEpisode=arenaEpisodes(revised)[0];
    assert.equal(world.catalogText,revised.catalogText);
    assert.notEqual(episode.requestText,laterEpisode.requestText);
    const [before,after]=await Promise.all([runArenaEpisode(world,episode),runArenaEpisode(revised,laterEpisode)]);
    assert.equal(before.kind,'verified');
    assert.equal(after.kind,'verified');
    assert.equal(after.expected.value-before.expected.value,12);
    assert.equal(after.run.facts.find(row=>row.concept===episode.concept).value,after.expected.value);
    const missing=await runArenaEpisode(world,arenaEpisodes(world)[4]);
    assert.equal(missing.kind,'censored-source-miss');
    assert.equal(missing.witness,null);
    const broken=createArenaWorld(102);
    const wrong=await runArenaEpisode(broken,arenaEpisodes(broken)[0]);
    assert.equal(wrong.status,'solved');
    assert.equal(wrong.kind,'incorrect');
    assert.equal(wrong.witness,null);
    assert.equal(wrong.run.facts.find(row=>row.concept==='answer-chain').value,wrong.expected.value+1);
    const limited=await runArenaEpisode(world,episode,{maxExpansions:1});
    assert.equal(limited.kind,'censored-budget');
    assert.equal(limited.witness,null);
});
