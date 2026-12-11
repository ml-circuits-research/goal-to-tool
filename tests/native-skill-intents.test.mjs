import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {parseSop} from '../lib/sop.mjs';
import {buildToolCatalog,defaultTools} from '../tools/default/index.mjs';
import {createSkillGrounder} from '../tools/skill-grounder.mjs';
import {conversationToolDefinitions} from '../tools/conversation-tools.mjs';
import {installIntentRoles} from '../skills/agenda-routing/catalog.mjs';
import {createArithmeticGrounder} from '../skills/arithmetic/index.mjs';
import {createContinuationGrounder} from '../skills/continuation/index.mjs';

const source=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const catalogText=await source('catalog/default/skills.sop');
const policy=await source('catalog/default/intent-providers.sop');
const grammarText=await source('skills/arithmetic/grammar.sop');
const definitions=conversationToolDefinitions;
const schema=sop=>parseSop(sop).wires[0].concept;
const question='@g semantic-goal.query concept="list" agent=assistant theme=$q\n@q semantic-goal.query concept="question" property="open" quantity=several';
const average='@g semantic-goal.query concept="compute" theme=$q topic=1 topic=2 topic=3\n@q semantic-goal.query concept="average"';
const arithmeticGoal='@q semantic-goal.query concept="amount" quantity=asked';
const arithmetic=(left,right)=>[
    '@c syntax.clause form="interrogative" verb="is" discourse="what" complement=$o',
    '@o syntax.coordination conjunct=$a conjunct=$b conjunction="plus"',
    '@a syntax.nominal head="'+left+'"',
    '@b syntax.nominal head="'+right+'"',
].join('\n');

test('arithmetic lowers to the desired value and observes exact math from the unchanged provider',async()=>{
    const text='What is 9007199254740993 plus 2?';
    const input={text,syntax:[arithmetic('9007199254740993','2')]};
    const legacy=createArithmeticGrounder({grammarText})(arithmeticGoal,input);
    const native=createArithmeticGrounder({grammarText,nativeIntents:true})(arithmeticGoal,input);
    assert.equal(schema(legacy.requestText),'math.rational.evaluate');
    assert.equal(schema(native.requestText),'answer.exact-rational-value');
    assert.equal(native.evidence.syntax,input.syntax[0]);
    const session=createThinkingSession({definitions,compiled:installIntentRoles(buildToolCatalog(definitions),policy)});
    const observed=await session.submitText(native.requestText);
    assert.equal(observed.observation.tool,'math.rational.evaluate');
    assert.deepEqual(observed.observation.value,{numerator:'9007199254740995',denominator:'1',exact:'9007199254740995'});
    assert.equal(observed.result.calls[0].tool,observed.observation.tool);
});

test('declarative read observes existing host state, and operand continuation retains the abstract request',async()=>{
    const compiled=installIntentRoles(buildToolCatalog(definitions),policy);
    const session=createThinkingSession({definitions,compiled,questions:[
        {id:'test_q',text:'Which room?',datatype:'string'},
    ]});
    const ground=createSkillGrounder({catalogText,definitions,nativeIntents:true});
    const list=ground(question);
    assert.equal(schema(list.requestText),'answer.workspace-questions');
    assert.equal((await session.submitText(list.requestText)).observation.value.rows[0].id,'test_q');
    const continuation=createContinuationGrounder({catalog:session.registered.catalog,ground});
    const first=ground(average);
    assert.equal(schema(first.requestText),'answer.descriptive-statistics');
    const operandShape='@root semantic-goal.task concept="compute" agent=assistant theme=$mean\n'+
        '@mean semantic-goal.query concept="average" theme=1 theme=2 theme=3';
    assert.equal(ground(operandShape).requestText,first.requestText);
    const scoped=operandShape.replace('theme=3','theme=3 time="today"');
    assert.notEqual(ground(scoped).status,'grounded');
    const duplicate=operandShape.replace('theme=$mean','theme=$mean topic=1 topic=2 topic=3');
    assert.equal(ground(duplicate).status,'unmatched');
    assert.throws(()=>createSkillGrounder({catalogText:catalogText.replace('alternative="theme.theme"','alternative="topic"'),
        definitions,nativeIntents:true}),/Invalid alternative role paths/u);
    continuation.observe({plan:first,response:await session.submitText(first.requestText)});
    continuation.beginTurn();
    const follow=continuation.ground('@g semantic-goal.task concept="use" agent=assistant theme=4 theme=8 frequency="instead"',{
        text:'Use 4 and 8 instead.',
        syntax:['@c syntax.clause form="imperative" verb="use" modifier="instead" complement=$s\n'+
            '@s syntax.coordination conjunct=$a conjunct=$b conjunction="and"\n'+
            '@a syntax.nominal head="4"\n@b syntax.nominal head="8"'],
    });
    assert.equal(follow.status,'grounded',JSON.stringify(follow));
    assert.equal(schema(follow.requestText),'answer.descriptive-statistics');
    const result=await session.submitText(follow.requestText);
    assert.equal(result.observation.tool,'math.statistics.describe');
    assert.equal(result.observation.value.mean,6);
});

test('the same skill still lowers when the canonical provider is absent',async()=>{
    const standalone=catalogText.split('\n').filter(line=>/^@(?:stats|mean)(?:_| )/u.test(line)).join('\n');
    const alternative={
        name:'app.statistics.fixture',kind:'pure',family:'external-statistics',
        inputFields:[{name:'values',datatype:'Numbers'}],description:'Return a fixture result for a verified numeric input.',
        run(input){
            assert.deepEqual(input,{values:[1,2,3]});
            return {status:'ok',complete:true,epistemic:'entailed',value:{mean:2},evidence:[],summary:'Fixture mean is 2.'};
        },
    };
    const selector='@stat routing.intent name="answer.descriptive-statistics" description="Describe numeric values."\n'+
        '@provider routing.effect intent=$stat tool="app.statistics.fixture" cost=1';
    const native=createSkillGrounder({catalogText:standalone,definitions:[alternative],nativeIntents:true})(average);
    const prior=createSkillGrounder({catalogText,nativeIntents:true})(average);
    assert.equal(native.requestText,prior.requestText);
    const session=createThinkingSession({definitions:[alternative],
        compiled:installIntentRoles(buildToolCatalog([alternative]),selector)});
    const result=await session.submitText(native.requestText);
    assert.equal(result.observation.tool,'app.statistics.fixture');
    assert.equal(result.observation.value.mean,2);
    assert.deepEqual(result.result.calls.map(call=>call.tool),['app.statistics.fixture']);
    const changed={...alternative,name:'app.statistics.write',kind:'write'};
    assert.throws(()=>installIntentRoles(buildToolCatalog([changed]),selector.replaceAll(alternative.name,changed.name)),/unsafe intent provider/u);
    assert.equal(defaultTools.some(tool=>tool.name===alternative.name),false);
});
