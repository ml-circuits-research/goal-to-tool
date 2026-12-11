import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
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
async function run(sop,rows,{rename=false,preference=true,extend="",adjust=tools=>tools,limits,domainContextText,signal,openMeasurementCatalog=()=>lookup(rows),selectedStrategy=strategy}={}){
    const plan=selectedStrategy.project(sop);
    assert.equal(plan?.evidence.originalSemanticGoal,sop);
    const definitions=adjust(selectedStrategy.tools.map((tool,index)=>rename?{...tool,name:'test.operation'+index}:tool));
    const generated=buildToolCatalog(definitions);
    const session=createThinkingSession({definitions,compiled:{...generated,catalogText:generated.catalogText+selectedStrategy.catalogText+extend},
        context:{openMeasurementCatalog},runOptions:{limits,signal}});
    const request=preference?plan.requestText:plan.requestText.replace(' given=$partial_frontier','')
        .replace(/^@partial_frontier.*\n/mu,'');
    const response=await session.submit({requestText:request,domainContextText});
    return {response,catalog:session.registered.catalog,view:selectedStrategy.present(response,{catalog:session.registered.catalog})};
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


const selection=(left,right,concept='oldest')=>'@g semantic-goal.query concept="'+concept+'" property=$list\n'+
    '@list semantic-goal.query either=$left either=$right\n'+
    '@left semantic-goal.query name="'+left+'"\n@right semantic-goal.query name="'+right+'"\n';

test('binary selection combines two verified measurements, preserving direction and provider independence',async()=>{
    const unchanged=selection('Aster','Rowan');
    for(const [sop,rows,winner] of [
        [unchanged,{Aster:'1832 CE',Rowan:'1833 CE'},'Aster'],
        [unchanged,{Aster:'1839 CE',Rowan:'1833 CE'},'Rowan'],
        [selection('Rowan','Aster','youngest'),{Aster:'1839 CE',Rowan:'1833 CE'},'Aster']
    ]){
        const {response,view}=await run(sop,rows,{rename:true});
        assert.equal(response.status,'solved');
        assert.equal(view.observation.value.answer.winner,winner);
        assert.equal(view.observation.value.citations.length,2);
        assert.ok(response.result.calls.every(call=>call.tool.startsWith('test.operation')));
        assert.ok(response.result.calls.at(-1).args.first.reported);
    }
    for(const rows of [{Aster:'1832 CE'},{Aster:'1832 CE',Rowan:'1832 CE'}]){
        const {response,view}=await run(unchanged,rows);
        assert.equal(response.status,'blocked');
        assert.equal(view.openGoal,true);
        assert.equal(view.observation,undefined);
    }
});

test('exact equal point measurements do not select an arbitrary winner',async()=>{
    const sop='@g semantic-goal.query concept="have" tense=present agent=asked theme=$scale\n'+
        '@scale semantic-goal.query concept="elevation" property=$list most="great"\n'+
        '@list semantic-goal.query either="Aster" either="Rowan"\n';
    const openMeasurementCatalog=()=>({lookup({entity,attribute}){
        assert.equal(attribute,'elevation');
        const citation={id:entity,url:'https://example.test/'+entity,source:'fixture',sourceRevision:'snapshot-1'};
        return {status:'ok',attribute,entity:{id:entity,name:entity},values:[{...citation,value:140}]};
    }});
    const {response,view}=await run(sop,{},{openMeasurementCatalog});
    assert.equal(response.status,'blocked');
    assert.equal(view.openGoal,true);
    assert.equal(view.observation,undefined);
    assert.match(view.presentation,/Aster.*140 m.*Rowan.*140 m.*unique extreme/u);
});

test('binary selection retains all constraints and can reuse one trusted premise',async()=>{
    const sop=selection('Aster','Rowan');
    for(const rejected of [
        '@g semantic-goal.query concept="oldest" theme=asked',
        sop.replace('either=$left','either="Third" either=$left'),
        sop.replace('property=$list','time=1900 property=$list'),
        sop.replace('name="Aster"','name="Aster" quantity=1'),
        sop.replace('property=$list','inferred="yes" property=$list')
    ])assert.equal(strategy.project(rejected),null,rejected);
    const first=await run(sop,{Aster:'1740 CE'});
    const premise=first.response.result.facts.find(row=>row.concept==='source-measurement'&&row.selector==='Aster');
    const domainContextText=serializeNativeFacts([{...premise,operand:unboxData(premise.operand)}]);
    const generated=buildToolCatalog(strategy.tools);
    const compiled={...generated,catalogText:generated.catalogText+strategy.catalogText};
    const {invoke,catalog}=registerToolDefinitions(strategy.tools,{compiled,context:{openMeasurementCatalog:()=>lookup({Rowan:'1758 CE'})}});
    const requestText=strategy.project(sop).requestText;
    const result=await runAgent({catalogText:compiled.catalogText,requestText,domainContextText,invoke});
    assert.equal(result.status,'solved');
    const view=strategy.present({status:result.status,result,effectiveRequestText:requestText},{catalog});
    assert.equal(view.observation.value.answer.winner,'Aster');
    assert.deepEqual(view.observation.value.citations.map(row=>row.recordId),['test-Rowan']);
    assert.deepEqual(result.calls.filter(row=>row.args.selector).map(row=>row.args.selector),['Rowan']);
    assert.match(view.observation.summary,/Using the supplied measurement, Aster/u);
});


test('nominal sibling patterns keep the class in the native request and require source class evidence',async()=>{
    const graph=(reverse=false)=>'@q semantic-goal.query concept="city" '+
        (reverse?'property=$measure property=$choices':'property=$choices property=$measure')+'\n'+
        '@choices semantic-goal.query either="Aster" either="Rowan"\n'+
        '@measure semantic-goal.query concept="have" tense=present '+(reverse?'agent=$q ':'')+'theme=$elevation\n'+
        '@elevation semantic-goal.query concept="elevation" most="high"\n';
    const openMeasurementCatalog=()=>({lookup({entity,attribute}){
        assert.equal(attribute,'elevation');
        const citation={id:entity,url:'https://example.test/'+entity,source:'fixture',sourceRevision:'snapshot-1'};
        const world='k.city-records',type='k.city-records.city';
        return {status:'ok',attribute,entity:{id:entity,name:entity,world,type},
            entityScope:{world,type,sourceRevision:'snapshot-1',inventory:'1'.repeat(64),citation},
            values:[{...citation,value:entity==='Aster'?240:90}]};
    }});
    for(const reverse of [false,true]){
        const sop=graph(reverse);
        const plan=strategy.project(sop);
        assert.equal(plan.evidence.semanticPattern.pattern,'scoped_have_max');
        assert.equal(plan.evidence.semanticPattern.witness.length,4);
        assert.match(plan.requestText,/condition="city"/u);
        const {response,view}=await run(sop,{},{openMeasurementCatalog});
        assert.equal(response.status,'solved');
        assert.equal(view.observation.value.answer.winner,'Aster');
        assert.equal(view.observation.value.answer.second.classification.name,'city');
    }
    const untyped=createTypedComparisonStrategy({catalogText:await local('goal.sop'),
        dimensionText:(await local('dimensions.sop')).replace('format="decimal" entity_class="city"','format="decimal"')});
    const partial=await run(graph(),{},{openMeasurementCatalog,selectedStrategy:untyped});
    assert.equal(partial.response.status,'blocked');
    assert.equal(partial.view.openGoal,true);
    assert.equal(partial.view.observation,undefined);
    assert.match(partial.view.presentation,/did not establish the requested class city/u);
    const mislabeled=createTypedComparisonStrategy({catalogText:await local('goal.sop'),
        dimensionText:(await local('dimensions.sop')).replaceAll('entity_class="city"','entity_class="continent"')
            .replace('record_type="k.city-records.city"','record_type="k.geo.continent"')});
    const mismatch=await run(graph().replace('concept="city"','concept="continent"'),{},{openMeasurementCatalog,selectedStrategy:mislabeled});
    assert.equal(mismatch.response.status,'blocked');
    assert.match(mismatch.view.presentation,/did not establish the requested class continent/u);
    for(const sop of [graph().replace('tense=present','tense=past'),
        graph().replace('most="high"','most="high" time=1900'),
        graph().replace('concept="city"','concept="village"'),
        graph().replace('tense=present','tense=present polarity=negative'),
        graph(true).replace('agent=$q','agent=$choices')])assert.equal(strategy.project(sop),null);
});


test('generated selection graphs cover four independent topologies and refuse unconsumed qualifiers',async t=>{
    const extra='@completion comparison.dimension name="completion" label="civil completion year" unit="year" basis="completed-year"\n'+
        '@completion_unit comparison.unit name="year" dimension=$completion factor="1"\n'+
        '@opened comparison.selection pattern=$scoped_event pattern_head="open" degree="earlier" entity_class="port" dimension=$completion direction="less"\n';
    const policy=createTypedComparisonStrategy({catalogText:await local('goal.sop'),
        dimensionText:(await local('dimensions.sop'))+extra});
    const count={positive:0,negative:0};
    for(let index=0;index<15;index++)for(let family=0;family<4;family++){
        const key=label=>label+index+'_'+family;
        const ref=label=>({$ref:key(label)});
        const q=(label,roles)=>({id:ref(label),type:'semantic-goal.query',...roles});
        for(const reverse of [false,true]){
            const named=index%2===0;
            const ownerWords=[['Mira','Pine'+index],['Jon','Marsh'+index]];
            const subjects=named?[ref('l'),ref('r')]:['Birch'+index,'Oak'+index];
            const names=named?[q('l',{name:ownerWords[0]}),q('r',{name:ownerWords[1]})]:[];
            const group=q('choices',{either:subjects});
            const properties=reverse?[ref('clause'),ref('choices')]:[ref('choices'),ref('clause')];
            const root=family===0?q('root',{concept:'oldest',property:ref('choices')}):
                family===1?q('root',{concept:'have',tense:'present',agent:'asked',theme:ref('measure')}):
                q('root',{concept:family===2?'city':'port',property:properties});
            const tails=[group,...names];
            if(family===1)tails.push(q('measure',{concept:'elevation',property:ref('choices'),most:'great'}));
            if(family===2)tails.push(q('clause',{concept:'have',tense:'present',theme:ref('measure')}),
                q('measure',{concept:'elevation',most:'high'}));
            if(family===3)tails.push(q('clause',{concept:'open',tense:'past',...(reverse&&{agent:ref('root')}),time:'earlier'}));
            const graph=[root,...(reverse?tails.reverse():tails)];
            const sop=emitSemantic(graph);
            const plan=policy.project(sop);
            assert.ok(plan,sop);
            const goal=plan.evidence.measurementGoal;
            assert.deepEqual([goal.left,goal.right],named?ownerWords.map(words=>words.join(' ')):subjects);
            assert.equal(goal.entityClass,family===2?'city':family===3?'port':undefined);
            assert.equal(plan.evidence.semanticPattern.witness.length,graph.length);
            count.positive++;
            const variants=[
                [q('root',{...root,condition:1920}),...graph.slice(1)],
                [q('root',{...root,polarity:'negative'}),...graph.slice(1)],
                graph.map(row=>row===group?{...row,either:[subjects[0],subjects[1],'Third']}:row),
                graph.filter(row=>row.id.$ref!==key('r')).map(row=>row===group?{...row,either:subjects.slice(0,1)}:row)
            ];
            for(const invalid of variants){
                const modified=emitSemantic(invalid);
                assert.equal(checkSemanticGoal(modified).ok,true,modified);
                assert.equal(policy.project(modified),null);
                count.negative++;
            }
        }
    }
    t.diagnostic(JSON.stringify(count));
});
