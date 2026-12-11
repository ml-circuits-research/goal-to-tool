import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {compileObligationVocabulary,isIsoDay,projectTypedObligation} from './projection.mjs';
import {classSets,temporalSets,qualify} from './operators.mjs';

const load=name=>readFileSync(new URL(name+'.sop',import.meta.url),'utf8');
const raw=load('vocabulary');
const context={vocabulary:compileObligationVocabulary(raw),source:'finite archive',revision:'r-1'};
const original='@answer semantic-goal.query concept="report" property=$event most="late"\n'+
    '@event semantic-goal.info concept="publish" agent=$owner time=$window\n'+
    '@owner semantic-goal.query name="Linden" name="Research"\n'+
    '@window semantic-goal.info concept="date" relation=after theme="2020-01-01"';
test('the original request accounts for every slot and lowers to independent scalar obligations',()=>{
    const projected=projectTypedObligation(original,context);
    assert.deepEqual(projected.obligation,{source:'finite archive',revision:'r-1',label:'Linden Research',relation:'published',
        orientation:'forward',classKey:'report',dateField:'publication-date',comparison:'after',bound:'2020-01-01',order:'max'});
    assert.equal(projected.pending.length,0);
    assert.equal(projected.consumed.length,11);
    assert.equal(projected.originalSemanticGoal,original);
    assert.ok(projected.requestText);
    const explicit=original.replace('agent=$owner time=', 'agent=$owner theme=asked time=');
    assert.ok(projectTypedObligation(explicit,context).requestText);
    const quote=projectTypedObligation(explicit.replace('theme=asked','theme="asked"'),context);
    assert.equal(quote.requestText,undefined);
    assert.ok(quote.pending.some(row=>row.role==='theme'&&row.kind==='string'&&row.value==='asked'));
    for(const extra of [' polarity=negative',' location="Paris"',' focus=particular']){
        const unsupported=projectTypedObligation(original.replace('agent=$owner time=$window',extra.includes('location')?'agent=$owner'+extra+' time=$window':extra.trim()+' agent=$owner time=$window'),context);
        assert.ok(unsupported.pending.length);
        assert.equal(unsupported.requestText,undefined);
    }
    const missing=projectTypedObligation(original,{vocabulary:context.vocabulary,source:'archive'});
    assert.ok(missing.diagnostics.includes('missing-source-snapshot'));
    assert.equal(missing.requestText,undefined);
});
test('new vocabulary and reversed source orientation do not change the goal or operators',()=>{
    const custom=raw.replace('predicate="publish"','predicate="deposit"').replace('anchor_role="agent"','anchor_role="theme"')
        .replace('answer_role="theme"','answer_role="agent"').replace('orientation="forward"','orientation="inverse"')
        .replace('relation="published"','relation="custodial transfer"')
        .replace('class_key="report"','class_key="archived report"')
        .replace('date_field="publication-date"','date_field="receipt date"');
    const expected=projectTypedObligation(original.replace('"publish"','"deposit"').replace('agent=$owner','theme=$owner'),
        {...context,vocabulary:compileObligationVocabulary(custom)});
    assert.ok(expected.requestText);
    assert.equal(expected.obligation.orientation,'inverse');
    assert.equal(expected.obligation.relation,'custodial transfer');
    assert.equal(expected.obligation.classKey,'archived report');
    assert.equal(expected.obligation.dateField,'receipt date');
    for(const damaged of [raw.replace('forward','either'),raw.replace('answer_role="theme"','answer_role="agent"'),
        raw.replace('date_field="publication-date"','provider="named-tool"'),raw.replace('comparison="since"','comparison="after"')]){
        assert.throws(()=>compileObligationVocabulary(damaged),/Invalid/u);
    }
});
test('calendar boundaries and missing decision rows preserve uncertainty',()=>{
    for(const date of ['0000-01-01','2021-02-29','2024-04-31','2024','2030-02-03T00:00:00Z'])assert.equal(isIsoDay(date),false);
    assert.ok(isIsoDay('2024-02-29'));
    const items=['A','B','C','D'];
    const decisions=[{entity:'A',membership:'member',evidence:'type-A'},{entity:'B',membership:'excluded',evidence:'type-B'}];
    assert.deepEqual(classSets(items,decisions),{classMembers:['A'],classUnknown:['C','D']});
    assert.equal(classSets(items,[...decisions,decisions[0]]),null);
    const date=(entity,value,precision='day')=>({entity,value,precision,evidence:'date-'+entity});
    const dates=[date('A','2024-02-29'),date('B','2024','year'),date('C','2024-02-28'),date('D','2023-02-29')];
    const bound='2024-02-29';
    for(const [comparison,expected] of [['after',[]],['since',['A']],['before',['C']],['until',['A','C']]]){
        const got=temporalSets(items,dates,comparison,bound);
        assert.deepEqual(got,{timeMembers:expected,timeUnknown:['B','D']});
    }
    assert.equal(temporalSets(items,[date('foreign',bound)],'since',bound),null);
    assert.deepEqual(qualify({items,...classSets(items,decisions),...temporalSets(items,dates,'since',bound)}),
        {qualified:['A'],pending:['D']});
});

test('calendar slot projection preserves every unsupported constraint and never recasts arithmetic',()=>{
    const months=new Map([['February',2]]);
    const shape='name="February" property="29" property="2024" relation=after';
    const from=original.replace('concept="date" relation=after theme="2020-01-01"',shape);
    assert.notEqual(from,original);
    const project=sop=>projectTypedObligation(sop,{...context,calendarMonths:months});
    const admitted=project(from);
    assert.ok(admitted.requestText);
    assert.deepEqual(admitted.pending,[]);
    assert.deepEqual(admitted.obligation.bound,{monthLabel:'February',day:29,year:2024});
    for(const replacement of [
        'name="February" property="29" relation=after',
        'name="February" name="February" property="29" property="2024" relation=after',
        'name="February" property="29" property="29" property="2024" relation=after',
        'name="February" property="2024" property="29" relation=after',
        'name="February" property="2.9" property="2024" relation=after',
        'name="February" property="29" property="2024" relation=after focus=particular',
        'concept="subtract" relation=after theme=2024 theme=2 theme=29'
    ]){
        const result=project(from.replace(shape,replacement));
        assert.equal(result.requestText,undefined,replacement);
        assert.ok(result.pending.length||result.findings.length,replacement);
    }
});

test('scalar and referenced anchors produce the same native identity request and preserve original slots',()=>{
    const named=original.replace('name="Linden" name="Research"','name="Dunlow"');
    const scalar=named.replace('agent=$owner time=$window','agent="Dunlow" time=$window')
        .replace('@owner semantic-goal.query name="Dunlow"\n','');
    const result=projectTypedObligation(scalar,context);
    assert.equal(result.requestText,projectTypedObligation(named,context).requestText);
    assert.equal(result.originalSemanticGoal,scalar);
    assert.deepEqual(result.pending,[]);
    assert.deepEqual(result.consumed.find(row=>row.role==='agent'&&row.wire==='event'),
        {wire:'event',index:1,role:'agent',kind:'string',value:'Dunlow',used:true});
    for(const invalid of [
        scalar.replace('"Dunlow"','" Linden Research"'),
        scalar.replace('"Dunlow"','"Linden\\tResearch"'),
        scalar.replace('agent="Dunlow"','agent="Dunlow" agent="Other Archive"'),
        scalar.replace('agent="Dunlow"','agent="Dunlow" location="Rome"'),
        scalar.replace('agent="Dunlow"','agent="Dunlow" theme=$window'),
        scalar.replace('agent="Dunlow"','agent=$window'),
        scalar.replace('agent="Dunlow"','agent=$answer'),
        scalar+'\n@unused semantic-goal.query',
        scalar+'\n@unused semantic-goal.query name="Archive"',
        named.replace('name="Dunlow"','name="Dunlow" identity=asked')
    ]){
        const rejected=projectTypedObligation(invalid,context);
        assert.equal(rejected.requestText,undefined,invalid);
        assert.ok(rejected.pending.length||rejected.findings?.length||rejected.diagnostics.length,invalid);
    }
});
