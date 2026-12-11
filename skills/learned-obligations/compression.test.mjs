import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {loadCatalog} from '../../lib/contracts.mjs';
import {parseSop,validateWires} from '../../lib/sop.mjs';
import {expected,lesson,protocol as v3} from './cases.mjs';
import {sha256} from './freeze.mjs';
import {expansion,grammar,readLibrary,writeLibrary} from './learn.mjs';
import {execute,readOriginal} from './native.mjs';
import {archiveSha256,frozenCases,frozenSha256,freezeText,protocol,selectedSha256} from './compression/freeze.mjs';
import {selectLibrary} from './compression/selection.mjs';
import {install,worldFor} from './world.mjs';
import {evidenceSchema} from './compression/evidence.mjs';

const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const fixture=worldFor(119,0);
const entries=grammar(install(fixture).fixed);
const archive=await read('./library.sop');
const frozenSelection=await read('./compression/selected.sop');

test('structural compression preserves archive and freeze and is invariant to candidate order',async()=>{
    assert.equal(sha256(archive),archiveSha256);
    const panel=await read('./compression/frozen.sop');
    assert.equal(sha256(panel),frozenSha256);
    assert.equal(panel,freezeText());
    const cases=frozenCases();
    const ids=new Set(cases.map(row=>row.seed));
    assert.equal(new Set(cases.map(row=>row.original)).size,40);
    assert.equal(cases.length,200);
    assert.ok([...v3.fitSeeds,...v3.heldoutSeeds].every(seed=>!ids.has(seed)));
    const complete=readLibrary(archive,entries);
    const choice=selectLibrary(archive,entries);
    assert.equal(choice.library,frozenSelection);
    assert.equal(sha256(choice.library),selectedSha256);
    assert.equal(choice.archiveCount,58);
    assert.equal(choice.selectedCount,2);
    assert.deepEqual(choice.coverage.map(row=>[row.cost,row.operations,row.verifiedExpressions]),
        [[5,5,12],[2,2,46]]);
    const reorder=writeLibrary([...complete].reverse());
    assert.deepEqual(selectLibrary(reorder,[...entries].reverse()),choice);
    assert.throws(()=>selectLibrary(archive.replace('checks=40','checks=40 unknown_guard="x"'),entries),/undeclared field/);
    const other=structuredClone(complete.find(template=>template.output==='integer'));
    other.shape.slots.find(slot=>slot.role==='concept').literal='distinct-count-purpose';
    const separate=selectLibrary(writeLibrary([...complete,other]),entries);
    assert.equal(separate.selectedCount,3);
});

test('compressed expressions replan from changed or missing records through renamed providers',async()=>{
    const library=readLibrary(frozenSelection,entries),original=lesson(fixture,'compare');
    const values=new Set();
    for(const variant of [0,3,4]){
        const archive=worldFor(119,variant);
        // Keep the original snapshot and data. Rename every provider and flip
        // catalog enumeration order independently of the original request.
        const providerSeed=archive.seed+2001;
        const source=install({...archive,seed:providerSeed});
        const request=expansion(original,archive,library,grammar(source.fixed));
        assert.equal(request.fired.length,4);
        assert.deepEqual(request.pending,[]);
        const result=await execute(source,request,protocol.limits);
        assert.equal(result.status,'solved');
        assert.equal(result.value,expected(archive,'compare'));
        assert.ok(result.calls.every(call=>call.tool.startsWith('fixture.'+providerSeed+'.')));
        assert.ok(result.plans.length>1&&result.plans.some(plan=>plan.proof));
        values.add(result.value);
    }
    assert.ok(values.size>1);
    const source=install({...fixture,relations:fixture.relations.slice(1)});
    const request=expansion(original,fixture,library,entries);
    const missing=await execute(source,request,protocol.limits);
    assert.notEqual(missing.status,'solved');
    assert.equal(missing.value,undefined);
    assert.ok(missing.calls.some(call=>call.args.topic===fixture.relations[0]));
});

test('closed scope and ordinary policy can prevent selected-method execution',async()=>{
    const library=readLibrary(frozenSelection,entries),original=lesson(fixture,'compare');
    const source=install(fixture);
    const unsupported=original.replace(/minimum=\d+/u,match=>match+' relation=before');
    const unresolved=expansion(unsupported,fixture,library,entries);
    assert.ok(unresolved.pending.some(row=>row.slots.some(slot=>slot.key==='relation')));
    assert.notEqual((await execute(source,unresolved,protocol.limits)).status,'solved');
    const restricted=loadCatalog(source.fixed).tools.find(tool=>tool.provides.some(fact=>fact.concept==='lf-threshold'));
    const denied={extend(extra){
        return source.extend(extra+'\n@no_threshold policy.forbid tool=$'+restricted.id+'\n');
    }};
    const request=expansion(original,fixture,library,entries);
    const result=await execute(denied,request,protocol.limits);
    assert.notEqual(result.status,'solved');
    assert.equal(result.value,undefined);
    assert.ok(result.calls.every(call=>call.tool!==restricted.name));
});

test('committed outcomes tie selected native claims to actual observations for each contrast',async()=>{
    const {wires}=parseSop(await read('./compression/outcomes.sop'));
    assert.deepEqual(validateWires(wires,evidenceSchema),[]);
    assert.equal(wires.length,600);
    for(const [index] of frozenCases().entries()){
        const arms=wires.slice(index*3,index*3+3);
        assert.ok(arms.every(row=>row.case_id==='case'+index));
        assert.deepEqual(arms.map(row=>row.arm_position),[0,1,2].map(i=>(i-index%3+3)%3));
        const selected=arms.find(row=>row.arm==='selected');
        assert.equal(selected.native_status,'solved');
        assert.equal(JSON.parse(selected.value),selected.expected);
        assert.equal(JSON.parse(selected.applications).length,4);
        assert.ok(JSON.parse(selected.goal_proof).some(row=>row.kind==='want'&&row.state==='supported'));
        const receipts=JSON.parse(selected.observations),claims=JSON.parse(selected.chosen_proofs);
        assert.equal(receipts.length,selected.calls);
        assert.deepEqual(receipts.map(row=>row.operation),claims.map(row=>row.operation));
        const facts=receipts.flatMap(row=>row.facts);
        assert.equal(facts.filter(fact=>fact.concept==='lf-count').length,2);
        assert.equal(facts.filter(fact=>fact.concept==='lf-intersect').length,4);
        assert.ok(facts.some(fact=>fact.concept==='lf-compare'&&fact.value===selected.expected));
    }
});

test('separate selected-arm budget audit verifies actual costs at the frozen limits',async()=>{
    const outcomes=parseSop(await read('./compression/outcomes.sop')).wires.filter(row=>row.arm==='selected');
    const {wires}=parseSop(await read('./compression/budget-audit.sop'));
    assert.deepEqual(validateWires(wires,evidenceSchema),[]);
    assert.equal(wires.length,outcomes.length);
    for(const [index,row] of wires.entries()){
        assert.equal(row.case_id,outcomes[index].case_id);
        assert.equal(row.calls,15);
        assert.equal(row.cost,15);
        assert.equal(row.total_expansions,outcomes[index].expansions);
        assert.ok(row.planner_invocations>1);
        assert.ok(row.max_invocation_expansions>0&&row.max_invocation_expansions<=protocol.limits.planner.maxExpansions);
    }
});

test('changed threshold and ordered operands change the answer with the same source rows',async()=>{
    const world=worldFor(2520,0),source=install(world),contracts=grammar(source.fixed);
    const library=readLibrary(frozenSelection,contracts),original=lesson(world,'compare');
    const raised=original.replace(/(@first .*?minimum=)\d+/u,(_,prefix)=>prefix+'99');
    const swapped=original.replace('theme=$lhs standard=$rhs','theme=$rhs standard=$lhs');
    function independentlyCount(sop){
        const graph=readOriginal(sop);
        const slots=id=>Object.fromEntries(graph.wires.get(id).slots.map(row=>[row.key,row.value]));
        const root=slots(graph.root);
        return [root.theme,root.standard].map(operand=>{
            const group=slots(slots(operand.$ref).theme.$ref);
            return world.rows.filter(row=>row.classKey===group.theme&&row.metrics[group.instrument]>=group.minimum&&
                row.links.some(([anchor,relation])=>anchor===group.agent&&relation===group.topic)).length;
        });
    }
    const counts=[original,raised,swapped].map(independentlyCount);
    assert.ok(counts[0][0]>counts[0][1]);
    assert.deepEqual(counts[1],[0,counts[0][1]]);
    assert.deepEqual(counts[2],[counts[0][1],counts[0][0]]);
    for(const [index,sop] of [original,raised,swapped].entries()){
        const [left,right]=counts[index],wanted=left===right?'equal':left<right?'right':'left';
        const request=expansion(sop,world,library,contracts);
        assert.deepEqual(request.pending,[]);
        const actual=await execute(source,request,protocol.limits);
        assert.equal(actual.status,'solved');
        assert.equal(actual.value,wanted);
        assert.ok(actual.calls.some(call=>call.args.left===left&&call.args.right===right));
    }
});
