import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {createRelationHypothesisReader,outcomeFact,valueFact} from './tools.mjs';
import {namedCatalogTool,projectNamedProperty} from '../catalog-read/native-focus.mjs';
import {propertyEffect,propertyObservation,semanticPropertyEffect,verifiedSemanticProperty} from '../catalog-read/property-evidence.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {unresolvedRelation} from './meaning.mjs';
import {createRelationHypothesisStrategy} from './strategy.mjs';

const nativeGoals=await readFile(new URL('../catalog-read/native-goals.sop',import.meta.url),'utf8');
const catalogText=await readFile(new URL('goal.sop',import.meta.url),'utf8');
const sop='@q semantic-goal.query concept="collect" tense=past agent=$n theme=$t\n'+
    '@n semantic-goal.query name="Anya" name="Fox"\n@t semantic-goal.query concept="coin"';
const evidence=id=>[{id,url:'https://example.test/source/'+id}];

function fixture(scope,{missFirst=false,missAll=false,ambiguous=false,disabled=false,strict=false,noSource=false,verified,declared=false,value='Archive token'}={}){
    const selected=[];
    let opened=0;
    const properties=[{predicate:'first',directions:['forward']},{predicate:'second',directions:['reverse']}];
    const tool=createRelationHypothesisReader({name:'source.read_'+scope,scope,
        async read({demand,hypothesis}){
            selected.push(hypothesis.predicate);
            assert.equal(demand.originalSemanticGoal,sop);
            if(ambiguous)return {reason:'ambiguous-identity',options:[{id:'one',label:'A. Fox'},{id:'two',label:'A. G. Fox'}],
                evidence:evidence('aliases')};
            if(missAll||missFirst&&hypothesis.predicate==='first')return {reason:'scoped-source-miss',evidence:[]};
            return {reason:'related-values',subject:{id:'one',label:'Anya Fox'},values:[{id:'v',label:value}],
                evidence:evidence('row-'+scope)};
        }});
    const strategy=createRelationHypothesisStrategy({catalogText,
        backends:[{scope,tool,capabilities:async()=>({revision:'rev-one',predicates:noSource?[]:properties})}],
        openIndex:async()=>{opened++;return {search(_demand,eligible){
            return {candidates:eligible.map(row=>({...row,label:'recorded collection',evidence:evidence('property-'+row.predicate)}))};
        }};}});
    const proof=semanticTool({...namedCatalogTool,name:'source.verified_'+scope,
        observedFacts:[...namedCatalogTool.observedFacts.filter(row=>![propertyEffect.concept,verifiedSemanticProperty].includes(row.concept))
            .map(row=>({...row,provide:false,outcomes:[]})),{...propertyEffect,required:false},
            {...semanticPropertyEffect,provide:verified!==undefined||declared}],
        async run(input,{parameters}){
            if(!verified)return result({},'No witnessed relation in this source.',{status:'not-found'});
            const [citation]=evidence('verified-row');
            const fact=propertyObservation(input,parameters.entity,{selector:{identity:'known'},
                field:parameters.field,summary:verified,citation,textValue:verified},verifiedSemanticProperty);
            return result({textValue:verified},verified,{epistemic:'observed',evidence:[citation],facts:[fact]});
        }});
    const definitions=[proof,...strategy.tools];
    const compiled=buildToolCatalog(definitions);
    compiled.catalogText+='\n'+nativeGoals+'\n'+strategy.catalogText+(disabled?
        '\n@deny_read policy.scope purpose=query kind=read allowed=false\n':'');
    const session=createThinkingSession({definitions,compiled});
    return {opened:()=>opened,selected,async run(){
        const projected=projectNamedProperty(sop,{text:'Which coins did Anya Fox collect?',allowOpenRelations:true});
        const response=await session.submit({requestText:projected.requestText,
            ...(strict&&{contextText:'@strict semantic-goal.preference concept="interpretation" property="mode" theme="strict"'})});
        return {projected,response,visible:strategy.present(response,{catalog:session.registered.catalog})};
    }};
}

test('bounded native investigations replan from observed hypotheses and exact source misses',async()=>{
    for(const [scope,value,missFirst] of [['west','Silver stamp',false],['east','Bronze seal',true]]){
        const setup=fixture(scope,{value,missFirst});
        const {projected,response,visible}=await setup.run();
        assert.equal(response.effectiveRequestText,projected.requestText);
        assert.ok(response.result.assessments.every(frame=>frame.objective?.goal?.concept===verifiedSemanticProperty));
        assert.ok(response.result.diagnosis.investigations.every(row=>row.obligation.concept===verifiedSemanticProperty));
        assert.equal(setup.opened(),1);
        assert.deepEqual(setup.selected,missFirst?['first','second']:['first']);
        assert.equal(response.status,'blocked');
        assert.ok(response.result.facts.some(row=>row.concept===valueFact));
        assert.ok(!response.result.facts.some(row=>row.concept===verifiedSemanticProperty));
        assert.equal(visible.openGoal,true);
        assert.ok(visible.presentation.includes(value)&&visible.presentation.includes('unconfirmed'));
        assert.ok(visible.citations.some(row=>row.id==='row-'+scope));
        assert.equal(response.result.facts.filter(row=>row.concept===outcomeFact).length,missFirst?2:1);
    }
});

test('strict and denied read modes do not acquire hypotheses',async()=>{
    for(const options of [{strict:true,declared:true},{disabled:true}]){
        const setup=fixture('none',options);
        const {response,visible}=await setup.run();
        assert.equal(response.status,'blocked');
        assert.deepEqual(response.result.calls.map(row=>row.tool),options.strict?['source.verified_none']:[]);
        assert.equal(setup.opened(),0);
        assert.equal(visible,null);
    }
});

test('ambiguity publishes actual source options without promoting a value',async()=>{
    const setup=fixture('archive',{ambiguous:true});
    const {response,visible}=await setup.run();
    assert.equal(response.status,'blocked');
    assert.ok(response.result.facts.some(row=>row.concept===outcomeFact));
    assert.ok(!response.result.facts.some(row=>row.concept===valueFact));
    assert.match(visible.presentation,/Anya Fox.*A\. Fox.*A\. G\. Fox.*did not establish.*tense/u);
    assert.deepEqual(setup.selected,['first']);
});

test('a backend with no matching source capability does not open the encoder or issue a graph read',async()=>{
    const setup=fixture('empty',{noSource:true});
    const {response,visible}=await setup.run();
    assert.equal(response.status,'blocked');
    assert.deepEqual(setup.selected,[]);
    assert.equal(setup.opened(),0);
    assert.match(visible.presentation,/did not make a compatible lookup available/u);
});

test('the original possessor mapping and informational relative retain their distinct semantic scope',()=>{
    const owner='@n semantic-goal.query name="Tessa" name="Hale"';
    const property=unresolvedRelation('@q semantic-goal.query concept="craft" possessor=$n\n'+owner);
    assert.equal(property.anchorRole,'possessor');
    assert.equal(property.answerRole,'value');
    assert.equal(property.witness,'described_property');
    const relative=unresolvedRelation('@q semantic-goal.query concept="coin" property=$f\n'+
        '@f semantic-goal.info concept="collect" tense=past agent=$n\n'+owner);
    assert.equal(relative.answerRole,'relative-gap');
    assert.equal(relative.answerClass,'coin');
    assert.ok(relative.pending.some(slot=>slot.role==='tense'));
    assert.equal(unresolvedRelation('@q semantic-goal.query concept="collect" polarity=asked agent=$n theme="coin"\n'+owner),null);
});

test('an accepted verified source effect solves the original property and preempts hypothesis discovery',async()=>{
    const setup=fixture('exact',{verified:'Handwritten ledger'});
    const {projected,response,visible}=await setup.run();
    assert.equal(response.effectiveRequestText,projected.requestText);
    assert.equal(response.status,'solved',response.cnlText);
    assert.deepEqual(response.result.calls.map(row=>row.tool),['source.verified_exact']);
    assert.equal(setup.opened(),0);
    assert.equal(visible,null);
});

test('a scoped miss names the checked subject, relation directions and retained criteria',async()=>{
    const {response,visible}=await fixture('empty',{missAll:true}).run();
    assert.equal(response.status,'blocked');
    assert.equal(visible.openGoal,true);
    assert.match(visible.presentation,/“collect” for Anya Fox/u);
    assert.match(visible.presentation,/no records for “recorded collection” from Anya Fox and “recorded collection” pointing to Anya Fox/u);
    assert.match(visible.presentation,/did not establish.*tense/u);
});
