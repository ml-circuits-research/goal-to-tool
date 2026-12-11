import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {unboxData} from '../../lib/terms.mjs';
import {buildToolCatalog,registerToolDefinitions} from '../../tools/default/catalog.mjs';
import {createTypedComparisonStrategy} from './index.mjs';

const local=name=>readFile(new URL(name,import.meta.url),'utf8');
const strategy=createTypedComparisonStrategy({catalogText:await local('goal.sop'),dimensionText:await local('dimensions.sop')});
const question=(left,right)=>'@g semantic-goal.query concept="old" more="old" tense=present polarity=asked'+
    ' theme="'+left+'" standard="'+right+'"';
const lookup=rows=>({lookup({entity,attribute}){
    assert.equal(attribute,'birth_year');
    const value=rows[entity];
    if(value===undefined)return {status:'not-found'};
    if(Array.isArray(value))return {status:'ambiguous'};
    const citation={id:'test-'+entity,title:'Fixture',source:'fixture',url:'https://example.test/'+entity,sourceRevision:'snapshot-1'};
    return {status:'ok',entity:{id:citation.id,name:entity},attribute,values:[{value,...citation}]};
}});
async function run(sop,rows,{rename=false,preference=true,extend="",adjust=tools=>tools,limits,domainContextText,signal}={}){
    const plan=strategy.project(sop);
    assert.equal(plan?.evidence.originalSemanticGoal,sop);
    const definitions=adjust(strategy.tools.map((tool,index)=>rename?{...tool,name:'test.operation'+index}:tool));
    const generated=buildToolCatalog(definitions);
    const session=createThinkingSession({definitions,compiled:{...generated,catalogText:generated.catalogText+strategy.catalogText+extend},
        context:{openMeasurementCatalog:()=>lookup(rows)},runOptions:{limits,signal}});
    const request=preference?plan.requestText:plan.requestText.replace(' given=$partial_frontier','')
        .replace(/^@partial_frontier.*\n/mu,'');
    const response=await session.submit({requestText:request,domainContextText});
    return {response,catalog:session.registered.catalog,view:strategy.present(response,{catalog:session.registered.catalog})};
}

test('one unchanged semantic goal picks substituted contracts and responds to changed source values',async()=>{
    const sop=question('Aster','Rowan');
    for(const [rows,holds] of [
        [{Aster:'1 BCE',Rowan:'1 CE'},true],
        [{Aster:'1200 CE',Rowan:'1199 CE'},false]
    ]){
        const {response,view}=await run(sop,rows,{rename:true});
        assert.equal(response.status,'solved');
        assert.equal(view.observation.value.answer.holds,holds);
        assert.deepEqual(view.observation.value.citations.map(c=>c.recordId),['test-Aster','test-Rowan']);
        const concrete=response.result.calls.at(-1);
        assert.equal(concrete.args.first.reported,rows.Aster);
        assert.equal(concrete.args.second.reported,rows.Rowan);
        assert.ok(response.result.calls.every(call=>call.handler.startsWith('test.operation')));
    }
});

test('overlapping year intervals, missing and ambiguous names do not acquire a comparison proof',async()=>{
    const sop=question('Aster','Rowan');
    for(const rows of [{Aster:'1942 CE',Rowan:'1942 CE'},{Aster:'1942 CE'},{Aster:'1942 CE',Rowan:['1931 CE','1977 CE']}]){
        const {response,view}=await run(sop,rows);
        assert.notEqual(response.status,'solved');
        assert.equal(view.openGoal,true);
        assert.equal(view.observation,undefined);
        assert.equal(view.citations.length,typeof rows.Rowan==='string'?2:1);
        assert.doesNotMatch(view.presentation,/^(Yes|No)\./u);
    }
});

test('unsupported dimensions, historical scope, negative emphasis and unrelated roles stay out',()=>{
    for(const sop of [
        question('Aster','Rowan').replace('tense=present','tense=past'),
        question('Aster','Rowan').replace('standard=', 'time=1942 standard='),
        question('Aster','Rowan').replace('polarity=asked','polarity=negative'),
        question('Aster','Rowan').replace('standard=','location="London" standard='),
        question('Aster','Rowan').replaceAll('"old"','"large"')
    ])assert.equal(strategy.project(sop),null,sop);
});

test('source vocabulary conforms to the upstream schema',
    {skip:!process.env.SOP_GRAPH_UPSTREAM_SCHEMA},async()=>{
        const {pathToFileURL}=await import('node:url');
        const {checkSchema,checkCircuit,loadSchema}=await import(pathToFileURL(process.env.SOP_GRAPH_UPSTREAM_SCHEMA).href);
        const schema=await local('schema.sop');
        assert.deepEqual(checkSchema(schema),[]);
        assert.deepEqual(checkCircuit(await local('dimensions.sop'),loadSchema(schema)),[]);
    });

test('opt-in bounded frontier reads the same confirmed operand regardless of which sibling is missing',async()=>{
    for(const [left,right] of [['Aster','Rowan'],['Rowan','Aster']]){
        const {response,view}=await run(question(left,right),{Aster:'1942 CE'});
        assert.equal(response.status,'blocked');
        assert.equal(view.openGoal,true);
        assert.deepEqual(view.citations.map(row=>row.recordId),['test-Aster']);
        assert.deepEqual(new Set(response.result.calls.map(row=>row.args.selector)),new Set(['Aster','Rowan']));
    }
    const sop=question('Rowan','Aster');
    const off=await run(sop,{Aster:'1942 CE'},{preference:false});
    assert.equal(off.view,null);
    assert.equal(off.response.result.calls.length,1);
    const bounded=await run(sop,{Aster:'1942 CE'},{limits:{maxSteps:1}});
    assert.ok(bounded.response.result.calls.length<=1);
    assert.equal(bounded.view,null);
});

test('the frontier stays closed when the root provider is forbidden or absent',async()=>{
    const sop=question('Rowan','Aster');
    const rows={Aster:'1942 CE'};
    const blocked=[
        {extend:'@ban policy.forbid tool=$tool_reason_compare_source_measurements purpose="task"\n'},
        {adjust:tools=>tools.map(tool=>tool.kind==='pure'?{...tool,observedFacts:tool.observedFacts.map(effect=>
            ({...effect,provide:false}))}:tool)}
    ];
    for(const config of blocked){
        const {response,view}=await run(sop,rows,config);
        assert.equal(response.status,'blocked');
        assert.equal(response.result.calls.length,0);
        assert.equal(view,null);
    }
});

test('the frontier reuses supplied premises and respects cancellation and bounded search',async()=>{
    const sop=question('Rowan','Aster');
    const observed=await run(question('Aster','Rowan'),{Aster:'1942 CE'});
    const premise=observed.response.result.facts.find(row=>row.concept==='source-measurement'&&row.selector==='Aster');
    const generated=buildToolCatalog(strategy.tools);
    const compiled={...generated,catalogText:generated.catalogText+strategy.catalogText};
    const known={...premise,operand:unboxData(premise.operand)};
    for(const [rows,status] of [[{},'blocked'],[{Rowan:'1950 CE'},'solved']]){
        const {invoke,catalog}=registerToolDefinitions(strategy.tools,{compiled,context:{openMeasurementCatalog:()=>lookup(rows)}});
        const requestText=strategy.project(sop).requestText;
        const reused=await runAgent({catalogText:compiled.catalogText,requestText,domainContextText:serializeNativeFacts([known]),invoke});
        assert.equal(reused.status,status);
        assert.deepEqual(reused.calls.filter(call=>call.args.selector).map(row=>row.args.selector),['Rowan']);
        const view=strategy.present({status:reused.status,result:reused,effectiveRequestText:requestText},{catalog});
        assert.deepEqual(view.supplied.map(row=>[row.source,row.selector]),[['context','Aster']]);
        if(status==='blocked'){
            assert.equal(view.openGoal,true);
            assert.match(view.presentation,/Aster.*1942 CE.*supplied value/u);
            assert.deepEqual(view.citations,[]);
        }else{
            assert.equal(view.observation.value.answer.holds,false);
            assert.match(view.observation.summary,/Using the supplied measurement, no/u);
            assert.deepEqual(view.observation.value.citations.map(row=>row.recordId),['test-Rowan']);
        }
    }
    for(const limits of [{maxCost:1},{timeBudgetMs:1}]){
        const bounded=await run(sop,{Aster:'1942 CE'},{limits});
        assert.notEqual(bounded.response.status,'solved');
        assert.ok(!bounded.response.result.calls.some(row=>row.args.selector==='Aster'));
    }
    const controller=new AbortController();
    controller.abort();
    const canceled=await run(sop,{Aster:'1942 CE'},{signal:controller.signal});
    assert.notEqual(canceled.response.status,'solved');
    assert.equal(canceled.response.result.calls.length,0);
});

test('a role depending on a missing observation cannot be guessed by the partial frontier',async()=>{
    const sop=question('Rowan','Aster');
    const adjusted=tools=>tools.map(tool=>{
        if(tool.kind!=='pure')return tool;
        return {...tool,parameterNeeds:[tool.parameterNeeds[0],
            {concept:'source-measurement',parameters:{selector:'unresolvedSelector',dimension:'dimension',operand:'second'}}],
            parameters:[...tool.parameters,{name:'unresolvedSelector',datatype:'string'}]};
    });
    const {response}=await run(sop,{Aster:'1942 CE'},{adjust:adjusted});
    assert.equal(response.status,'blocked');
    assert.ok(!response.result.calls.some(row=>row.args.selector==='Aster'));
});

test('the renderer fails closed on a mismatched tool call, a damaged receipt, or an altered wanted root',async()=>{
    const {response,catalog,view}=await run(question('Aster','Rowan'),{Aster:'1942 CE',Rowan:'1950 CE'});
    assert.ok(view.observation);
    for(const damage of [
        changed=>{changed.result.calls.find(call=>call.args.selector).args.selector='Other';},
        changed=>{changed.result.observations.at(-1).text='damaged';},
        changed=>{changed.result.calls.at(-1).operation='different-operation';},
        changed=>{changed.result.assessments.at(-1).objective.trace.find(row=>row.kind==='want').parent='other-task';}
    ]){
        const changed=structuredClone(response);
        damage(changed);
        assert.equal(strategy.present(changed,{catalog}),null);
    }
});

test('one established record never predates itself at year precision',async()=>{
    const {response,view}=await run(question('Aster','Aster'),{Aster:'1942 CE'});
    assert.equal(response.status,'solved');
    assert.equal(view.observation.value.answer.holds,false);
    assert.equal(view.observation.value.answer.order,'equal');
    assert.equal(view.observation.value.citations.length,1);
});
