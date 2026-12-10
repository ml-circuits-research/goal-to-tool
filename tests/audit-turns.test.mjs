import assert from 'node:assert/strict';
import {test} from 'node:test';
import {auditTrace,auditToolDefinitions} from '../scripts/audit-turns.mjs';
import {replaySelectedSource} from '../scripts/audit-turn-replay.mjs';
import {defaultTools} from '../tools/default/index.mjs';

const good='@g semantic-goal.query concept="hardness" possessor="Calcite"';
test('semantic diagnostics preserve absence, incomplete output and actual invalid findings separately',()=>{
    const {aggregate,turns}=auditTrace([
        {id:'unobserved',status:'needs_input'},
        {id:'missing',stages:[]},
        {id:'unretained',semanticStages:[{captured:false}]},
        {id:'empty',semanticStages:[{circuits:[],unread:['qualifier']}]},
        {id:'valid-multiple',semanticStages:[{circuits:[good,good]}]},
        {id:'damaged',semanticStages:[{circuits:[good,'@g semantic-goal.query concept=asked']}]},
        {id:'unknown',semanticStages:[{circuits:[good]}],attempts:[{status:'unsupported-goal'}]}
    ]);
    assert.deepEqual(aggregate.stagePresence,{'unobserved-stage':1,'missing-stage':1,'observed-stage':5});
    assert.equal(aggregate.stageOutcomes['empty-output'],1);
    assert.equal(aggregate.stageOutcomes['unobserved-output'],1);
    assert.equal(aggregate.stageOutcomes['valid-multiple'],1);
    assert.equal(aggregate.findings['wrong-value-kind'],1);
    assert.equal(aggregate.stagesWithUnread,1);
    assert.equal(turns.at(-1).readings[0].status,'valid-single');
    assert.equal(turns.at(-1).attempts[0].status,'unsupported-goal');
});
test('legacy stage report does not recast downstream proof or summary fields as malformed semantic goals',()=>{
    const trace=auditTrace({rows:[{stages:[
        null,{stage:2,summary:'query, task',detail:good+'\n\n@g semantic-goal.task concept="list"'},
        {stage:2,summary:'Formalized propositions and proof board',detail:'@p proof.goal premise="x"'}
    ]}]});
    assert.deepEqual(trace.aggregate.stageOutcomes,{'valid-multiple':1,'unobserved-output':1});
});
test('broken dependency and missing metadata have separate evidence',()=>{
    const tool=defaultTools.find(def=>def.kind==='pure'&&!def.dependencies?.length);
    const invalid={...tool,limits:undefined,run:undefined,dependencies:[{tool:'unregistered',as:'item'}]};
    const {aggregate,reports,edges}=auditToolDefinitions([invalid]);
    assert.equal(aggregate.registration.status,'invalid');
    assert.equal(aggregate.toolsWithContractContradiction,1);
    assert.equal(reports[0].probe.status,'untested');
    assert.deepEqual(reports[0].issues,[{severity:'coverage',code:'missing-limits'},{severity:'contradiction',code:'missing-handler'}]);
    assert.equal(edges[0].issues[0].code,'missing-dependency-provider');
});
test('same native source fixture isolates schema, projection, source and tool absence',async()=>{
    const report=await replaySelectedSource();
    const outcomes=Object.fromEntries(report.cases.map(row=>[row.id,row.blocked??row.numericWitness]));
    assert.deepEqual(outcomes,{
        'typed-source-control':'verified','malformed-circuit':'semantic-schema',
        'documented-unread':'partial-reading','valid-goal-no-matching-role':'no-admissible-projection',
        'valid-goal-missing-record':'registered-tool-returned-not-found','source-not-selected':'source-prerequisite'});
    assert.ok(report.toolChecks.every(row=>row.status==='passed'));
    assert.equal(report.cases[0].evidence[0].value,3);
    assert.match(report.cases[0].evidence[0].version,/^[a-f0-9]{64}$/u);
});
