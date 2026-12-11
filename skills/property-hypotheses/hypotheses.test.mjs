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

test('the global neighborhood stays fixed and equivalent predicate probes are deduplicated',async()=>{
    const {createPropertyHypothesisIndex}=await import('./index.mjs');
    const rows=['P1','P2','P3','P4','P5','P6'].map(id=>({
        id,iri:'urn:metadata:'+id,matches:[],notes:{
            directClaim:[{value:'urn:claim:'+id,citation:evidence('claim-'+id)[0]}],
            label:[{value:'label '+id,citation:evidence('label-'+id)[0]}],description:[],
            datatype:id==='P4'?[{value:'Quantity'}]:[]
        }
    }));
    const rankCalls=[];
    const index=createPropertyHypothesisIndex({
        vocabulary:{metadata:{release:'frozen'},search(value){return {candidates:rows.filter(row=>row.id===value)};}},
        encoder:{async encode(){return [{vector:new Float32Array(384)}];}},
        vectors:{revision:'frozen',rank(_vector,options){
            rankCalls.push(options);
            return rows.slice(0,options.limit).map(row=>({id:row.id,score:0.8}));
        }}
    });
    const cap=(property,predicate,backend='rdf')=>({property,predicate,backend,direction:'forward',
        revision:'source-v1',claim:'urn:claim:'+property});
    const demand={relation:'novel term',answerRole:'theme'};
    const noForcedNearest=await index.search(demand,[cap('P6','outside')]);
    assert.equal(noForcedNearest.candidates.length,0);
    const found=await index.search(demand,[cap('P1','merged'),cap('P2','merged'),cap('P3','different'),cap('P6','outside')]);
    assert.deepEqual(found.candidates.map(row=>[row.predicate,row.label]),[['merged','label P1'],['different','label P3']]);
    const earlier=await index.search(demand,[cap('P1','P1','graph'),cap('P2','P2','graph')]);
    assert.deepEqual(earlier.candidates.map(row=>row.predicate),['P1','P2']);
    const first=cap('P1','P1','graph');
    const equalRank=[first,{...first,direction:'reverse'},cap('P1','rdf-predicate','rdf')];
    for(const alternatives of [equalRank,equalRank.slice().reverse()]){
        const mixed=await index.search(demand,alternatives);
        assert.deepEqual(new Set(mixed.candidates.map(row=>row.backend)),new Set(['graph','rdf']));
    }
    const literal=await index.search(demand,[{...cap('P4','P4','graph'),datatype:'WikibaseItem'},cap('P4','decimal')]);
    assert.deepEqual(literal.candidates.map(row=>row.predicate),['decimal']);
    assert.ok(rankCalls.every(options=>options.limit===5&&!Object.hasOwn(options,'allowed')));
});

test('noun identity, quantity and polarity keep their distinct evidence roles',()=>{
    const original='@q semantic-goal.query concept="visit" agent=$n location=$city\n'+
        '@n semantic-goal.query name="Jasper" name="Wynn"\n'+
        '@city semantic-goal.query concept="city" identity=asked time=1903';
    const demand=unresolvedRelation(original,{legacyUnresolvedTargets:false});
    assert.equal(demand.asked,'participant');
    assert.equal(demand.answerClass,'city');
    assert.deepEqual(demand.requestedTarget.reference,{$ref:'city'});
    assert.ok(demand.pending.some(row=>row.node==='city'&&row.role==='time'&&row.value===1903));
    const definite=original.replace(' identity=asked','');
    assert.equal(unresolvedRelation(definite,{legacyUnresolvedTargets:false}),null);
    const legacy=original.replace(' identity=asked time=1903','');
    const cue=unresolvedRelation(legacy);
    assert.equal(cue.asked,undefined);
    assert.equal(cue.targetStatus,'unresolved');
    assert.ok(cue.pending.some(row=>row.role==='unresolved identity'));
    const count=original.replace('identity=asked time=1903','quantity=asked');
    assert.equal(unresolvedRelation(count).asked,'count');
    assert.equal(unresolvedRelation(original.replace('concept="visit"','concept="visit" polarity=asked')),null);
    assert.equal(unresolvedRelation(original.replace('identity=asked','identity="asked"')),null);
});
