import assert from 'node:assert/strict';
import test from 'node:test';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {projectNamedProperty,semanticPropertyIntent,namedCatalogIntent} from '../catalog-read/native-focus.mjs';
import {compilePropertyVocabulary,readPropertyGoal,readUnqualifiedProperty} from './index.mjs';
import {readPropertyPatterns} from './build-asset.mjs';

const ref=id=>({$ref:id});
const q=(id,fields)=>({id:ref(id),type:'semantic-goal.query',...fields});
const read=rows=>{
    const sop=emitSemantic(rows);
    assert.equal(checkSemanticGoal(sop).ok,true,sop);
    return {sop,goal:readPropertyGoal(sop)};
};

test('generated property graphs preserve named ownership, association, asked roles and scope',t=>{
    const report={unqualified:0,events:0,pending:0,refused:0};
    for(let index=0;index<30;index++)for(const role of ['possessor','whole','purpose','association']){
        const choice=index%2===0;
        const name=['Riva'+index,'Ordel'+index];
        const field=['finish','texture','capacity'][index%3];
        const root='q_'+index+'_'+role, owner='n_'+index+'_'+role, event='e_'+index+'_'+role;
        const codes=choice?ref(owner):name[0];
        const extra=choice?[q(owner,{name})]:[];
        const ordinary=role==='association'?[q(root,{concept:field,property:ref(event)}),
            q(event,{concept:index%2?'have':'use',tense:'present',agent:codes}),...extra]:
            [q(root,{concept:field,[role]:codes}),...extra];
        const {sop,goal}=read(ordinary);
        assert.equal(goal.attribute,field);
        assert.equal(goal.entity,(choice?name.join(' '):name[0]).toLowerCase());
        assert.equal(goal.requestedRole,'value');
        const pending=role==='whole'||role==='purpose'?[role]:
            role==='association'&&index%2===0?['association']:[];
        assert.deepEqual(goal.obligations.map(row=>row.role),pending);
        assert.equal(goal.evidence.witness.length,ordinary.length);
        assert.equal(projectNamedProperty(sop,{text:'Read the property.'}).intent,pending.length?semanticPropertyIntent:namedCatalogIntent);
        if(!pending.length)report.unqualified++;
        const expanded=[{...ordinary[0],time:1880,polarity:'negative'},...ordinary.slice(1)];
        const qualified=read(expanded);
        assert.deepEqual(qualified.goal.obligations.slice(pending.length).map(row=>[row.role,row.value]),[['time',1880],['polarity','negative']]);
        assert.equal(readUnqualifiedProperty(qualified.sop),null);
        assert.equal(projectNamedProperty(qualified.sop,{text:'Read the property.'}).intent,semanticPropertyIntent);
        report.pending++;
        const unsupported=[{...ordinary[0],beneficiary:'assistant'},...ordinary.slice(1)];
        assert.equal(read(unsupported).goal,null);
        report.refused++;
        if(role==='association')continue;
        const eventRoot=q(root,{concept:'die',tense:'past',agent:codes,
            ...(role==='possessor'?{time:'asked'}:role==='whole'?{time:'year'}:{location:'asked'})});
        const eventGoal=read([eventRoot,...extra]).goal;
        assert.equal(eventGoal.requestedRole,role==='possessor'?'time':role==='whole'?'year':'location');
        assert.equal(eventGoal.attribute,role==='purpose'?'death place':'death date');
        assert.equal(eventGoal.evidence.predicate,'die');
        assert.equal(eventGoal.evidence.tense,'past');
        report.events++;
    }
    t.diagnostic(JSON.stringify(report));
});

test('shared owner references and type scope remain explicit and unrelated node copies fail',()=>{
    const common=q('owner',{concept:'person',name:['Vesta','Vale'],animacy:'human',gender:'female'});
    const root=q('top',{concept:'height',possessor:ref('owner'),whole:ref('owner')});
    const {goal}=read([root,common]);
    assert.deepEqual(goal.obligations,[{role:'whole',kind:'ref',value:ref('owner')},{role:'entity-class',value:'person'},{role:'gender',value:'female'},{role:'animacy',value:'human'}]);
    assert.deepEqual(goal.evidence.witness.map(row=>row.wire),['top','owner']);
    const duplicate={...common,id:ref('copy')};
    assert.equal(read([{...root,whole:ref('copy')},common,duplicate]).goal,null);
});

test('syntax coverage cannot authorize an unhandled semantic capture or literal asked marker',async()=>{
    const source=await readPropertyPatterns();
    assert.throws(()=>compilePropertyVocabulary(source.replace('name="time" use="constraint"','name="time" use="provenance"')),/Unmapped/u);
    assert.throws(()=>compilePropertyVocabulary(source+`
@discarded property-goal.term kind="string" capture="disregardedScope"
@unhandled property-goal.role node=$described_property_root key="beneficiary" order="sequence" item=$discarded
`),/Unmapped/u);
    const literal='@q semantic-goal.query concept="die" tense=past agent="Vesta" time="asked"';
    const forced=checkSemanticGoal(literal);
    assert.equal(forced.ok,true);
    assert.equal(readPropertyGoal(literal),null);
    const actor=read([q('q',{concept:'paint',tense:'past',agent:'asked',theme:'Parasol'})]).goal;
    assert.equal(actor.requestedRole,'agent');
    assert.equal(actor.attribute,'painter');
});

test('mixed association and lexical modifiers retain both the requested field and its witness',()=>{
    const {goal}=read([q('root',{concept:'language',property:['official',ref('association')],inferred:['concept','property']}),
        q('association',{concept:'use',tense:'present',agent:'Latoria',theme:ref('root')})]);
    assert.equal(goal.attribute,'official language');
    assert.equal(goal.alternativeAttribute,'language official');
    assert.deepEqual(goal.evidence.inferred,['concept','property']);
    assert.equal(goal.evidence.witness.flatMap(row=>row.slots).length,9);
    assert.deepEqual(goal.obligations,[{role:'association',value:'use'}]);
    const differentTarget=read([q('root',{concept:'language',property:ref('association')}),
        q('association',{concept:'use',tense:'present',agent:'Latoria',theme:ref('other')}),
        q('other',{concept:'script'})]);
    assert.equal(differentTarget.goal,null);
});

test('an explicitly requested year preserves its noun wire under the declared event projection',()=>{
    const root=q('event',{concept:'die',tense:'past',agent:ref('person'),time:ref('year')});
    const person=q('person',{name:['Nola','Mercer']});
    const typed=read([root,person,q('year',{concept:'year',identity:'asked'})]);
    const legacy=read([q('event',{concept:'die',tense:'past',agent:ref('person'),time:'year'}),person]);
    assert.equal(typed.goal.requestedRole,'year');
    assert.equal(legacy.goal.attribute,typed.goal.attribute);
    assert.deepEqual(typed.goal.evidence.requestedTarget.reference,ref('year'));
    assert.equal(typed.goal.evidence.originalSemanticGoal,typed.sop);
    for(const request of [
        q('year',{concept:'year'}),q('year',{concept:'month',identity:'asked'}),
        q('year',{concept:'year',identity:'asked',relation:'before',time:1899})
    ])assert.equal(read([root,person,request]).goal,null);
});
