import assert from 'node:assert/strict';
import test from 'node:test';
import {compilePlanIntuition} from '../lib/intuition/plans.mjs';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {buildToolCatalog,cognitiveRequest} from '../tools/default/index.mjs';
import {reasoningToolByName} from '../tools/default/reasoning.mjs';
import {semanticTool} from '../tools/default/semantic-tool.mjs';
import {installIntentRoles} from '../skills/agenda-routing/catalog.mjs';
import {parseSop,serializeCircuit} from '../lib/sop.mjs';
import {parseObservation} from '../lib/observations.mjs';

const algorithm=reasoningToolByName.get('math.rational.evaluate');
const simpler={...algorithm,observedFacts:undefined,async run(input,context) {
    const {facts,...result}=await algorithm.run(input,context);
    return result;
}};
const input={expression:{op:'divide',args:[{value:42},{value:90}]}};
const intent='answer.exact-value';
async function run(rich,lean,{weights,costs=[1,1],reverse=false}={}) {
    const seed='evidence.compute', seedIntent='answer.record-value';
    const observedFacts=algorithm.observedFacts.map(effect=>({...effect,mode:'state',keys:['input'],memory:'session'}));
    const evidenceProvider=name=>semanticTool({...algorithm,name,observedFacts});
    const tools=[evidenceProvider(rich),semanticTool({...simpler,name:lean}),evidenceProvider(seed)];
    const policy='@intent routing.intent name="'+intent+'" description="Compute one exact rational value."\n'+
        '@rich routing.effect intent=$intent tool="'+rich+'" cost='+costs[0]+'\n'+
        '@minimal routing.effect intent=$intent tool="'+lean+'" cost='+costs[1]+'\n'+
        '@seed_intent routing.intent name="'+seedIntent+'" description="Record one exact value."\n'+
        '@seed_effect routing.effect intent=$seed_intent tool="'+seed+'" cost=1\n';
    if(reverse)tools.reverse();
    const compiled=installIntentRoles(buildToolCatalog(tools),policy);
    const circuits=parseSop(compiled.catalogText).wires;
    const richer=circuits.find(row=>row.type==='tool.spec'&&row.name===rich);
    circuits.push(
        {id:{$ref:'support'},type:'kb.pattern',concept:'rational-evaluation',input:{$var:'input'},exact:{$var:'covered'}},
        {id:{$ref:'support_link'},type:'tool.need',tool:richer.id,order:1,pattern:{$ref:'support'}},
        {id:{$ref:'support_var'},type:'tool.local',tool:richer.id,variable:{$var:'covered'},datatype:'string'}
    );
    compiled.catalogText=serializeCircuit(circuits);
    const session=createThinkingSession({definitions:tools,compiled,
        ...(weights&&{runOptions:{planIntuition:compilePlanIntuition('@w intuition.plan-weight feature="observedRoles" weight='+weights)}})});
    const preceding=await session.submitText(cognitiveRequest(seedIntent,input));
    assert.equal(preceding.status,'solved');
    const start=performance.now(), reply=await session.submitText(cognitiveRequest(intent,input));
    return {reply,elapsedMs:performance.now()-start,catalog:session.registered.catalog};
}

test('actual equal-cost native planning follows the structural scorer across renamed providers',async t=>{
    for(const [rich,lean,reverse]of [['zz.rich','aa.lean',false],['aa.published','zz.checked',true]]) {
        const preferred=await run(rich,lean,{weights:1,reverse});
        const reversed=await run(rich,lean,{weights:-1,reverse});
        for(const [trial,wanted]of [[preferred,rich],[reversed,lean]]) {
            const {reply,catalog}=trial;
            assert.equal(reply.status,'solved');
            assert.equal(reply.observation.value.exact,'7/15');
            assert.deepEqual(reply.result.calls.map(call=>call.tool),[wanted]);
            const scored=reply.result.plans[0].intuition;
            assert.equal(scored.candidates.length,2);
            assert.equal(scored.candidates.find(row=>row.first===rich).features.observedRoles,2);
            assert.equal(scored.selected,Math.max(...scored.candidates.map(row=>row.score)));
            const observation=reply.result.observations[0];
            const observed=parseObservation(observation.text,{catalog,tool:wanted,operation:observation.operation});
            assert.equal(observed.facts.some(row=>row.concept==='rational-evaluation'),wanted===rich);
            t.diagnostic(wanted+' '+trial.elapsedMs.toFixed(1)+' ms');
        }
    }
});
test('ranking cannot beat cost precedence, and absent ranking retains compatibility',async()=>{
    const first=await run('zz.rich','aa.lean',{weights:100,costs:[2,1]});
    assert.equal(first.reply.result.calls[0].tool,'aa.lean');
    const legacy=await run('zz.rich','aa.lean');
    assert.equal(legacy.reply.result.calls[0].tool,'aa.lean');
    assert.equal(legacy.reply.result.plans[0].intuition,undefined);
});

test('ranking policy rejects entity, utterance and tool selectors and undeclared features',()=>{
    for(const source of [
        '@w intuition.plan-weight feature="observedRoles" weight=1 entity="Ada Lovelace"',
        '@w intuition.plan-weight feature="observedRoles" weight=1 text="What did she discover?"',
        '@w intuition.plan-weight feature="observedRoles" weight=1 tool="math.rational.evaluate"',
        '@w intuition.plan-weight feature="preferredProvider" weight=1',
    ])assert.throws(()=>compilePlanIntuition(source),/Invalid plan ranking policy/);
});
