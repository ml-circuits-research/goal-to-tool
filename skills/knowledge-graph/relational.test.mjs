import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {runAgent} from '../../lib/engine.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {unboxData} from '../../lib/terms.mjs';
import {buildToolCatalog,cognitiveResult} from '../../tools/default/catalog.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {graphRelationalRequest,graphRelationalTools} from './relational.mjs';
import {createGraphRelationalStrategy} from './relational-strategy.mjs';
import {openGraphStore} from './store.mjs';
import frozen from './relational-panel.mjs';

const declarations=await readFile(new URL('relational-goals.sop',import.meta.url),'utf8');
const path=process.env.SOP_WIKIDATA5M_SQLITE;
const key=(id,hashes)=>({source:'wikidata5m',...hashes,id});
function create(graphStore,definitions=graphRelationalTools,limits){
    const generated=buildToolCatalog(definitions);
    const compiled={...generated,catalogText:generated.catalogText+declarations};
    return createThinkingSession({definitions,compiled,context:{graphStore},runOptions:{limits}});
}
const getFacts=(response,concept)=>response.result.facts.filter(row=>row.concept===concept);
const sources=response=>getFacts(response,'observed-property-result').map(fact=>unboxData(fact.answer));

test('frozen source-generated 2–4 hop goals bind exact intermediate identities and row citations',
    {skip:!path},async t=>{
    const graphStore=openGraphStore(path,{expectedGraph:frozen.hashes.graph,expectedAliases:frozen.hashes.aliases});
    t.after(()=>graphStore.close());
    const [resolve,read]=graphRelationalTools;
    const providers=[{...resolve,name:'provider.seed'},{...read,name:'provider.link'}];
    for(const {id,entity,steps} of frozen.panel){
        const request=graphRelationalRequest({entity,fields:steps.map(step=>step.field)});
        const response=await create(graphStore,providers).submitText(request);
        assert.equal(response.status,'solved',id+': '+response.cnlText);
        assert.equal(response.result.calls[0].tool,'provider.seed',id);
        assert.deepEqual(response.result.calls.slice(1).map(call=>call.args),steps.map(step=>({
            subject:key(step.subject,frozen.hashes),field:step.field})),id);
        assert.deepEqual(sources(response).map(answer=>({
            targets:answer.values.map(value=>value.identity.id),rows:answer.citations.map(row=>row.row)
        })),steps.map(({targets,rows})=>({targets,rows})),id);
        const root=response.result.assessments.at(-1).objective.trace.find(row=>row.kind==='want'&&row.state==='supported');
        assert.equal(root?.support.length,1,id);
    }
});

test('a missing or ambiguous identity, ambiguous relation, or multi-valued intermediate cannot pick an owner',
    {skip:!path},async t=>{
    const graphStore=openGraphStore(path);
    t.after(()=>graphStore.close());
    for(const fixture of [
        {entity:'unregistered-local-entity-Z078RT',fields:['P50','P27'],calls:1},
        {entity:'Hamlet',fields:['P50','P27'],calls:1,ambiguous:['Q41567','Q3333989']},
        {entity:'Q41567',fields:['author','P27'],calls:2,ambiguous:['P50','P676']},
        {entity:'Q47152',fields:['P106','P27'],calls:2},
        {entity:'Q41567',fields:['P50','P1962'],calls:3},
    ]){
        const response=await create(graphStore).submitText(graphRelationalRequest(fixture));
        assert.notEqual(response.status,'solved',fixture.entity);
        assert.equal(response.result.calls.length,fixture.calls,fixture.entity);
        if(fixture.ambiguous) {
            const stopped=cognitiveResult(response.result,response.result.calls.at(-1).tool);
            assert.equal(stopped.status,'not-found');
            assert.deepEqual(stopped.value.candidates.map(row=>row.id),fixture.ambiguous);
        }

    }
});

test('miss removes only the exact attempted action, and a supplied intermediate removes the now-proven obligation',
    {skip:!path},async t=>{
    const graphStore=openGraphStore(path);
    t.after(()=>graphStore.close());
    const [resolve,read]=graphRelationalTools;
    const empty=semanticTool({...read,name:'alternate.empty',cost:0.1,resultMode:undefined,
        async run(){return result({},'No matching evidence in the alternate index.',{status:'not-found'});}});
    const request=graphRelationalRequest({entity:'Q41567',fields:['P50','P27']});
    const named=await create(graphStore).submitText(graphRelationalRequest({entity:'The Hobbit',fields:['P50','P27']}));
    assert.equal(named.status,'solved',named.cnlText);
    const sourceReceipt=cognitiveResult(named.result,resolve.name);
    assert.equal(sourceReceipt.evidence[0].entity,'Q74287');
    assert.equal(sourceReceipt.evidence[0].sourceRevision,frozen.hashes.aliases);
    const response=await create(graphStore,[resolve,read,empty]).submitText(request);
    assert.equal(response.status,'solved');
    assert.deepEqual(response.result.calls.filter(row=>row.tool==='alternate.empty').map(row=>row.args.field),['P50','P27']);
    assert.equal(cognitiveResult(response.result,'alternate.empty').status,'not-found');
    const first=sources(response)[0];
    const seed=key('Q41567',frozen.hashes);
    const intermediate=first.values[0].identity;
    const supplied=serializeNativeFacts([
        {concept:'public-source-entity',name:'Q41567',source:'wikidata5m',identity:seed},
        {concept:'observed-property-target',subject:seed,field:'P50',target:intermediate}
    ]);
    const {catalogText,invoke}=create(graphStore).registered;
    const withEvidence=await runAgent({catalogText,invoke,requestText:request,domainContextText:supplied});
    assert.equal(withEvidence.status,'solved',withEvidence.detail);
    assert.deepEqual(withEvidence.calls.map(row=>row.args),[{subject:intermediate,field:'P27'}]);
    assert.deepEqual(sources({result:withEvidence}).at(-1),sources(response).at(-1));
    const strategy=createGraphRelationalStrategy(declarations);
    const presentation=strategy.readResult({status:withEvidence.status,effectiveRequestText:request,result:withEvidence},
        {catalog:create(graphStore).registered.catalog});
    assert.deepEqual(presentation.supplied.map(row=>row.concept).sort(),['observed-property-target','public-source-entity']);
    assert.deepEqual(presentation.observation.value.citations.map(row=>row.predicate),['P27']);
    const tampered=structuredClone(response);
    const terminal=tampered.result.history.find(item=>item.fact.concept==='observed-property-result'&&item.fact.field==='P27');
    terminal.fact.answer=terminal.fact.subject;
    const rejected=strategy.readResult(tampered,{catalog:create(graphStore,[resolve,read,empty]).registered.catalog});
    assert.equal(rejected.observation,undefined);
    assert.match(rejected.presentation,/verified final result/);
    assert.ok(rejected.citations.every(row=>row.predicate!=='P27'));
    const pointed=await create(graphStore).submitText(graphRelationalRequest({entity:intermediate,fields:['P27']}));
    assert.deepEqual(pointed.result.calls.map(row=>row.args),[{subject:intermediate,field:'P27'}]);
});

const fakeHashes={graph:'a'.repeat(64),aliases:'b'.repeat(64)};
function fixtureStore(middle='Q2'){
    const targets=new Map([['Q1:P1',middle],['Q2:P2','Q1'],['Q3:P2','Q4'],
        ['Q1:P3','Q5'],['Q5:P4','Q1'],['Q1:P5','Q6']]);
    return {
        snapshot:{hashes:fakeHashes},
        resolveEntity:()=>({status:'ok',record:{id:'Q1'}}),
        lookup({entity,attribute}){
            const id=targets.get(entity+':'+attribute);
            return id?{status:'ok',complete:true,entity:{id:entity},relation:{id:attribute},values:[{id,aliases:[id]}],
                citations:[{id:entity+':'+attribute,title:'Fixture',url:'https://example.com/edges',sourceRevision:fakeHashes.graph,
                    subject:entity,predicate:attribute,object:id,row:1}]}:{status:'not-found'};
        },
    };
}
test('changed observations determine subsequent parameters, finite revisits reuse proof, and self-referencing goals fail',async()=>{
    const input=graphRelationalRequest({entity:'Q1',fields:['P1','P2']});
    for(const [middle,end] of [['Q2','Q1'],['Q3','Q4']]){
        const response=await create(fixtureStore(middle)).submitText(input);
        assert.equal(response.status,'solved',response.cnlText);
        assert.equal(response.result.calls.at(-1).args.subject.id,middle);
        assert.equal(sources(response).at(-1).values[0].identity.id,end);
    }
    const bounded=await create(fixtureStore(),graphRelationalTools,{maxSteps:2}).submitText(input);
    assert.equal(bounded.status,'budget');
    assert.equal(bounded.result.calls.length,2);
    const repeat=await create(fixtureStore()).submitText(graphRelationalRequest({entity:'Q1',fields:['P1','P2','P1']}));
    assert.equal(repeat.status,'solved',repeat.cnlText);
    assert.equal(repeat.result.calls.length,3);
    const five=graphRelationalRequest({entity:'Q1',fields:['P1','P2','P3','P4','P5']});
    const forwarded=await create(fixtureStore()).submitText(five);
    assert.equal(forwarded.status,'solved',forwarded.cnlText);
    assert.deepEqual(forwarded.result.calls.slice(1).map(({args})=>[args.subject.id,args.field]),
        [['Q1','P1'],['Q2','P2'],['Q1','P3'],['Q5','P4'],['Q1','P5']]);
    assert.equal(sources(forwarded).at(-1).values[0].identity.id,'Q6');
    const interrupted=await create(fixtureStore(),graphRelationalTools,{maxSteps:5}).submitText(five);
    assert.equal(interrupted.status,'budget');
    assert.equal(interrupted.result.calls.length,5);
    assert.equal(graphRelationalRequest({entity:'Q1',fields:['P1',,'P2']}),null);
    const cycle='@g semantic-goal.task concept="answer.observed-property" agent=assistant property="P1" topic=$own\n'+
        '@own semantic-goal.query concept="observed-property-target" possessor=$own property="P2"\n';
    const failed=await create(fixtureStore()).submitText(cycle);
    assert.notEqual(failed.status,'solved');
    assert.equal(failed.result?.calls?.length??0,0);
    const stale=await create(fixtureStore()).submitText(graphRelationalRequest({entity:{...key('Q1',fakeHashes),graph:'c'.repeat(64)},fields:['P1']}));
    assert.notEqual(stale.status,'solved');
    assert.equal(sources(stale).length,0);
});

test('alias inspection follows the description relation declared by the installed SOP',
    {skip:!path},async t=>{
    const store=openGraphStore(path);
    t.after(()=>store.close());
    const source=await readFile(new URL('alias-investigation.sop',import.meta.url),'utf8');
    const request=graphRelationalRequest({entity:'Hamlet',fields:['P50','P27']});
    const observe=async investigationText=>{
        const strategy=createGraphRelationalStrategy(declarations,{investigationText});
        const built=buildToolCatalog(strategy.tools);
        const session=createThinkingSession({definitions:strategy.tools,
            compiled:{...built,catalogText:built.catalogText+strategy.catalogText},context:{graphStore:store}});
        const response=await session.submitText(request);
        assert.equal(response.status,'blocked',response.cnlText);
        const discovery=response.result.assessments.find(row=>row.investigation).investigation;
        const receipt=response.result.facts.find(row=>row.concept==='source-entity-options');
        const display=strategy.readResult(response,{catalog:session.registered.catalog});
        const options=unboxData(receipt.inspection);
        assert.deepEqual(options.candidates.map(row=>row.id),['Q41567','Q3333989']);
        assert.match(display.presentation,/Q41567.*Q3333989/u);
        return {discovery,receipt,display};
    };
    for(const relation of ['P31','P50']){
        const {discovery,receipt,display}=await observe(source.replace('descriptionField="P31"','descriptionField="'+relation+'"'));
        assert.equal(discovery.demand.descriptionField,relation);
        assert.equal(receipt.descriptionField,relation);
        assert.ok(display.citations.some(row=>row.subject==='Q41567'&&row.predicate===relation&&row.candidateEvidence));
        assert.ok(display.citations.every(row=>!row.predicate||row.predicate===relation));
    }
});
