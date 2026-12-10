import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {proveSemanticPolarity} from '../semantic-polarity/index.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {createPublicPropositionStrategy} from './index.mjs';

const sourceText=await readFile(new URL('goal.sop',import.meta.url),'utf8');
const strategy=createPublicPropositionStrategy(sourceText);
const question={
    text:'Did Ada Rose paint Harbor?',
    sop:'@g semantic-goal.query concept="paint" tense=past polarity=asked agent=$a theme="Harbor"\n'+
        '@a semantic-goal.query name="Ada" name="Rose"',
    syntax:['@cl syntax.clause form=interrogative auxiliary="Did" verb="paint" subject=$a complement=$h\n'+
        '@a syntax.nominal dependent="Ada" head="Rose"\n@h syntax.nominal head="Harbor"']
};
function fixture({negative=false,unrelated=false,corrupt=false,incomplete=false}={}){
    const target=unrelated?'Queens':'Harbor';
    const text=negative?'Ada Rose did not paint '+target+'.':'Ada Rose painted '+target+'.';
    const source={id:'sample:3',title:'Ada Rose',text,source:'fixture',sourceRevision:'snapshot:3',url:'https://example.com/rose'};
    const preparePropositionSource=async()=>[{start:corrupt?1:0,end:text.length,text,
        goals:['@o semantic-goal.info concept="paint" tense=past '+(negative?'polarity=negative ':'')+
            'agent=$a theme="'+target+'"\n@a semantic-goal.query name="Ada" name="Rose"'],
        syntax:incomplete?[]:['@cl syntax.clause form=declarative '+(negative?'auxiliary="did" negation="not" verb="paint"':'verb="painted"')+
            ' subject=$a complement=$h\n@a syntax.nominal dependent="Ada" head="Rose"\n@h syntax.nominal head="'+target+'"'],
        unread:[]}];
    return {passageSearch:()=>({async search(){return {passages:[source]};}}),preparePropositionSource};
}
async function run(input,settings,extras=[]){
    const definitions=[...strategy.tools.map((tool,index)=>semanticTool({...tool,name:'source.operation-'+index})),...extras];
    const generated=buildToolCatalog(definitions);
    const compiled={...generated,catalogText:generated.catalogText+sourceText};
    const session=createThinkingSession({definitions,compiled,context:fixture(settings)});
    const plan=strategy.project(input);
    assert.ok(plan);
    assert.equal(plan.evidence.originalSemanticGoal,input.sop);
    const response=await session.submitText(plan.requestText);
    return {response,display:strategy.present(response,{catalog:session.registered.catalog})};
}

test('the same catalog chain returns exact supported and contradicted propositions',async()=>{
    for(const negative of [false,true]){
        const {response,display}=await run(question,{negative});
        assert.equal(response.status,'solved',response.cnlText);
        assert.equal(display?.observation?.value.answer,negative?'no':'yes');
        assert.equal(display.observation.value.citations.length,1);
        const [source]=display.observation.value.citations;
        assert.equal(source.text.slice(source.start,source.end),source.quote);
        assert.equal(source.sourceRevision,'snapshot:3');
    }
});
test('temporal and other unverified conditions stay open with provenance-checked evidence',async()=>{
    const qualified={...question,text:'Did Ada Rose paint Harbor before 1901?',
        sop:question.sop.replace('theme="Harbor"','theme="Harbor" time=$when')+
            '\n@when semantic-goal.info relation=before theme=1901'};
    const {response,display}=await run(qualified);
    assert.equal(response.status,'blocked',response.cnlText);
    assert.ok(response.result.facts.some(row=>row.concept==='public-proposition-excerpt'));
    assert.ok(response.result.facts.every(row=>row.concept!=='verified-public-proposition'));
    assert.equal(display?.openGoal,true);
    assert.equal(display.observation,undefined);
    assert.match(display.presentation,/leaves the full proposition unresolved/);
    assert.match(display.citations[0].quote,/painted Harbor/);
    assert.equal((await run(qualified,{unrelated:true})).display?.openGoal,undefined);
    assert.equal((await run(qualified,{corrupt:true})).display?.openGoal,undefined);
});
test('unsupported private, unnamed or unattested scopes do not request public evidence',()=>{
    for(const input of [
        {...question,text:'Did she paint Harbor?'},
        {...question,text:'Did she paint Harbor?',sop:question.sop.split('\n')[0].replace('agent=$a','agent=she')},
        {...question,sop:question.sop.replace('theme="Harbor"','source="private" theme="Harbor"')},
        {...question,sop:question.sop.replace('polarity=asked','polarity=negative')},
    ])assert.equal(strategy.project(input),null);
});

test('a catalog-compatible alternative can solve after the first verifier reports candidate evidence',async()=>{
    const checker=strategy.tools.at(-1);
    const alternative=semanticTool({...checker,name:'external.complete-proposition',cost:8,prerequisites:[],
        observedFacts:[checker.observedFacts[0]],async run(input){
            assert.equal(input.sop,question.sop);
            const checkedFixture=fixture();
            const {passages:[source]}=await checkedFixture.passageSearch().search();
            const assertions=await checkedFixture.preparePropositionSource();
            const proof=proveSemanticPolarity({source,question:{...input,unread:[]},
                assertions:assertions.map(row=>({...row,sop:row.goals[0]}))});
            assert.equal(proof.status,'supported');
            const citations=proof.evidence.map(row=>({id:source.id,title:source.title,url:source.url,
                text:source.text,start:row.start,end:row.end,quote:row.text}));
            const payload={answer:proof.answer,disposition:'verified-proposition',citations};
            return result(payload,'The independently checked source supports this proposition.',
                {epistemic:'observed',evidence:citations,facts:[{concept:'verified-public-proposition',input,payload}]});
        }});
    const {response,display}=await run(question,{incomplete:true},[alternative]);
    assert.equal(response.status,'solved',response.cnlText);
    assert.ok(response.result.facts.some(row=>row.concept==='public-proposition-excerpt'));
    assert.deepEqual(response.result.calls.slice(-2).map(call=>call.tool),['source.operation-2','external.complete-proposition']);
    assert.deepEqual(response.result.calls.at(-1).args.input,response.result.calls.at(-2).args.input);
    assert.equal(display.observation.value.answer,'yes');
});
