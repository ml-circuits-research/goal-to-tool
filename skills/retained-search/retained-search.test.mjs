import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {createSkillGrounder} from '../../tools/skill-grounder.mjs';
import {defaultTools} from '../../tools/default/index.mjs';

const skill=await readFile(new URL('catalog.sop',import.meta.url),'utf8');
const existing=await readFile(new URL('../../catalog/default/skills.sop',import.meta.url),'utf8');
const ground=createSkillGrounder({catalogText:existing+'\n'+skill});
const query='@g1 semantic-goal.query concept="find" agent=assistant theme=$q1 destination="Delta"';
const path='@q1 semantic-goal.query concept="path" source="Alpha"';
const goal=(nodes,edges,extra='',nested=false)=>{
    const values=createValueWriter('graph');
    const nodeList=values.lower('theme',nodes),edgeList=values.lower('topic',edges);
    const root=nested ? query.replace(' destination="Delta"','') : query;
    const pathRoles=path.replace(' source=',extra+' source=')+(nested?' destination="Delta"':'');
    return root+' instrument=$board\n'+pathRoles+'\n'+emitSemantic([{
        id:{$ref:'board'},type:'semantic-goal.info',concept:'graph',theme:nodeList,topic:edgeList,
    },...values.wires]);
};

test('typed graph enrichment can start and continue the original retained search unchanged',async()=>{
    const nodes=['Alpha','Beta','Gamma','Delta'];
    const edges=[
        {from:'Alpha',to:'Beta',cost:1},
        {from:'Beta',to:'Gamma',cost:1},
        {from:'Gamma',to:'Delta',cost:1},
    ];
    const plan=ground(goal(nodes,edges));
    assert.equal(plan.status,'grounded');
    assert.equal(plan.tool,'answer.progress-cnl');
    assert.equal(ground(goal(nodes,edges,'',true)).requestText,plan.requestText);
    const session=createThinkingSession({definitions:defaultTools});
    const first=await session.submitText(plan.requestText);
    assert.equal(first.status,'progress');
    assert.equal(first.work.expanded,1);
    assert.equal(first.work.solved,false);
    assert.equal(first.continuationAvailable,true);
    assert.deepEqual(session.activeJob.input,{start:'Alpha',goal:'Delta',nodes,edges,expansions:1});
    const operations=new Set(first.newCalls.map(call=>call.operation));
    let final=first;
    for(let i=0;i<4&&final.continuationAvailable;i++){
        final=await session.submitText('Continue.');
        assert.equal(final.taskId,first.taskId);
        assert.equal(final.work.expanded,final.status==='solved'?0:1);
        for(const call of final.newCalls){
            assert.equal(operations.has(call.operation),false);
            operations.add(call.operation);
        }
    }
    assert.equal(final.status,'solved');
    assert.equal(final.work.optimal,false);
    assert.deepEqual(final.work.path,nodes);
    assert.equal(final.work.cost,3);
});

test('declines missing or named-only boards, and never substitutes for shortest-path requests',()=>{
    assert.equal(ground(query+'\n'+path).status,'unmatched');
    assert.equal(ground(query.replace(' destination=', ' location=$board destination=')+'\n'+path+
        '\n@board semantic-goal.query concept="map" property="city"').status,'unmatched');
    assert.equal(ground(goal(['Alpha','Delta'],[{from:'Alpha',to:'Delta',cost:1}],' most="short"')).status,'unmatched');
    assert.notEqual(ground(goal(['Alpha','Delta'],[{from:'Alpha',to:'Delta',cost:1}],' condition="closed"')).status,'grounded');
});

test('the original exact shortest-path route is unchanged with the opt-in pack present',()=>{
    const values=createValueWriter('shortest');
    const graph=values.lower('instrument',{
        nodes:['Alpha','Beta','Delta'],
        edges:[
            {from:'Alpha',to:'Delta',weight:13},
            {from:'Alpha',to:'Beta',weight:2},
            {from:'Beta',to:'Delta',weight:3},
        ],
    });
    const request=emitSemantic([{
        id:{$ref:'g'},type:'semantic-goal.task',concept:'find',agent:'assistant',
        theme:{$ref:'path'},source:'Alpha',destination:'Delta',instrument:graph,
    },...values.wires,{id:{$ref:'path'},type:'semantic-goal.info',concept:'path',property:'shortest'}]);
    const incumbent=createSkillGrounder({catalogText:existing})(request);
    assert.equal(incumbent.status,'grounded');
    assert.equal(incumbent.tool,'graph.shortest-path');
    assert.deepEqual(ground(request),incumbent);
});
