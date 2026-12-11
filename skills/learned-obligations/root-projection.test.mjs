import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {loadCatalog} from '../../lib/contracts.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {lesson} from './cases.mjs';
import {parseSop,validateWires} from '../../lib/sop.mjs';
import {sha256} from './freeze.mjs';
import {expansion,grammar,readLibrary} from './learn.mjs';
import {fixture,frozenCases,freezeText,oracle,protocol} from './root-projection/cases.mjs';
import {createFragmentProjector} from './root-projection/projector.mjs';
import {schemas} from './root-projection/schema.mjs';
import {runProjected} from './root-projection/run-native.mjs';
import {install,worldFor} from './world.mjs';

const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const atomicText=await read('./root-projection/atomic.sop');
const learnedText=await read('./compression/selected.sop');
const make=(catalog,options={})=>createFragmentProjector({atomicText,learnedText,catalog,...options});
const groupRoot=original=>original.split('\n').filter(line=>line.startsWith('@group_a ')).join('\n')+'\n';

test('new projection holdout has nontrivial independent contrasts with fixed original circuits',async()=>{
    const frozen=await read('./root-projection/frozen.sop');
    assert.equal(frozen,freezeText());
    assert.equal(sha256(frozen),'e74c8a8b98af882c1bb71c0b2747180709456a254bfe3456b243d015cecd31cb');
    assert.equal(sha256(atomicText),'4653bfa37a985fbf7d72168a7ae48a1472d3f1473c560971218b1ac5816a72f5');
    const rows=frozenCases();
    assert.equal(rows.length,200);
    assert.equal(new Set(rows.map(row=>row.original)).size,40);
    for(const group of Object.values(Object.groupBy(rows,row=>row.seed))){
        assert.equal(new Set(group.map(row=>row.original)).size,1);
        const values=group.map(row=>oracle(row.original,fixture(row.seed,row.variant).world));
        assert.ok(new Set(values).size>=3&&values.includes(0)&&values.some(value=>value>0));
    }
});

test('passing only the source scope reproduces every frozen projection byte for byte',()=>{
    const identical=(left,right)=>assert.equal(JSON.stringify(left),JSON.stringify(right));
    for(const row of frozenCases()){
        const {world}=fixture(row.seed,row.variant),{fixed}=install(world);
        const scope={source:world.source,revision:world.revision};
        const entries=grammar(fixed),legacy=readLibrary(learnedText,entries);
        identical(expansion(row.original,scope,legacy,entries),expansion(row.original,world,legacy,entries));
        for(const library of ['',learnedText]){
            const projector=make(fixed,{learnedText:library});
            identical(projector.project(row.original,scope),projector.project(row.original,world));
        }
    }
});

test('identical compiler infers list, integer and ordered comparison roots through checked observations',async()=>{
    const authored=fixture(4861,0);
    const originalCompareWorld=worldFor(4119,0);
    const cases=[
        {world:authored.world,original:groupRoot(authored.original),type:'QOEntities'},
        {...authored,type:'integer'},
        {world:originalCompareWorld,original:lesson(originalCompareWorld,'compare'),type:'string'}];
    for(const {world,original,type} of cases){
        const source=install(world),projector=make(source.fixed);
        const projected=projector.project(original,world);
        assert.equal(projected.status,'projected');
        assert.equal(projected.applications.find(row=>row.wire===checkSemanticGoal(original).root).output,type);
        assert.equal(projected.consumed.length,checkSemanticGoal(original).wires.flatMap(wire=>wire.slots).length);
        const run=await runProjected(source,projected,protocol.limits);
        assert.equal(run.status,'solved');
        const actual=Array.isArray(run.value)?[...run.value].sort():run.value;
        const expected=oracle(original,world);
        assert.deepEqual(actual,Array.isArray(expected)?[...expected].sort():expected);
        assert.ok(run.observations.length&&run.finalProof.some(row=>row.kind==='want'&&row.state==='supported'));
    }
});

test('typed frontiers reject mismatches, ambiguity, cycles and any unconsumed original slots',()=>{
    const {world,original}=fixture(4861,0),source=install(world),projector=make(source.fixed);
    const unsupported=original.replace(/(@group_a .*?minimum=\d+)/u,'$1 relation=before');
    const unresolved=projector.project(unsupported,world);
    assert.equal(unresolved.status,'pending');
    assert.ok(unresolved.pending.some(row=>row.wire==='group_a'&&row.slots.some(slot=>slot.value==='before')));
    const mismatch=original.replace('concept="intersection"','concept="compare" identity=asked');
    assert.ok(projector.project(mismatch,world).pending.some(row=>row.reason==='frontier-type-mismatch'));
    assert.ok(projector.project(original,{...world,outputType:'string'}).pending.some(row=>row.reason==='frontier-type-mismatch'));
    const duplicate=atomicText+atomicText.slice(atomicText.indexOf('@intersection')).replaceAll('intersection','aliased').replace('literal="aliased"','literal="intersection"').replaceAll('@i_','@aliased_');
    const ambiguous=make(source.fixed,{atomicText:duplicate}).project(original,world);
    assert.ok(ambiguous.pending.some(row=>row.reason==='ambiguous-method'));
    const cycle=original.replace('theme=$group_a standard=$group_b','theme=$new_link standard=$group_b')
        .replace(/^@group_a .*?\n/mu,'')+'@new_link semantic-goal.query concept="intersection" theme=$join standard=$group_b\n';
    const cyclic=projector.project(cycle,world);
    assert.equal(cyclic.status,'pending');
    assert.ok(cyclic.pending.some(row=>row.reason==='cyclic-frontier'));
    assert.ok(make(source.fixed,{limits:{maxWork:1}}).project(original,world).pending.some(row=>row.reason==='projection-budget'));
});

test('selected root methods use renamed providers and real observations, respecting misses and explicit denial',async()=>{
    const initial=fixture(4861,0),changed=fixture(4861,3);
    const values=[];
    for(const {world} of [initial,changed]){
        const renamed=install({...world,seed:world.seed+2001});
        const request=make(renamed.fixed).project(initial.original,world);
        const run=await runProjected(renamed,request,protocol.limits);
        assert.equal(run.status,'solved');
        assert.equal(run.calls.length,13);
        assert.ok(run.calls.every(call=>call.tool.startsWith('fixture.'+(world.seed+2001)+'.')));
        assert.equal(run.value,oracle(initial.original,world));
        values.push(run.value);
    }
    assert.notEqual(...values);
    const {world,original}=initial,source=install(world);
    const missing=install({...world,relations:[world.relations[1]]});
    const request=make(source.fixed).project(original,world);
    assert.notEqual((await runProjected(missing,request,protocol.limits)).status,'solved');
    const blocked=loadCatalog(source.fixed).tools.find(tool=>tool.provides.some(fact=>fact.concept==='lf-threshold'));
    const denied={extend(extra){return source.extend(extra+'\n@no_threshold policy.forbid tool=$'+blocked.id+'\n');}};
    const run=await runProjected(denied,request,protocol.limits);
    assert.notEqual(run.status,'solved');
    assert.ok(run.calls.every(call=>call.tool!==blocked.name));
});

test('portable projector compiles a typed root without Node builtins or Buffer',()=>{
    const module=new URL('./root-projection/projector.mjs',import.meta.url).href;
    const {world,original}=fixture(4861,0);
    const payload={module,original,atomicText,learnedText,catalog:install(world).fixed,
        scope:{source:world.source,revision:world.revision}};
    const stdout=execFileSync(process.execPath,['--input-type=module','-e',`
        import {registerHooks} from 'node:module';
        registerHooks({resolve(specifier,context,next){
            if(specifier.startsWith('node:'))throw Error('Node builtin '+specifier);
            return next(specifier,context);
        }});
        globalThis.Buffer=undefined;
        const {module,original,scope,...declarations}=JSON.parse(process.argv[1]);
        const {createFragmentProjector}=await import(module);
        const result=createFragmentProjector(declarations).project(original,scope);
        const {status,root,applications,pending}=result;
        process.stdout.write(JSON.stringify({status,root,applications,pending}));
    `,JSON.stringify(payload)],{encoding:'utf8'});
    const {status,root,applications,pending}=JSON.parse(stdout);
    assert.equal(status,'projected');
    assert.equal(root.concept,'lf-count');
    assert.equal(root.source,payload.scope.source);
    assert.equal(root.revision,payload.scope.revision);
    assert.deepEqual(pending,[]);
    assert.deepEqual(applications.map(({wire,origin,output})=>[wire,origin,output]),[
        ['group_a','fragment','QOEntities'],['group_b','fragment','QOEntities'],
        ['join','atomic','QOEntities'],['root','fragment','integer']
    ]);
});

test('frozen outcomes preserve the actual selected proofs and receipt chain for each episode',async()=>{
    const {wires}=parseSop(await read('./root-projection/outcomes.sop'));
    assert.deepEqual(validateWires(wires,schemas),[]);
    assert.equal(wires.length,600);
    const cases=frozenCases();
    for(const [index,row] of cases.entries()){
        const episode=wires.slice(index*3,index*3+3);
        assert.ok(episode.every(record=>record.case_id==='case'+index));
        assert.deepEqual(episode.map(record=>record.arm_position),[0,1,2].map(i=>(i-index%3+3)%3));
        for(const control of episode.slice(0,2)){
            assert.equal(control.verdict,'projection-open');
            assert.equal(control.native_status,'not-submitted');
            assert.equal(control.calls,0);
            assert.deepEqual(JSON.parse(control.chosen_proofs),[]);
        }
        const learned=episode[2],world=fixture(row.seed,row.variant).world;
        assert.equal(learned.native_status,'solved');
        assert.equal(learned.verdict,'verified');
        assert.equal(JSON.parse(learned.value),oracle(row.original,world));
        assert.equal(learned.consumed_roles,18);
        assert.equal(learned.calls,13);
        assert.equal(learned.cost,13);
        assert.equal(learned.max_invocation,2048);
        assert.deepEqual(JSON.parse(learned.pending),[]);
        assert.ok(JSON.parse(learned.goal_proof).some(step=>step.kind==='want'&&step.state==='supported'));
        const applications=JSON.parse(learned.applications);
        assert.equal(applications.filter(item=>item.origin==='fragment').length,3);
        assert.equal(applications.filter(item=>item.origin==='atomic').length,1);
        const receipts=JSON.parse(learned.observations),chosen=JSON.parse(learned.chosen_proofs);
        assert.deepEqual(receipts.map(item=>item.operation),chosen.map(item=>item.operation));
        assert.ok(receipts.every(item=>item.outcome==='ok'&&item.facts.every(fact=>
            fact.source===world.source&&fact.revision===world.revision)));
        const facts=receipts.flatMap(item=>item.facts);
        assert.equal(facts.filter(fact=>fact.concept==='lf-intersect').length,5);
        assert.equal(facts.filter(fact=>fact.concept==='lf-count').length,1);
    }
});
