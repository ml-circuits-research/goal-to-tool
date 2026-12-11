import assert from 'node:assert/strict';
import test from 'node:test';
import {buildToolCatalog} from '../tools/default/catalog.mjs';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {emitSemantic} from '../lib/values.mjs';
import {serializeNativeFacts} from '../lib/native-facts.mjs';
import {field,result} from '../tools/default/reasoning-common.mjs';
import {semanticTool} from '../tools/default/semantic-tool.mjs';

const name='Fern',scope='licensed-archive';
const ports=[field('name','string'),field('scope','string')];
const scoped={name:'name',scope:'scope'};
const established={concept:'verified-archive-identity',required:true,parameters:scoped,outputs:{identity:'identity'},
    fields:{name:'string',scope:'string',identity:'string'}};
const scan={concept:'archive-inspection-result',mode:'state',keys:['scope','name'],required:true,parameters:scoped,
    fields:{scope:'string',name:'string',status:'string'}};
const leads={concept:'archive-possible-identities',mode:'state',keys:['scope','name'],provide:false,parameters:scoped,
    fields:{scope:'string',name:'string',values:'Strings'}};
const miss=()=>result({},'No established identity.',{status:'not-found'});
const capability=(name,parameters,observedFacts,run,extra={})=>semanticTool({name,parameters,observedFacts,run,
    kind:'read',family:'knowledge',parameterOnly:true,nativeParameters:true,continueOnMiss:true,inputFields:[],
    description:'Read from the bounded archive scope.',...extra});

function fixture({allow=true,probeKind='read',suffix='',missing=false,setup=false,unimplementedEvidence=false}={}){
    const direct=capability('source.direct'+suffix,ports,[established],async()=>miss(),
        {cost:1,outputs:[field('identity','string')]});
    const verify=capability('source.verify'+suffix,[...ports,field('hints','Strings')],[established],
        async ({name,scope,hints},{truth})=>{
            const identities=hints.filter(id=>truth.includes(id));
            if(identities.length!==1)return miss();
            const [identity]=identities;
            return result({identity},'Verified by independent archive assertions.',
                {facts:[{concept:established.concept,name,scope,identity}]});
        },{cost:2,outputs:[field('identity','string')]});
    const inspect=capability('source.inspect'+suffix,ports,[scan,leads],async ({scope,name},{hints,rejected})=>{
        if(rejected)return miss();
        const facts=[{concept:scan.concept,scope,name,status:hints.length?'candidates':'empty'}];
        if(hints.length)facts.push({concept:leads.concept,scope,name,values:hints});
        return result({hints},'Inspected independently sourced candidates.',{epistemic:'candidate',facts});
    },{kind:probeKind,cost:0.5});
    const definitions=missing?[inspect]:[direct,verify,inspect];
    const generated=buildToolCatalog(definitions);
    const absence=missing?`
@fact fact.spec concept="verified-archive-identity" mode="receipt"
@name fact.slot fact=$fact role="name" datatype="string" required=true
@scope fact.slot fact=$fact role="scope" datatype="string" required=true
@identity fact.slot fact=$fact role="identity" datatype="string" required=true
`:`
@need kb.pattern concept="archive-possible-identities" scope=?scope name=?name values=?hints
@when tool.need tool=$tool_${verify.name.replaceAll('.','_')} order=1 pattern=$need
`;
    const catalogText=generated.catalogText+absence+`
@intent goal.intent concept="answer.archive-identity" description="Read the original archive identity."
@want kb.pattern concept="verified-archive-identity" scope=?source name=?topic
@use goal.want intent=$intent pattern=$want order=1
`+(allow?`
@obligation kb.pattern concept="verified-archive-identity" scope="licensed-archive" name=?name
@discover kb.pattern concept="archive-inspection-result" scope="licensed-archive" name=?name
@inspect investigation.spec obligation=$obligation discovery=$discover role="identity"${unimplementedEvidence?' mode="evidence-if-unimplemented"':''}
`:'')+(setup?`
@deny1 policy.forbid tool=$tool_source_direct
@deny2 policy.forbid tool=$tool_source_verify
`:'');
    return {definitions,compiled:{...generated,catalogText}};
}
function request(domain=scope){
    return emitSemantic([{id:{$ref:'g'},type:'semantic-goal.task',concept:'answer.archive-identity',
        agent:'assistant',source:domain,topic:name}]);
}
function execute(context,options={},limits={},requestText=request(),domainContextText='',contextText=''){
    return createThinkingSession({...fixture(options),context,runOptions:{limits}}).submit({requestText,domainContextText,contextText});
}
const tools=response=>response.result?.calls?.map(call=>call.tool)??[];
const identity=response=>response.result?.facts.findLast(fact=>fact.concept===established.concept)?.identity;

test('blocked goal investigates declared candidate evidence and replans through an independent verifier',async()=>{
    const baseline=await execute({hints:['A','B'],truth:['B']},{allow:false});
    assert.equal(baseline.status,'blocked');
    assert.deepEqual(tools(baseline),['source.direct']);
    assert.ok(baseline.result.diagnosis.issues.some(issue=>issue.category==='missing-compatible-capability'&&issue.pattern?.concept===leads.concept));
    assert.ok(baseline.result.diagnosis.issues.some(issue=>issue.category==='scoped-source-miss'&&issue.operation));
    for(const [suffix,hints,truth,expected] of [['',['A','B'],['B'],'B'],['2',['E','F'],['E'],'E']]){
        const response=await execute({hints,truth},{suffix,probeKind:suffix?'pure':'read'});
        assert.equal(response.status,'solved',response.cnlText);
        assert.equal(identity(response),expected);
        assert.deepEqual(tools(response),['source.direct'+suffix,'source.inspect'+suffix,'source.verify'+suffix]);
        const discovered=response.result.assessments.find(row=>row.investigation)?.investigation;
        assert.equal(discovered.obligation.concept,established.concept);
        assert.equal(discovered.demand.concept,scan.concept);
        assert.equal(discovered.demand.name,name);
        assert.equal(discovered.cost,0.5);
        assert.ok(discovered.proof);
        const [diagnostic] = response.result.diagnosis.investigations;
        assert.equal(diagnostic.status, 'selected');
        assert.deepEqual(diagnostic.obligation, discovered.obligation);
        assert.deepEqual(diagnostic.demand, discovered.demand);
        assert.deepEqual(diagnostic.proof, discovered.proof);
    }
});

test('empty, contradictory, and missed inspection stay unresolved without synthetic negatives or repeats',async()=>{
    for(const context of [
        {hints:[],truth:['B']},{hints:['A','B'],truth:['A','B']},{hints:['A'] ,truth:['B']},{hints:['A'],truth:[],rejected:true}
    ]){
        const response=await execute(context);
        assert.equal(response.status,'blocked',response.cnlText);
        assert.equal(identity(response),undefined);
        assert.equal(tools(response).filter(name=>name==='source.inspect').length,1);
        assert.ok(response.result.facts.every(fact=>fact.polarity!=='negative'));
    }
});

test('a supplied candidate observation skips the acquisition, while foreign, policy, budget and no-provider cases do not probe',async()=>{
    const domain=serializeNativeFacts([{concept:leads.concept,scope,name,values:['B']}]);
    const supplied=await execute({hints:[],truth:['B']},{},{},request(),domain);
    assert.equal(supplied.status,'solved');
    assert.equal(identity(supplied),'B');
    assert.ok(!tools(supplied).includes('source.inspect'));
    const noCapability=await execute({hints:['B'],truth:['B']},{missing:true});
    assert.ok(noCapability.result.diagnosis.issues.some(issue=>issue.category==='missing-compatible-capability'));
    const noSubject=await execute({}, {}, {}, '@g semantic-goal.task concept="answer.archive-identity" agent=assistant');
    assert.ok(noSubject.result?.diagnosis?.issues.some(issue=>issue.category==='missing-grounded-input'));
    for(const [options,limits,input] of [
        [{},{},request('other-archive')],[{missing:true},{},request()],
        [{setup:true},{},request()],[{probeKind:'write'},{},request()],
        [{},{maxSteps:1},request()],[{},{maxCost:1},request()],
        [{},{},'@g semantic-goal.task concept="answer.archive-identity" agent=assistant']
    ]){
        const response=await execute({hints:['B'],truth:['B']},options,limits,input);
        assert.notEqual(response.status,'solved');
        assert.ok(!tools(response).includes('source.inspect'),response.cnlText);
    }
});

test('investigation declarations reject dropping a scoped obligation field',()=>{
    const loaded=fixture();
    for(const text of [
        loaded.compiled.catalogText.replace('concept="archive-inspection-result" scope="licensed-archive" name=?name',
            'concept="archive-inspection-result" name=?name'),
        loaded.compiled.catalogText.replace('concept="archive-inspection-result" scope="licensed-archive" name=?name',
            'concept="archive-inspection-result" scope="licensed-archive" name=?unknown'),
    ]){
        assert.throws(()=>createThinkingSession({...loaded,compiled:{...loaded.compiled,catalogText:text}}),
            /distinct observation scoped by typed obligation fields/);
    }
});


test('declared evidence can run after an absent root provider without establishing the root',async()=>{
    for(const suffix of ['','2']){
        const options={missing:true,unimplementedEvidence:true,suffix};
        const context={hints:['A','B'],truth:[]};
        const reply=await execute(context,options);
        assert.equal(reply.status,'blocked');
        assert.deepEqual(tools(reply),['source.inspect'+suffix]);
        assert.equal(identity(reply),undefined);
        assert.equal(reply.result.diagnosis.investigations[0].mode,'evidence-if-unimplemented');
        assert.ok(reply.result.facts.some(fact=>fact.concept===leads.concept));
        const strict=await execute(context,options,{},request(),'',
            '@preference semantic-goal.preference concept="interpretation" property="mode" theme="strict"');
        assert.equal(strict.status,'blocked');
        assert.deepEqual(tools(strict),[]);
        const foreign=await execute(context,options,{},request('different-archive'));
        assert.equal(foreign.status,'blocked');
        assert.deepEqual(tools(foreign),[]);
    }
});
