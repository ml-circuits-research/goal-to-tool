import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {parseSop,validateWires} from '../../lib/sop.mjs';
import {expected,holdout,lesson,protocol} from './cases.mjs';
import {freezeText,sha256} from './freeze.mjs';
import {enumerate,expansion,grammar,readLibrary,writeLibrary} from './learn.mjs';
import {execute,nativeCompiler,readOriginal} from './native.mjs';
import {fragmentSchemas,schemaSop} from './schema.mjs';
import {install,worldFor} from './world.mjs';

test('frozen inventory retains 40 unique semantic goals and five variants',async()=>{
    const frozen=await readFile(new URL('./frozen.sop',import.meta.url),'utf8');
    assert.equal(frozen,freezeText());
    assert.equal(sha256(frozen),'bb4415bb98393770353a92601ac0e79d32c1166d070a44f24fe71c7f3e3f23f7');
    assert.equal(holdout().length,200);
    assert.equal(new Set(holdout().map(row=>row.original)).size,40);
    assert.deepEqual(validateWires(parseSop(frozen).wires,fragmentSchemas),[]);
    assert.equal(await readFile(new URL('./schema.sop',import.meta.url),'utf8'),schemaSop());
});

function setFixture(){
    const read=(effect,roles)=>({effect,args:Object.fromEntries(roles.map(role=>[role,{role}]))});
    const intersect=(left,right)=>({effect:'lf-intersect',args:{left,right}});
    const expression=intersect(intersect(read('lf-relation',['agent','topic']),read('lf-class',['theme'])),
        read('lf-threshold',['instrument','minimum']));
    return {shape:{type:'semantic-goal.query',slots:[
        {role:'concept',kind:'string',literal:'members'},
        {role:'minimum',kind:'integer'},
        ...['agent','theme','instrument','topic'].map(role=>({role,kind:'string'}))
    ]},expression,output:'QOEntities',checks:1};
}
const countFixture=()=>({shape:{type:'semantic-goal.query',slots:[
    {role:'concept',kind:'string',literal:'count'},{role:'quantity',kind:'atom',literal:'asked'},
    {role:'theme',kind:'ref'}
]},expression:{effect:'lf-count',args:{canonical:{effect:'lf-canonicalize',args:{items:{role:'theme'}}}}},
output:'integer',checks:1});

test('compound column values survive the accepted native observation boundary',async()=>{
    const world=worldFor(17,0),source=install(world);
    const entries=grammar(source.fixed),native=nativeCompiler(world,entries);
    const rel=native.operation('lf-relation',{agent:world.anchors[0],topic:world.relations[0]});
    const cls=native.operation('lf-class',{theme:world.classes[world.seed%2]});
    const limit=native.operation('lf-threshold',{instrument:world.metrics[0],minimum:4+world.seed%8});
    const pair=native.operation('lf-intersect',{left:rel,right:cls});
    const out=await execute(source,native.runRequest(native.operation('lf-intersect',{left:pair,right:limit})),protocol.limits);
    assert.equal(out.status,'solved');
    assert.deepEqual(out.value,expected(world,'set'));
    assert.ok(out.finalFact.value.$data);
});

test('closed fragment artifact preserves captures and rejects malformed shape or dataflow',()=>{
    const world=worldFor(17,0),entries=grammar(install(world).fixed);
    const fixture=[setFixture(),countFixture()];
    const sop=writeLibrary(fixture);
    assert.deepEqual(readLibrary(sop,entries),fixture);
    assert.throws(()=>readLibrary(sop.replace('checks=1','checks=1 unknown_guard="retain"'),entries),/undeclared field/);
    assert.throws(()=>readLibrary(sop.replace('capture="theme"','capture="invented"'),entries),/Invalid captured/);
    assert.throws(()=>readLibrary(sop.replace(/from=\$frag\d+/u,match=>match+' '+match),entries));
    assert.throws(()=>readLibrary(sop+'@orphan fragment.step owner=$frag1 effect="lf-class"\n',entries),/Orphan/);
    assert.throws(()=>readLibrary(sop.replace(/from=\$frag\d+/u,'from=$frag7'),entries),/Invalid fragment/);
});

test('native execution preserves constraints, scope and real changed observations',async()=>{
    const seed=119,world=worldFor(seed,0),installed=install(world),entries=grammar(installed.fixed);
    const library=readLibrary(writeLibrary([setFixture(),countFixture()]),entries);
    const original=lesson(world,'compare');
    const root=readOriginal(original);
    const candidateCount=enumerate(entries,root.wires.get('lhs'),'integer',{maxCost:2,maxCandidates:30});
    assert.ok(candidateCount.some(expression=>expression.effect==='lf-count'&&expression.args.canonical.effect==='lf-canonicalize'));
    const ordinary=expansion(original,world,[],entries);
    assert.ok(ordinary.pending.length);
    const before=await execute(installed,ordinary,protocol.limits);
    assert.equal(before.status,'blocked');
    assert.equal(before.calls.length,0);
    const values=new Set();
    for(const variant of [0,3,4]){
        const archive=worldFor(seed,variant),source=install(archive);
        const request=expansion(original,archive,library,grammar(source.fixed));
        assert.deepEqual(request.pending,[]);
        assert.ok(request.accounted.every(item=>item.used));
        const result=await execute(source,request,protocol.limits);
        assert.equal(result.status,'solved');
        assert.equal(result.value,expected(archive,'compare'));
        assert.ok(result.observations.length);
        assert.ok(result.plans.some(plan=>plan.proof));
        values.add(result.value);
    }
    assert.ok(values.size>1);
    const replacement=install({...world,seed:world.seed+2000,rows:[...world.rows,world.rows[0]]});
    const replacementRequest=expansion(original,world,library,grammar(replacement.fixed));
    const replaced=await execute(replacement,replacementRequest,protocol.limits);
    assert.equal(replaced.status,'solved');
    assert.equal(replaced.value,expected(world,'compare'));
    assert.ok(replaced.calls.every(call=>call.tool.startsWith('fixture.'+(world.seed+2000)+'.')));
    const noRelation=install({...world,relations:world.relations.slice(1)});
    const missing=await execute(noRelation,replacementRequest,protocol.limits);
    assert.notEqual(missing.status,'solved');
    assert.equal(missing.value,undefined);
    assert.ok(missing.calls.some(call=>call.args.topic===world.relations[0]));
    const modified=original.replace(/minimum=\d+/u,match=>match+' relation=before');
    const retained=expansion(modified,world,library,entries);
    assert.ok(retained.pending.some(row=>row.slots.some(slot=>slot.key==='relation')));
    assert.notEqual((await execute(installed,retained,protocol.limits)).status,'solved');
});

test('compact outcomes preserve each arm’s observed result, elapsed work and absent proofs',async()=>{
    const outcome=await readFile(new URL('./outcomes.sop',import.meta.url),'utf8');
    const {wires}=parseSop(outcome);
    assert.deepEqual(validateWires(wires,fragmentSchemas),[]);
    const cases=wires.filter(row=>row.type==='fragment-benchmark.outcome');
    assert.equal(cases.length,200);
    for(const [index,row] of cases.entries()){
        assert.equal(row.caseId,'case'+index);
        assert.equal(row.baselineStatus,'blocked');
        assert.equal(row.learnedStatus,'budget');
        assert.equal(row.baselineExpansions,2);
        assert.equal(row.learnedExpansions,2048);
        for(const arm of ['baseline','learned']){
            for(const field of ['RuntimeUs','CompileUs'])
                assert.ok(Number.isSafeInteger(row[arm+field])&&row[arm+field]>=0);
            assert.equal(JSON.parse(row[arm+'Value']),null);
            assert.deepEqual(JSON.parse(row[arm+'PlanProofs']),[]);
            assert.equal(row[arm+'Calls'],0);
            assert.equal(JSON.parse(row[arm+'Goal']).concept,'lf-compare');
        }
        assert.deepEqual(JSON.parse(row.baselineFragmentApplications),[]);
        const applications=JSON.parse(row.learnedFragmentApplications);
        assert.equal(applications.length,116);
        assert.ok(applications.every(item=>typeof item.wire==='string'&&item.checks===40));
    }
});
