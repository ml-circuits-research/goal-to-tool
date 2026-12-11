import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {cardinalityTools,cardinalityValueKey,classDecisions,closedClassCount,closedCount,relationSet,scopeProof} from './cardinality.mjs';
import {createCompositionalStrategy} from './strategy.mjs';

const [rolesText,identityText,cardinalityText]=await Promise.all(['roles.sop','identity-goals.sop','cardinality-goals.sop']
    .map(name=>readFile(new URL(name,import.meta.url),'utf8')));
const strategy=createCompositionalStrategy({rolesText,identityText,cardinalityText});
const subjects={subject:'Record',field:'string',criteria:'Record'};
const related={...subjects,classSelector:'string'};
const params=shape=>Object.fromEntries(Object.keys(shape).map(key=>[key,key]));
const fields=shape=>Object.entries(shape).map(([key,type])=>field(key,type));
const cite=id=>({id,url:'https://example.test/archive/'+id});
function read(name,concept,keys,output,fn,{needed=[]}={}){
    return semanticTool({name,kind:'read',family:'knowledge',description:'Inspect the declared scope in the source ledger.',
        parameterOnly:true,nativeParameters:true,continueOnMiss:true,inputFields:[],
        parameters:fields({...keys,...Object.fromEntries(needed.map(({port})=>[port,'Record']))}),outputs:fields({[output]:'Record'}),
        parameterNeeds:needed.map(({concept,keys,port})=>({concept,parameters:{...params(keys),[port]:port}})),
        observedFacts:[{concept,fields:{...keys,[output]:'Record'},required:true,parameters:params(keys),outputs:{[output]:output}}],
        run(args){
            const observed=fn(args);
            if(!observed)return result({},'The ledger did not establish this scoped observation.',{status:'not-found'});
            const {value,evidence,epistemic='observed'}=observed;
            const scope=Object.fromEntries(Object.keys(keys).map(key=>[key,args[key]]));
            return result({[output]:value},'Observed in the source ledger.',{epistemic,evidence,
                facts:[{concept,...scope,[output]:value}]});
        }});
}
const observation=(value,evidence)=>({value,evidence});
function fixtures({suffix,values=[],partial=false,unknown,missing,certify=true,installFilter=true,installOperators=true,damage,candidateCollection=false,candidateScope=false}){
    const source='Ledger '+suffix, revision=suffix;
    const collection={source,revision,complete:!partial,evidence:[cite('range-'+suffix),...values.map(cite)],
        values:values.map(key=>({type:'entity',key,label:key,evidence:[key]}))};
    if(damage==='duplicate')collection.values.push({...collection.values[0]});
    if(damage==='shape')collection.values[0]={type:'entity',key:7,label:'Invalid',evidence:[]};
    const tools=[
        read('test.identity_'+suffix,'composed-query-identity',{criteria:'Record'},'identity',({criteria})=>
            criteria.selector==='Iris Thorne'||criteria.label==='Iris Thorne'?
                observation({id:'writer',source,revision},[cite('writer')]):null),
        read('test.records_'+suffix,relationSet,subjects,'collection',({subject,field})=>
            !missing&&subject.source===source&&field==='write'?{...observation(collection,collection.evidence),epistemic:candidateCollection?'candidate':'observed'}:null),
    ];
    if(installFilter)tools.push(read('test.class_'+suffix,classDecisions,related,'decisions',({classSelector,collection})=>{
        if(classSelector!=='novel')return null;
        const rows=collection.values.map(value=>({key:cardinalityValueKey(value),
            status:value.key===unknown?'unknown':value.key.startsWith('n')?'member':'excluded',
            evidence:value.key===unknown?[]:[cite('type-'+value.key)]}));
        return observation({source,revision,classSelector,rows},rows.flatMap(row=>row.evidence));
    },{needed:[{concept:relationSet,keys:subjects,port:'collection'}]}));
    if(certify)tools.push(read('test.scope_'+suffix,scopeProof,subjects,'scope',({criteria,collection})=>{
        if(criteria.pending.length||criteria.criterion.frameSlots.some(slot=>slot.state==='pending')||
            criteria.criterion.count.slots.some(slot=>slot.state==='pending'))return null;
        const evidence=[cite('scope-'+suffix)];
        return {...observation({coverage:'requested-scope',source,revision,collection:stableKey(collection),evidence},evidence),
            epistemic:candidateScope?'candidate':'observed'};
    },{needed:[{concept:relationSet,keys:subjects,port:'collection'}]}));
    tools.push(...(installOperators?cardinalityTools:cardinalityTools.map(tool=>({...tool,observedFacts:
        tool.observedFacts.map(effect=>({...effect,provide:false}))}))));
    const compiled=buildToolCatalog(tools);
    compiled.catalogText=[compiled.catalogText,identityText,cardinalityText].join('\n');
    return createThinkingSession({definitions:tools,compiled});
}
const ref=id=>({$ref:id});
const wire=(id,slots)=>({id:ref(id),type:'semantic-goal.query',...slots});
const request=({className='novel',extra={},event={}}={})=>emitSemantic([
    wire('e',{concept:'write',agent:ref('person'),theme:ref('count'),...event}),
    wire('person',{name:['Iris','Thorne']}),
    wire('count',{...(className&&{concept:className}),quantity:'asked',...extra}),
]);
async function run(session,sop=request()){
    const catalog=session.registered.catalog;
    const plan=strategy.project(sop,{catalog});
    assert.ok(plan?.requestText);
    const response=await session.submit({requestText:plan.requestText});
    return {plan,response,presentation:strategy.present(response,{catalog})};
}

test('same checked count goal composes with renamed providers and changed record sets',async()=>{
    const sop=request();
    for(const [suffix,values,count] of [['east',['novel-a','review'],1],['west',['novel-c','novel-d','review'],2]]){
        const {plan,response,presentation}=await run(fixtures({suffix,values}),sop);
        assert.equal(plan.evidence.originalSemanticGoal,sop);
        assert.equal(response.status,'solved',response.cnlText);
        assert.equal(response.result.facts.find(row=>row.concept===closedClassCount)?.count,count);
        assert.equal(presentation.observation.value.count,count);
        assert.ok(presentation.observation.evidence.some(row=>row.id==='scope-'+suffix));
        assert.ok(response.result.calls.some(row=>row.tool==='test.class_'+suffix));
    }
});

test('plain relation count, including explicit observed empty range, needs no class provider',async()=>{
    for(const values of [[],['review','novel-x']]){
        const {response,presentation}=await run(fixtures({suffix:'all',values,installFilter:false}),request({className:null}));
        assert.equal(response.status,'solved',response.cnlText);
        assert.equal(response.result.facts.find(row=>row.concept===closedCount)?.count,values.length);
        assert.equal(presentation.observation.value.count,values.length);
        assert.ok(response.result.calls.every(row=>!row.tool.startsWith('test.class')));
    }
});

test('truncation, unknown class and retained temporal conditions never close the original count',async()=>{
    for(const [label,options,sop] of [
        ['truncated',{partial:true},request()],['class',{unknown:'review'},request()],
        ['qualified',{},request({event:{tense:'past',time:1942},extra:{property:'illustrated'}})],
        ['snapshot',{certify:false},request()],
    ]){
        const {plan,response,presentation}=await run(fixtures({suffix:label,values:['novel-z','review'],...options}),sop);
        assert.ok(!response.result.facts.some(row=>row.concept===closedClassCount));
        assert.notEqual(response.status,'solved');
        assert.ok(presentation?.openGoal,response.cnlText);
        assert.match(presentation.presentation,/scope.*remains open/iu);
        if(label==='qualified'){
            const criterion=plan.evidence.queryGraph.nodes[0].criterion;
            assert.deepEqual(criterion.frameSlots.filter(row=>row.state==='pending').map(row=>row.role),['tense','time']);
            assert.equal(criterion.count.slots.find(row=>row.role==='property').state,'pending');
        }
    }
});

test('absent operator, absent class provider and actual read miss remain distinct',async()=>{
    const without=await run(fixtures({suffix:'no_op',installOperators:false}));
    assert.notEqual(without.response.status,'solved');
    assert.ok(!without.response.result.calls.some(row=>row.tool==='test.records_no_op'));
    assert.ok(without.response.result.diagnosis.issues.some(row=>
        row.pattern?.concept===closedClassCount&&row.category==='missing-compatible-capability'));
    const withoutClass=await run(fixtures({suffix:'no_class',installFilter:false,values:['novel-z']}));
    assert.notEqual(withoutClass.response.status,'solved');
    assert.ok(withoutClass.presentation?.openGoal);
    assert.ok(withoutClass.response.result.diagnosis.issues.some(row=>
        row.pattern?.concept===classDecisions&&row.category==='missing-compatible-capability'&&
        row.effectCoverage?.status==='installed-catalog'&&row.effectCoverage.declarations===0));
    const missing=await run(fixtures({suffix:'missing',missing:true}));
    assert.notEqual(missing.response.status,'solved');
    assert.ok(missing.response.result.calls.some(row=>row.tool==='test.records_missing'));
    assert.equal(missing.presentation,null);
    assert.ok(missing.response.result.diagnosis.issues.some(row=>row.category==='scoped-source-miss'));
});

test('malformed values, duplicate members and candidate-only observations cannot present a proved count',async()=>{
    for(const options of [{damage:'shape'},{damage:'duplicate'},{candidateCollection:true},{candidateScope:true}]){
        const {response,presentation}=await run(fixtures({suffix:'control',values:['novel-x'],...options}),
            request({className:null}));
        if(options.damage)assert.ok(!response.result.facts.some(row=>row.concept===closedCount));
        assert.equal(presentation?.observation,undefined);
        assert.doesNotMatch(presentation?.presentation??'',/verified count is|records at least 1|records 1 distinct/u);
    }
});

test('a solved status without the active terminal count receipt supplies no final claim',async()=>{
    const session=fixtures({suffix:'lost',values:['novel-x']});
    const {response}=await run(session);
    assert.equal(response.status,'solved');
    const lost=structuredClone(response);
    const operation=lost.result.calls.find(row=>row.tool==='reason.close-scoped-class-cardinality').operation;
    lost.result.observations=lost.result.observations.filter(row=>row.operation!==operation);
    const visible=strategy.present(lost,{catalog:session.registered.catalog});
    assert.equal(visible?.observation,undefined);
    assert.equal(visible?.openGoal,true);
});
