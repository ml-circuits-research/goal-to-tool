import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {compileCatalogRead} from './index.mjs';
import {createCatalogContext} from './continuation.mjs';
import {pantheon,geonamesCities} from './sources.mjs';
const source=(await Promise.all(['pantheon.sop','geonames.sop'].map(name=>readFile(new URL(name,import.meta.url),'utf8')))).join('\n');
const project=compileCatalogRead(source);
const forms=(await Promise.all(['../source-dialogue-grammar/grammar/pronouns.sop','reference-forms.sop']
    .map(name=>readFile(new URL(name,import.meta.url),'utf8')))).join('\n');
const make=()=>createCatalogContext({project,referenceGrammar:forms});
const physical=(name,id)=>{
    const text='What is the population of '+name+'?';
    const sop='@g semantic-goal.query concept="population" possessor="'+name+'"';
    return {name,id,text,sop,attribute:'population',spec:geonamesCities};
};
const biography=(name,id)=>({name,id,text:'What is the occupation of '+name+'?',
    sop:'@g semantic-goal.query concept="occupation" possessor=$name\n@name semantic-goal.query '+name.split(' ').map(n=>'name="'+n+'"').join(' '),
    attribute:'occupation',spec:pantheon});
const cite=({id,spec})=>({id,source:spec.source,sourceRevision:spec.revision,url:'https://example.com/shard#L9'});
function observe(state,turn,row,options={}) {
    const {name,id,attribute,spec,text,sop}=row;
    const tool='catalog.read';
    state.observe({turn,selectionEligible:true,response:{status:'solved',result:{calls:[{handler:tool}]},
        observation:{tool,status:'ok',epistemic:'observed',complete:true,input:{text,sop},
            value:{entity:{id,name},attribute,catalogProfile:spec.name,values:[{value:'example'}],citations:[cite(row)]},...options}}});
}
test('same-record property transfer requires preceding complete observed receipts and identical inputs',()=>{
    const state=make();
    const row=physical('Gothenburg','2711537');
    state.beginTurn(1);
    observe(state,1,row);
    state.beginTurn(2);
    const sop='@g semantic-goal.query concept="timezone" possessor=$old\n@old semantic-goal.query concept="population" possessor="Gothenburg"';
    const goal=sop.replace('concept="timezone"','concept="zone" property="time"');
    const text='What is its time zone?';
    assert.equal(state.lower(goal,{text})?.evidence.retainedCatalog.id,row.id);
    const bound=state.resolve({sop:goal,text,syntax:'',catalogBinding:'1_'+row.id});
    assert.equal(bound.projection.entity,row.name.toLowerCase());
    assert.equal(bound.projection.attribute,'timezone');
    assert.equal(state.resolve({sop:goal,text,syntax:'',catalogBinding:'1_injected'}),null);
    assert.equal(state.resolve({sop:goal,text:'What is its elevation?',syntax:'',catalogBinding:'1_'+row.id}),null);
    const independent=make();
    independent.beginTurn(2);
    assert.equal(independent.lower(goal,{text}),null);
    state.beginTurn(3);
    assert.equal(state.lower(goal,{text}),null);
});

test('conflicting older names and unsupported predicates do not read a source',()=>{
    const state=make();
    state.beginTurn(8);
    const provenance=biography('Ada Lovelace','974');
    observe(state,8,provenance);
    state.beginTurn(9);
    const original='@g semantic-goal.query concept="birthplace" possessor=$owner\n@owner semantic-goal.query name="Jane" name="Austen"';
    const text='What was their birthplace?';
    assert.ok(state.lower(original,{text}));
    assert.equal(state.resolve({sop:original,text,syntax:'',catalogBinding:'8_974'}).status,'clarify');
    assert.equal(state.lower(original.replace('birthplace','nationality'),{text:'What was their nationality?'}),null);
    assert.equal(state.lower(original,{text:'What is its birthplace?'}),null);
    const candidate=make();
    candidate.beginTurn(1);
    observe(candidate,1,provenance,{epistemic:'candidate'});
    candidate.beginTurn(2);
    assert.equal(candidate.lower(original,{text}),null);
});

test('doctype declarations veto unsupported freshness and compound scope',()=>{
    const sop='@g semantic-goal.query concept="population" possessor="Gothenburg"';
    assert.equal(project(sop,'What is the current population of Gothenburg?'),null);
    assert.equal(project(sop,'What is the population of Gothenburg and the weather?'),null);
    assert.equal(project(sop,'What is the population of Gothenburg?').attribute,'population');
});

test('shared gendered forms use a witnessed role and defer with two possible people',()=>{
    const sole=make();
    const ada=biography('Ada Lovelace','974'), jane=biography('Jane Austen','1590');
    sole.beginTurn(1);
    observe(sole,1,ada);
    sole.beginTurn(2);
    const birth='@g semantic-goal.query concept="bear" tense=past theme=$owner location=asked\n'+
        '@owner semantic-goal.query name="Ada" name="Lovelace"';
    assert.equal(sole.lower(birth,{text:'Where was she born?'})?.evidence.retainedCatalog.id,ada.id);
    const possession='@g semantic-goal.query concept="birthplace" possessor=$owner\n'+
        '@owner semantic-goal.query name="Ada" name="Lovelace"';
    const her='What is her birthplace?';
    assert.equal(sole.lower(possession,{text:her}),null);
    const syntax='@x syntax.clause form=interrogative subject=$nominal\n@nominal syntax.nominal dependent="her" head="birthplace"';
    assert.equal(sole.lower(possession,{text:her,syntax})?.evidence.retainedCatalog.id,ada.id);
    const nonPossessive=syntax.replace('dependent="her" head="birthplace"','head="her"');
    assert.equal(sole.lower(possession,{text:her,syntax:nonPossessive}),null);

    observe(sole,2,jane);
    sole.beginTurn(3);
    const alternate=birth.replace('name="Ada" name="Lovelace"','name="Jane" name="Austen"');
    const text='Where was she born?';
    assert.ok(sole.lower(alternate,{text}));
    assert.equal(sole.resolve({sop:alternate,text,syntax:'',catalogBinding:'2_1590'}).status,'clarify');
    assert.equal(sole.lower(alternate,{text:'Where was she born if that report is true?'}),null);
});
