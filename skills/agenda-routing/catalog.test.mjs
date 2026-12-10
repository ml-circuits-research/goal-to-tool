import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {buildToolCatalog,cognitiveRequest} from '../../tools/default/catalog.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {installIntentRoles} from './catalog.mjs';

const source = `@goal routing.intent name="lookup-answer" description="Resolve a verified answer."
@primary routing.effect intent=$goal tool="sample.exact" cost=1 continue-miss=true
@secondary routing.effect intent=$goal tool="sample.archive" cost=6 after=$primary`;
function definitions() {
    const def = (name,run) => ({name,kind:'read',family:'test',description:'Probe source',
        inputFields:[field('name','string')],run});
    return [def('sample.archive',input => result({value:'archived '+input.name},'Archive observation.')),
        def('sample.exact',input => input.name === 'present' ? result({value:'exact'},'Exact observation.') :
            result({reason:'missing'},'Definite miss.',{status:'not-found'}))];
}

test('the native executive chooses the cheapest provider and replans after real negative evidence', async () => {
    const defs=definitions(), compiled=installIntentRoles(buildToolCatalog(defs),source);
    for (const [name,expected] of [['present',['sample.exact']], ['missing',['sample.exact','sample.archive']]]) {
        const session=createThinkingSession({definitions:defs,compiled});
        const answer=await session.submitText(cognitiveRequest('lookup-answer',{name}));
        assert.equal(answer.status,'solved',answer.result?.detail);
        assert.deepEqual(answer.result.calls.map(call=>call.handler),expected);
        const facts=answer.result.facts.filter(fact=>fact.concept==='intent-result');
        assert.equal(facts.length,1);
        assert.equal(facts[0].tool,expected.at(-1));
        if(name==='missing') assert.equal(answer.result.facts.find(f=>f.tool==='sample.exact').status,'not-found');
    }
});

test('closed, unmatched or unsafe observations never admit the alternate provider', async () => {
    const defs=definitions().map(def=>def.name==='sample.exact' ?
        {...def,run:() => result({reason:'ambiguous'},'Ambiguous observation.',{status:'invalid'})} : def);
    const session=createThinkingSession({definitions:defs,compiled:installIntentRoles(buildToolCatalog(defs),source)});
    const answer=await session.submitText(cognitiveRequest('lookup-answer',{name:'test'}));
    assert.equal(answer.status,'tool_stopped');
    assert.deepEqual(answer.result.calls.map(call=>call.handler),['sample.exact']);
    assert.ok(!answer.result.facts.some(fact=>fact.concept==='intent-result'));
    assert.throws(() => installIntentRoles(buildToolCatalog([...defs,
        {name:'sample.write',kind:'write',description:'Untrusted effect',family:'test',inputFields:[],run:()=>{}}]),source.replace('sample.archive','sample.write')),
    /unsafe intent provider/u);
});
