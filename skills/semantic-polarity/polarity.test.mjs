import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proveSemanticPolarity} from './index.mjs';

const question={
    text:'Did Ada paint the mural?',
    sop:'@g semantic-goal.query concept="paint" tense=past polarity=asked agent="Ada" theme=$m\n'+
        '@m semantic-goal.query concept="mural"',
    syntax:['@cl syntax.clause form=interrogative auxiliary="Did" verb="paint" subject=$a complement=$m\n'+
        '@a syntax.nominal head="Ada"\n@m syntax.nominal dependent="the" head="mural"'],
    unread:[],
};
function assertion({negative=false,start=0}={}) {
    const text=negative?'Ada did not paint the mural.':'Ada painted the mural.';
    return {start,end:start+text.length,text,unread:[],
        sop:'@g semantic-goal.info concept="paint" tense=past '+(negative?'polarity=negative ':'')+
            'agent="Ada" theme=$m\n@m semantic-goal.query concept="mural"',
        syntax:['@a syntax.nominal head="Ada"\n@cl syntax.clause form=declarative '+
            (negative?'auxiliary="did" negation="not" verb="paint"':'verb="painted"')+
            ' subject=$a complement=$m\n@m syntax.nominal dependent="the" head="mural"']};
}
const prove=(assertions,q=question,text=assertions.map(row=>row.text).join(' '))=>
    proveSemanticPolarity({source:{id:'selected',text},question:q,assertions});

test('positive and explicit negative evidence return identical-role proofs with UTF-16 offsets',()=>{
    for (const negative of [false,true]) {
        const row=assertion({negative,start:2});
        const result=prove([row],question,'  '+row.text);
        assert.equal(result.answer,negative?'no':'yes');
        assert.equal(result.type,'source-semantic-polarity');
        assert.equal(result.proposition.roles.agent.value,'ada');
        assert.equal(result.proposition.roles.theme.value,'mural');
        assert.deepEqual(result.evidence.map(({sourceId,start,end,text})=>({sourceId,start,end,text})),
            [{sourceId:'selected',start:2,end:row.end,text:row.text}]);
    }
});

test('a changed predicate, role, unsupported modifier, or erased negation cannot prove a proposition',()=>{
    const row=assertion(), negative=assertion({negative:true});
    const withTime={...row,sop:row.sop.replace('theme=$m','theme=$m time=2021')};
    const swapped={...row,sop:row.sop.replace('agent="Ada" theme=$m','agent=$m theme="Ada"')};
    const negationLoss={...negative,sop:negative.sop.replace('polarity=negative ','')};
    const withoutPredicate={...row,sop:row.sop.replace('concept="paint" ','')};
    const differentVerb={...row,text:row.text.replace('painted','sketched'),
        end:row.end+1,syntax:[row.syntax[0].replace('painted','sketched')]};
    for (const variant of [withTime,swapped,negationLoss,withoutPredicate,differentVerb])
        assert.equal(prove([variant]).status,'undetermined');
    const wrongScope={...row,sop:row.sop.replace('theme=$m','theme=$m location="gallery"')};
    assert.equal(prove([wrongScope]).status,'undetermined');
    assert.equal(prove([row],{...question,syntax:[question.syntax[0]+
        '\n@x syntax.relation from=$cl to=$m attachment=ambiguous']}).status,'undetermined');
});

test('contradictory or incompletely read source text cannot yield a proof',()=>{
    const yes=assertion(), no=assertion({negative:true,start:yes.end+1});
    assert.equal(prove([yes,no]).reason,'contradictory-source');
    assert.equal(prove([yes],question,yes.text+' '+no.text).reason,'incomplete-source-coverage');
    assert.equal(prove([{...yes,unread:['uncertain span']}]).status,'undetermined');
});

test('partial readings retain an exact attributed sentence without concluding for the source',()=>{
    const yes=assertion(), second='If rain stops, Ada will paint the mural.';
    const text=yes.text+' '+second;
    const secondStart=yes.end+1;
    const unsupported={text:second,start:secondStart,end:text.length,unread:[]};
    for (const rows of [[yes],[yes,unsupported]]) {
        const result=prove(rows,question,text);
        assert.equal(result.status,'undetermined');
        assert.equal(result.answer,undefined);
        assert.deepEqual(result.evidence.map(({sentenceId,status,text})=>({sentenceId,status,text})),
            [{sentenceId:'selected#0-'+yes.end,status:'supported',text:yes.text}]);
    }
    const no=assertion({negative:true,start:yes.end+1});
    const conflict=prove([yes,no]);
    assert.equal(conflict.reason,'contradictory-source');
    assert.deepEqual(conflict.evidence.map(row=>row.status),['supported','contradicted']);
});

test('role swaps, embedded source fragments, or reordered question tokens cannot create evidence',()=>{
    const yes=assertion();
    const prefix='When asked, ';
    assert.deepEqual(prove([{...yes,start:prefix.length,end:prefix.length+yes.end}],question,prefix+yes.text).evidence,[]);
    const left='Did Ada paint Mira?', right='Mira painted Ada.';
    const named={...question,text:left,sop:question.sop.split('\n')[0].replace('theme=$m','theme="Mira"'),
        syntax:[question.syntax[0].replace('dependent="the" head="mural"','head="Mira"')]};
    const swapped={...yes,text:right,end:right.length,sop:named.sop.replace('semantic-goal.query','semantic-goal.info')
        .replace(' polarity=asked',''),syntax:[yes.syntax[0].replace('dependent="the" head="mural"','head="Mira"')]};
    assert.deepEqual(prove([swapped],named).evidence,[]);
    assert.deepEqual(prove([yes],{...question,text:'Ada did paint the mural?'}).evidence,[]);
    assert.deepEqual(prove([{...yes}, {...yes}]).evidence,[]);
});
