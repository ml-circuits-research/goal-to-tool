import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createCalendarNormalizer} from '../calendar-day/index.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {unboxData} from '../../lib/terms.mjs';
import {compileTypedObligationCatalog,createTypedObligationStrategy} from './index.mjs';
import {evaluateArchive,fixtureFamily,fixtureQuestion,makeArchive} from './fixtures.mjs';

const load=name=>readFileSync(new URL(name+'.sop',import.meta.url),'utf8');
const calendarFile=name=>readFileSync(new URL('../calendar-day/'+name+'.sop',import.meta.url),'utf8');
function configure(archive,vocabularyText=load('vocabulary')){
    return createTypedObligationStrategy({source:archive.source,revision:archive.revision,
        vocabularyText,typesText:load('types'),goalsText:load('goals'),
        calendarMonthsText:calendarFile('months'),calendarQueryText:calendarFile('query')});
}
async function run(archive,query={},options={}){
    const strategy=configure(archive,options.vocabularyText);

    const definitions=[...(options.providers??fixtureFamily(archive,options.provider??'generated')),
        ...(options.additional??[]),
        ...strategy.tools.filter(tool=>tool.name!==options.omit).map(tool=>options.replace?.(tool)??tool)];
    if(options.reverse)definitions.reverse();
    const compiled=compileTypedObligationCatalog(definitions,strategy);
    if(options.noStatic)compiled.knowledgeText=compiled.knowledgeText.split('\n').filter(line=>!line.includes('concept="qo-source-capability"')).join('\n');
    const session=createThinkingSession({definitions,compiled});
    const original=options.original??fixtureQuestion(archive,query);
    const projected=strategy.project(original);
    assert.equal(projected.originalSemanticGoal,original);
    assert.equal(projected.pending.length,0);
    const response=await session.submit({requestText:projected.requestText,executionConstraints:{readOnly:true,...options.limits},
        ...(options.share&&{contextText:'@share semantic-goal.preference concept="planning" property="grounded-fact-sharing" theme="true"\n'}),
        ...(options.context&&{domainContextText:serializeNativeFacts(options.context)}),signal:options.signal});
    const present=value=>strategy.present(value,{catalog:session.registered.catalog});
    return {response,present,rendered:present(response),output:response.result?.facts.find(fact=>fact.concept==='qo-verified-extremum')};
}

test('ordinary native search establishes the same scoped fact as the independent source scan',async()=>{
    for(const [seed,comparison,order] of [[1,'after','max'],[2,'since','min'],[3,'before','max'],[4,'until','min']]){
        const archive=makeArchive(9,{seed});
        const {response,output}=await run(archive,{comparison,order},{provider:'independent-'+seed,reverse:seed%2===0});
        assert.equal(response.status,'solved',response.cnlText);
        const expected=evaluateArchive(archive,{comparison,order});
        assert.deepEqual({winners:unboxData(output.winners),bestDate:output.bestDate,empty:output.empty},expected);
        assert.equal(output.anchor,archive.anchor);
        assert.ok(response.result.history.some(row=>row.active&&row.fact.concept==='qo-enumerated-set'&&
            row.fact.source===archive.source&&row.fact.revision===archive.revision));
    }
});


test('a read miss or partial scope can lead to a different complete provider in the same run',async()=>{
    const archive=makeArchive(8);
    for(const [failure,share] of [['missing',false],['partial',false],['missing',true],['partial',true]]){
        const weak=fixtureFamily({...archive,enumerationComplete:failure!=='partial'},'weak',{cost:0,emptyRead:failure==='missing'});
        const strong=fixtureFamily(archive,'replacement',{cost:1});
        const alternativeWriter={...strong[0],name:'wrong.writer',kind:'write',cost:0,run:()=>assert.fail('Query invoked a writer')};
        const {response,output,rendered}=await run(archive,{}, {providers:[alternativeWriter,weak[1],...strong],share});
        assert.equal(response.status,'solved',response.cnlText);
        assert.deepEqual(unboxData(output.winners),evaluateArchive(archive).winners);
        assert.ok(response.result.calls.some(call=>call.tool==='weak.enumerate'));
        assert.ok(response.result.calls.some(call=>call.tool==='replacement.enumerate'));
        assert.match(rendered?.presentation,/requested extremum/u);
        assert.ok(!response.result.calls.some(call=>call.tool==='wrong.writer'));
    }
});

test('unknown, incomplete, disabled, ambiguous, and unsupported scope do not create a verified result',async()=>{
    const archive=makeArchive(6);
    for(const source of [{...archive,enumerationComplete:false},{...archive,scopeVerified:false},
        {...archive,items:archive.items.map((row,index)=>index===0?{...row,membership:'unknown',date:'2028-03-07'}:row)},
        {...archive,items:archive.items.map((row,index)=>index===0?{...row,date:'2028',precision:'year'}:row)}]){
        const {output}=await run(source);
        assert.equal(output,undefined);
    }
    for(const options of [{noStatic:true},{omit:'reason.qo-filter-time'},{limits:{maxSteps:1}},{
        context:['one','two'].map(anchor=>({concept:'qo-identity',anchor,source:archive.source,
            revision:archive.revision,label:archive.label}))
    }]){
        const {response,output}=await run(archive,{},options);
        assert.equal(output,undefined,response.cnlText);
        assert.notEqual(response.status,'solved');
    }
});

test('equal extrema, a verified empty scope and independently changed source observations',async()=>{
    const initial=makeArchive(5);
    const archive={...initial,items:initial.items.map(row=>({...row,membership:'member',date:'2022-03-14'}))};
    for(const [variant,query] of [[archive,{}],[archive,{bound:'2022-03-14'}],
        [{...archive,revision:'r2',items:archive.items.map((row,index)=>index===2?{...row,date:'2027-04-03'}:row)},{}]]){
        const {output}=await run(variant,query);
        assert.ok(output);
        assert.deepEqual({winners:unboxData(output.winners),bestDate:output.bestDate,empty:output.empty},evaluateArchive(variant,query));
    }
});


test('an already established matching source scope and collection bypass enumeration',async()=>{
    const archive=makeArchive(8);
    const scope={source:archive.source,revision:archive.revision,anchor:archive.anchor,relation:'published',orientation:'forward'};
    const seed=[{concept:'qo-scope',...scope,scopeVerified:true},
        {concept:'qo-enumerated-set',...scope,items:archive.items.map(row=>row.id),enumerationComplete:true}];
    const reused=await run(archive,{}, {context:seed});
    assert.equal(reused.response.status,'solved',reused.response.cnlText);
    assert.deepEqual(unboxData(reused.output.winners),evaluateArchive(archive).winners);
    assert.ok(!reused.response.result.calls.some(row=>row.tool.endsWith('.enumerate')));
    const stale=await run(archive,{}, {context:seed.map(row=>({...row,revision:'older'}))});
    assert.ok(stale.response.result.calls.some(row=>row.tool.endsWith('.enumerate')));
});


test('an independent provider can satisfy renamed multiword keys and inverse orientation',async()=>{
    const archive=makeArchive(10,{seed:13,source:'regional catalog'});
    const sourceShape={relation:'custodial transfer',orientation:'inverse',
        classKey:'archived report',dateField:'receipt date'};
    const vocabularyText=load('vocabulary')
        .replace('predicate="publish"','predicate="deposit"')
        .replace('anchor_role="agent" answer_role="theme"','anchor_role="theme" answer_role="agent"')
        .replace('relation="published" orientation="forward" date_field="publication-date"',
            'relation="custodial transfer" orientation="inverse" date_field="receipt date"')
        .replace('class_key="report"','class_key="archived report"');
    const original=fixtureQuestion(archive).replace('concept="publish" agent=', 'concept="deposit" theme=');
    const providers=fixtureFamily(archive,'separate-registry',sourceShape);
    const {response,output}=await run(archive,{}, {providers,vocabularyText,original});
    assert.equal(response.status,'solved',response.cnlText);
    assert.deepEqual(unboxData(output.winners),evaluateArchive(archive).winners);
    assert.equal(output.relation,sourceShape.relation);
    assert.equal(output.orientation,sourceShape.orientation);
    assert.equal(output.classKey,sourceShape.classKey);
    assert.equal(output.dateField,sourceShape.dateField);
});

test('cancellation and a mismatched supplied collection cannot produce an exact result',async()=>{
    const archive=makeArchive(4,{enumerationComplete:false});
    const cancelled=await run(archive,{}, {signal:AbortSignal.abort()});
    assert.equal(cancelled.response.status,'cancelled');
    assert.equal(cancelled.output,undefined);
    assert.equal(cancelled.response.result.calls.length,0);
    const scope={source:archive.source,revision:archive.revision,anchor:archive.anchor,relation:'published',orientation:'forward'};
    const inconsistent=[
        {concept:'qo-scope',...scope,scopeVerified:true},
        {concept:'qo-enumerated-set',...scope,items:['foreign-record'],enumerationComplete:true}
    ];
    const mismatched=await run(archive,{}, {context:inconsistent});
    assert.equal(mismatched.output,undefined);
});

test('calendar components bind through a pure provider to the unchanged scoped goal',async()=>{
    const archive=makeArchive(9);
    const query={bound:'2024-02-29'};
    const original=fixtureQuestion(archive,query).replace('concept="date" relation=after theme="2024-02-29"',
        'name="February" property="29" property="2024" relation=after');
    assert.notEqual(original,fixtureQuestion(archive,query));
    for(const reverse of [false,true]){
        const {response,output,rendered,present}=await run(archive,query,{original,reverse,
            replace:tool=>tool.name==='reason.calendar-day'&&reverse?{...tool,name:'civil-day-provider'}:tool});
        assert.equal(response.status,'solved',response.cnlText);
        const expected=evaluateArchive(archive,query);
        assert.equal(output.bound,query.bound);
        assert.deepEqual(unboxData(output.winners),expected.winners);
        assert.ok(response.result.calls.some(call=>call.tool===(reverse?'civil-day-provider':'reason.calendar-day')));
        assert.ok(rendered?.citations?.length,JSON.stringify(rendered));
        const calendarCall=response.result.calls.find(call=>call.tool===(reverse?'civil-day-provider':'reason.calendar-day'));
        const stale={...response,result:{...response.result,observations:response.result.observations
            .filter(row=>row.operation!==calendarCall.operation)}};
        assert.equal(present(stale),null);
        const changed={...response,effectiveRequestText:response.effectiveRequestText.replace('quantity=29','quantity=28')};
        assert.notEqual(changed.effectiveRequestText,response.effectiveRequestText);
        assert.equal(present(changed),null);
    }
    const weak={...createCalendarNormalizer(new Map()),name:'limited-month-table',cost:0};
    const substituted=await run(archive,query,{original,additional:[weak]});
    assert.equal(substituted.response.status,'solved',substituted.response.cnlText);
    assert.equal(substituted.output.bound,query.bound);
    assert.ok(substituted.response.result.calls.some(call=>call.tool===weak.name));
    assert.ok(substituted.response.result.calls.some(call=>call.tool==='reason.calendar-day'));
    assert.ok(substituted.rendered?.citations?.length);
    const invalid=original.replace('property="2024"','property="2023"');
    const {response,output,rendered}=await run(archive,query,{original:invalid});
    assert.equal(output,undefined);
    assert.notEqual(response.status,'solved');
    assert.ok(response.result.calls.some(call=>call.tool==='reason.calendar-day'));
    assert.ok(!response.result.calls.some(call=>call.tool.endsWith('.enumerate')));
    assert.equal(response.result.facts.find(fact=>fact.concept==='calendar-day-obstruction')?.reason,'invalid-calendar-day');
    assert.ok(!response.result.facts.some(fact=>fact.concept==='calendar-day'));
    assert.match(rendered?.presentation,/did not establish a valid day/u);
});

test('both checked anchor shapes bind to the same proof under independent providers and frames',async()=>{
    for(const inverse of [false,true]){
        const archive={...makeArchive(9,{seed:inverse?13:12}),label:inverse?'Fairmere':'Suswick'};
        const query={bound:'2020-01-01',order:'max'};
        const original=fixtureQuestion(archive,query);
        const vocabularyText=inverse?load('vocabulary').replace('predicate="publish" anchor_role="agent" answer_role="theme" relation="published" orientation="forward" date_field="publication-date"',
            'predicate="survey" anchor_role="location" answer_role="theme" relation="charted" orientation="inverse" date_field="survey-date"'):load('vocabulary');
        const referenced=inverse?original.replace('concept="publish" agent=$owner','concept="survey" location=$owner'):original;
        const role=inverse?'location':'agent';
        const scalar=referenced.replace(role+'=$owner',role+'='+JSON.stringify(archive.label))
            .split('\n').filter(line=>!line.startsWith('@owner ')).join('\n');
        const expected=evaluateArchive(archive,query);
        const firstFamily=fixtureFamily(archive,'separate-'+inverse,
            inverse?{relation:'charted',orientation:'inverse',dateField:'survey-date'}:{});
        const substitute=fixtureFamily(archive,'substitute-'+inverse,
            inverse?{relation:'charted',orientation:'inverse',dateField:'survey-date'}:{});
        for(const [text,providers] of [[referenced,firstFamily],[scalar,substitute]]){
            const {response,output,rendered}=await run(archive,query,{original:text,providers,vocabularyText,reverse:text===scalar});
            assert.equal(response.status,'solved',response.cnlText);
            assert.equal(output.anchor,archive.anchor);
            assert.equal(output.label,archive.label);
            assert.equal(output.revision,archive.revision);
            assert.deepEqual(unboxData(output.winners),expected.winners);
            assert.equal(output.bestDate,expected.bestDate);
            assert.ok(rendered?.citations?.length);
            assert.ok(response.result.calls.some(call=>call.tool===providers[0].name));
        }
    }
});
