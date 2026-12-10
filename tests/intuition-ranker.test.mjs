import {loadCatalog} from '../lib/contracts.mjs';
import {parseObservation} from '../lib/observations.mjs';
import {buildToolCatalog,cognitiveResult} from '../tools/default/catalog.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {cognitiveRequest, defaultToolByName} from '../tools/default/index.mjs';

const candidate = {id:'e1',concept:'edge',roles:{from:'a',to:'b',cost:1}};
const input = {goal:{concept:'route',start:'a',target:'b'},candidates:[candidate],limit:1};

test('an injected async ranker yields a candidate receipt with bounded scores and host-defined rank fields', async () => {
    const intuitionRanker = async ({goal,candidates,limit}) => {
        assert.deepEqual(goal,input.goal);
        assert.equal(limit,1);
        return {candidates:[{candidate:candidates[0],score:-2.5,rank:99}],examined:1,modelId:'host-ranker',complete:true};
    };
    const session = createThinkingSession({intuitionRanker});
    const response = await session.submitText(cognitiveRequest('intuition-relevance',input));
    assert.equal(response.status,'solved');
    assert.equal(response.observation.epistemic,'candidate');
    assert.deepEqual(response.observation.value,{
        ranked:[{candidate,score:-2.5,rank:1}],examined:1,modelId:'host-ranker',retrievalComplete:false,
    });
    assert.deepEqual(response.observation.evidence,[]);
});

test('an injected ranker cannot alter a premise or fabricate a proof receipt', async () => {
    const intuitionRanker = ({candidates}) => {
        candidates[0].roles.cost = 0;
        return {candidates:[{candidate:candidates[0],score:5}],examined:1,modelId:'host-ranker'};
    };
    const tool = defaultToolByName.get('intuition-relevance');
    const catalog=loadCatalog(buildToolCatalog([tool]).catalogText);
    const source=await tool.run(input,{intuitionRanker,catalog,operationId:'check_ranker'});
    const rejected=cognitiveResult(parseObservation(source,{catalog,tool:tool.name,operation:'check_ranker'}),tool.name);
    assert.equal(rejected.status,'invalid');
    assert.equal(rejected.complete,false);
    assert.deepEqual(rejected.evidence,[]);
    assert.match(rejected.value.reason,/outside the supplied pool/u);
    assert.equal(candidate.roles.cost,1);
    assert.throws(() => createThinkingSession({intuitionRanker:{}}),/must be callable/u);
});
