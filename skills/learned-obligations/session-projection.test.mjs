import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {compileControls} from '../../lib/controls.mjs';
import {loadCatalog} from '../../lib/contracts.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {createMemoryJournal} from '../../lib/checkpoint.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {sha256} from './freeze.mjs';
import {fixture,oracle} from './root-projection/cases.mjs';
import {fixtureSession} from './session-projection/fixtures.mjs';
import {frozenCases,freezeText} from './session-projection/freeze.mjs';

const preference=(original,wire)=>original.replace(/\n/u,' given=$pref\n')+
    '@pref semantic-goal.preference '+wire+'\n';
const scopeOf=run=>run.result?.calls.map(call=>[call.args.source,call.args.revision,call.args.job])??[];

test('persistent ThinkingSession projects once per authorized snapshot and retains ordinary history',async()=>{
    const seed=6101,{session,original,select}=fixtureSession(seed);
    const first=await session.submit({requestText:original});
    const version=select(3);
    const second=await session.submit({requestText:original});
    for(const [index,record] of [first,second].entries()){
        const world=index?version.world:fixture(seed,0).world;
        assert.equal(record.status,'solved');
        assert.equal(record.cnlText,String(oracle(original,world)));
        assert.equal(record.originalRequestText,original);
        assert.equal(record.projection.consumed.length,18);
        assert.ok(scopeOf(record).every(([source,revision,job])=>source===world.source&&
            revision===world.revision&&job.startsWith('learned_dialogue_turn_'+(index+1)+'_')));
    }
    assert.notEqual(first.cnlText,second.cnlText);
    assert.equal(session.history.length,2);
    assert.equal(session.registered.catalog.intents.has('establish-root-projection'),false);
    assert.ok(!session.dialogue.context.domainContextText.includes('query-'));
    const exported=session.exportText();
    assert.ok(!exported.includes('rule.spec'));
    const restored=fixtureSession(seed,{revision:3}).session;
    restored.restoreText(exported);
    assert.equal((await restored.submit({requestText:original})).cnlText,second.cnlText);
});

test('operative preferences and host limits survive projected execution',async()=>{
    const {session,original}=fixtureSession(6101);
    const budget=preference(original,'concept="execution" property="max-steps" quantity=1');
    const result=await session.submit({requestText:budget});
    assert.equal(result.status,'budget');
    assert.equal(result.result.calls.length,1);
    assert.match(result.effectiveRequestText,/max-steps.+quantity=1/u);
    const [root,...tail]=budget.trimEnd().split('\n');
    const reordered=[root,...tail.reverse()].join('\n')+'\n';
    const moved=await session.submit({requestText:reordered});
    assert.equal(moved.status,'budget');
    assert.equal(moved.result.calls.length,1);
    assert.equal(compileControls(moved.effectiveRequestText).get('execution.max-steps'),1);
    const fractional=await session.submit({requestText:original,executionConstraints:{maxCost:13.5,timeBudgetMs:1.5}});
    const capWire=parseSop(fractional.effectiveRequestText).wires.find(row=>row.concept==='execution-constraints');
    assert.equal(capWire.type,'semantic-goal.attachment');
    assert.deepEqual(JSON.parse(capWire.text),{maxSteps:20,maxCost:13.5,timeBudgetMs:1.5});
    assert.equal(fractional.projection.caps.timeBudgetMs,1.5);
    const capped=await session.submit({requestText:original,executionConstraints:{maxCost:1}});
    assert.equal(capped.status,'budget');
    assert.equal(capped.result.spentCost,1);
    const unknown=original.replace(/(@group_a .*?minimum=\d+)/u,'$1 relation=before');
    const pending=await session.submit({requestText:unknown});
    assert.equal(pending.status,'needs_input');
    assert.equal(pending.effectiveRequestText,unknown);
    assert.ok(pending.projection.pending.some(row=>row.wire==='group_a'&&row.slots.some(slot=>slot.value==='before')));
    const unrelated=await session.submit({requestText:'@r semantic-goal.query concept="unrelated" identity=asked\n'});
    assert.equal(unrelated.projection,undefined);
});

test('overlay validator rejects unauthorized declarations and fails closed',async()=>{
    const fixtures=[
        {label:'policy',change:result=>({...result,catalogExtension:result.catalogExtension+
            '@bad policy.scope purpose="task" kind="write" allowed=true\n'})},
        {label:'scope',change:result=>({...result,catalogExtension:result.catalogExtension+
            '@bad kb.pattern concept="lf-count"\n@bad_goal goal.want intent=$bad order=1 pattern=$bad\n'})}
    ];
    for(const {label,change} of fixtures){
        const {session,original}=fixtureSession(6101,{modifyProjection:change});
        const response=await session.submit({requestText:original});
        assert.equal(response.status,'invalid_input',label);
        assert.match(response.cnlText,/projection could not be validated/u,label);
        assert.equal(session.registered.calls.length,0,label);
    }
});

test('paused projected turn restores by regeneration and resumes its exact journal fingerprint',async()=>{
    const journal=createMemoryJournal(),seed=6101;
    const {session,original}=fixtureSession(seed,{journal});
    const request=preference(original,'concept="execution" property="yield-after" quantity=4');
    const paused=await session.submit({requestText:request,executionConstraints:{maxSteps:15}});
    assert.equal(paused.status,'paused');
    assert.equal(paused.result.calls.length,4);
    const exported=session.exportText();
    const restored=fixtureSession(seed,{journal,revision:1}).session;
    restored.restoreText(exported);
    let answer=await restored.resume();
    while(answer.status==='paused')answer=await restored.resume();
    assert.equal(answer.status,'solved');
    assert.equal(answer.cnlText,String(oracle(original,fixture(seed,0).world)));
    assert.equal(restored.dialogue.history[0].steps,13);
    assert.ok(scopeOf(answer).every(([,revision])=>revision==='edition-0'));

    const snap=parseSop(exported).wires;
    const header=snap.find(row=>row.type==='thinking.session');
    const dialogue=parseSop(header.dialogue).wires;
    const row=dialogue.find(item=>item.type==='dialogue.turn');
    row.projection=JSON.stringify({...JSON.parse(row.projection),source:'unapproved'});
    header.dialogue=serializeCircuit(dialogue);
    const target=fixtureSession(seed,{journal}).session;
    assert.throws(()=>target.restoreText(serializeCircuit(snap)),/Scope is no longer authorized/u);
    const modified=parseSop(exported).wires,modifiedHeader=modified.find(item=>item.type==='thinking.session');
    const stored=parseSop(modifiedHeader.dialogue).wires;
    const suspended=stored.find(item=>item.type==='dialogue.suspended');
    suspended.hostMaxSteps=20;
    modifiedHeader.dialogue=serializeCircuit(stored);
    assert.throws(()=>fixtureSession(seed,{journal}).session.restoreText(serializeCircuit(modified)),/scope could not be reauthorized/u);
    const corruptedTurn=stored.find(item=>item.type==='dialogue.turn');
    const metadata=JSON.parse(corruptedTurn.projection);
    metadata.caps.maxSteps=20;
    corruptedTurn.projection=JSON.stringify(metadata);
    const modifiedRequest=parseSop(corruptedTurn.effective).wires;
    modifiedRequest.find(row=>row.concept==='execution-constraints').text=JSON.stringify(metadata.caps);
    corruptedTurn.effective=emitSemantic(modifiedRequest,{sourceText:corruptedTurn.effective});
    suspended.effective=corruptedTurn.effective;
    modifiedHeader.dialogue=serializeCircuit(stored);
    const forged=fixtureSession(seed,{journal}).session;
    forged.restoreText(serializeCircuit(modified));
    const rejected=await forged.resume();
    assert.equal(rejected.status,'invalid_checkpoint');
    assert.match(rejected.result.detail,/differs from the resumed execution/u);
    assert.equal(rejected.result.calls.length,0);
});

test('scope rebinding retains real tool registrations and ordinary denial and cancellation',async()=>{
    let projection;
    const {session,original}=fixtureSession(6101,{modifyProjection(value){projection=value;return value;}});
    const result=await session.submit({requestText:original});
    assert.equal(result.status,'solved');
    const base=session.registered.invoke;
    const scoped=base.withCatalogExtension(projection.catalogExtension);
    assert.equal(scoped.catalogSource,base.catalogSource+'\n'+projection.catalogExtension);
    assert.deepEqual(scoped.availability,base.availability);
    const mismatch=await runAgent({catalogText:scoped.catalogSource,requestText:projection.requestText,invoke:base});
    assert.equal(mismatch.status,'invalid_input');
    assert.match(mismatch.detail,/different catalog/u);
    for(const illegal of [
        '@x policy.scope purpose="task" kind="write" allowed=true',
        '@x rule.guard rule=$x order=1 operator="eq" left="a" right="a"',
        '@x fact.spec concept="fabricated" mode="receipt"',
        '@x tool.spec name="x" handler="x" kind="pure" cost=0 retries=0 idempotent=true',
        '@x type.spec name="Forged" kind="scalar" base="string"'
    ])assert.throws(()=>base.withCatalogExtension(projection.catalogExtension+illegal+'\n'),/Invalid request-scoped/u);

    const denied=fixtureSession(6101,{extendCatalog:'@no_read policy.scope purpose="task" kind="read" allowed=false\n'});
    const deniedResult=await denied.session.submit({requestText:denied.original});
    assert.notEqual(deniedResult.status,'solved');
    assert.equal(deniedResult.result.calls.length,0);
    const unavailable=fixtureSession(6101,{unavailableEffect:'lf-threshold'});
    const unavailableResult=await unavailable.session.submit({requestText:unavailable.original});
    assert.notEqual(unavailableResult.status,'solved');
    assert.equal(unavailableResult.result.calls.length,0);
    assert.ok(unavailable.session.registered.invoke.availability.some(row=>!row.available&&row.reason==='fixture source unavailable'));
    const cancelled=await session.submit({requestText:original,signal:AbortSignal.abort()});
    assert.equal(cancelled.status,'cancelled');
    assert.equal(cancelled.result.calls.length,0);
});

test('overlay dataflow cannot supply a transitive prerequisite of native authorization',async()=>{
    const {catalogText}=fixtureSession(6101,{arm:'baseline'});
    const catalog=loadCatalog(catalogText);
    const tool=catalog.tools.find(tool=>tool.provides.some(effect=>effect.concept==='lf-intersect'));
    const additional=`
@auth_need kb.pattern concept="lf-input-left-qoentities" source=?s revision=?r job=?j value=?v
@auth_goal kb.pattern concept="lf-input-right-qoentities" source=?s revision=?r job=?j value=?v
@auth_rule rule.spec name="test-native-authorization-dependent-on-input"
@auth_when rule.when rule=$auth_rule order=1 pattern=$auth_need
@auth_then rule.then rule=$auth_rule pattern=$auth_goal
@auth_policy policy.forbid tool=$${tool.id} when=$auth_goal
`.replace('@auth_policy policy.forbid tool=$'+tool.id+' when=$auth_goal',
        '@auth_condition kb.pattern concept="lf-input-right-qoentities" value=?right\n'+
        '@auth_policy policy.forbid tool=$'+tool.id+' when=$auth_condition');
    const {session,original}=fixtureSession(6101,{extendCatalog:additional});
    const rejected=await session.submit({requestText:original});
    assert.equal(rejected.status,'invalid_input');
    assert.match(rejected.cnlText,/outside the permitted dataflow interfaces/u);
});

test('projected claims cannot omit or misreport an original semantic slot',async()=>{
    const cases=[
        result=>({...result,pending:[{wire:'group_a',reason:'source-scope-unresolved'}]}),
        result=>({...result,consumed:undefined}),
        result=>({...result,consumed:result.consumed.slice(1)}),
        result=>({...result,consumed:[result.consumed[1],...result.consumed.slice(1)]}),
        result=>({...result,consumed:[{...result.consumed[0],index:999},...result.consumed.slice(1)]}),
        result=>({...result,consumed:[{...result.consumed[0],value:'wrong'},...result.consumed.slice(1)]})
    ];
    for(const modifyProjection of cases){
        const {session,original}=fixtureSession(6101,{modifyProjection});
        const rejected=await session.submit({requestText:original});
        assert.equal(rejected.status,'invalid_input');
        assert.match(rejected.cnlText,/pending semantic roles|semantic slot/u);
        assert.equal(session.registered.calls.length,0);
        assert.equal(session.history[0].status,'invalid_input');
        assert.equal(session.history[0].projection,undefined);
    }
});

test('configured projection identity and callbacks are pinned when the session opens',async()=>{
    const {session,original,requestProjection}=fixtureSession(6101);
    const pinned=requestProjection.id;
    requestProjection.id='changed';
    requestProjection.recognizes=()=>false;
    requestProjection.project=()=>{throw Error('Unbound replacement');};
    const result=await session.submit({requestText:original});
    assert.equal(result.status,'solved');
    assert.equal(result.projection.id,pinned);
    assert.equal(result.result.calls.length,13);
});

test('session freeze uses forty fresh originals and five registered-catalogue contrasts',async()=>{
    const frozen=await readFile(new URL('./session-projection/frozen.sop',import.meta.url),'utf8');
    assert.equal(frozen,freezeText());
    assert.equal(sha256(frozen),'44ea59f672595d75b77bb8cc40c093d7d0dcad978ee1ef9191cc2f7aa69a6554');
    assert.equal(new Set(frozenCases().map(row=>row.original)).size,40);
    assert.equal(frozenCases().length,200);
});
