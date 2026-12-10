import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createLocalTransitionRunner} from './index.mjs';
import {createConversationWorkspace} from '../../tools/default/conversation-workspace.mjs';

const load=file=>readFile(new URL(file,import.meta.url),'utf8');
const catalogText=await load('contract.sop'),directionsText=await load('directions.sop');
const policyText='@p semantic-goal.preference concept="execution" property="allow-write" theme="false"';
const circuit='@t semantic-goal.task concept="inspect" agent=assistant';
const fixture=(status='active')=>createConversationWorkspace({tasks:[
    {id:'garnet',status,circuit},{id:'opal',status:'active',circuit},
]});
const engine=(workspace,options={})=>createLocalTransitionRunner({catalogText,directionsText,workspace,...options});
const utterance=(action,id='garnet')=>({
    phase:'original', text:action+' task '+id+' in this workspace.',
    reading:{goals:[{sop:'@g semantic-goal.task concept="'+action+'" agent=assistant theme=$item location=$scope\n'+
        '@item semantic-goal.query concept="'+id+'" property="task"\n@scope semantic-goal.query concept="workspace"'}],
    syntax:['@c syntax.clause form=imperative verb="'+action+'" complement=$item\n'+
        '@item syntax.nominal dependent="task" head="'+id+'"\n'+
        '@r syntax.relation marker="in" from=$c to=$s\n@s syntax.nominal dependent="this" head="workspace"'],
    unread:[]},
});

test('suspend, repeat and resume preserve the local state ledger and opposite direction',async()=>{
    const workspace=fixture();
    const run=engine(workspace);
    const initial=workspace.view();
    const first=await run(utterance('suspend'));
    assert.equal(first.status,'changed');
    assert.equal(first.resource.status,'suspended');
    assert.equal(first.resource.version,2);
    assert.deepEqual(first.result.calls.map(call=>call.tool),
        ['resource.inspect','resource.compare-and-transition','resource.verify-transition']);
    const repeated=await run(utterance('suspend'));
    assert.equal(repeated.status,'unchanged');
    assert.equal(repeated.applied,false);
    assert.equal(repeated.resource.revision,1);
    assert.ok(repeated.result.calls.every(call=>call.handler!=='local.transition'));
    const comeBack=await run(utterance('resume'));
    assert.equal(comeBack.status,'changed');
    assert.equal(comeBack.resource.status,'active');
    assert.equal(comeBack.resource.version,3);
    assert.equal(workspace.view().revision,2);
    assert.deepEqual(workspace.view().tasks[1],initial.tasks[1]);
    assert.deepEqual(workspace.view().events.map(event=>event.action),['task.suspend','task.resume']);
    assert.equal(new Set(workspace.view().events.map(event=>event.operationId)).size,2);
});

test('grounded negative and policy controls never mutate',async()=>{
    const completed=fixture('completed');
    const completedBefore=completed.view();
    assert.equal((await engine(completed)(utterance('suspend'))).status,'ineligible');
    assert.equal((await engine(completed)(utterance('resume','absent'))).status,'missing');
    assert.deepEqual(completed.view(),completedBefore);
    const workspace=fixture();
    const before=workspace.view();
    const result=await engine(workspace,{policyText})(utterance('suspend'));
    assert.equal(result.applied,false);
    assert.equal(result.result.status,'blocked');
    assert.ok(result.result.calls.every(call=>call.handler!=='local.transition'));
    assert.deepEqual(workspace.view(),before);
});

test('actual competing local effect produces revision conflict and no automatic retry',async()=>{
    const workspace=fixture();
    const run=engine({view:workspace.view,mutate(action,input,meta){
        workspace.mutate('task.suspend',{taskId:'opal',reason:'Concurrent local change.',expectedRevision:0},{operationId:'other'});
        return workspace.mutate(action,input,meta);
    }});
    const result=await run(utterance('suspend'));
    assert.equal(result.status,'conflict');
    assert.equal(result.applied,false);
    assert.equal(workspace.view().tasks[0].status,'active');
    assert.equal(workspace.view().tasks[1].status,'suspended');
    assert.equal(workspace.view().events.length,1);
    assert.equal(result.result.calls.filter(call=>call.handler==='local.transition').length,1);
});

test('a committed effect followed by a stale verification is surfaced and never replayed',async()=>{
    const workspace=fixture();
    const run=engine({view:workspace.view,mutate(action,input,meta){
        const receipt=workspace.mutate(action,input,meta);
        workspace.mutate('task.suspend',{taskId:'opal',reason:'Concurrent local change.',expectedRevision:receipt.revision},{operationId:'other'});
        return receipt;
    }});
    const result=await run(utterance('suspend'));
    assert.equal(result.status,'unverified');
    assert.equal(result.applied,true);
    assert.equal(workspace.view().tasks[0].status,'suspended');
    assert.equal(workspace.view().events.length,2);
    assert.equal(result.result.calls.filter(call=>call.handler==='local.transition').length,1);
});

test('the same positive circuit cannot authorize corrected, negated, mismatched, quoted or incomplete text',async()=>{
    const workspace=fixture(), run=engine(workspace);
    const positive=utterance('suspend');
    for(const request of [
        {...positive,phase:'spelling'},
        {...positive,phase:'suggestion'},
        {...positive,text:positive.text.replace('garnet','opal')},
        {...positive,text:'"'+positive.text+'"'},
        {...positive,text:'Do not '+positive.text},
        {...positive,text:positive.text.replace('this','other')},
        {...positive,text:'workspace task this in suspend garnet.'},
        {...positive,reading:{...positive.reading,unread:['if approved']}},
        {...positive,reading:{...positive.reading,goals:[...positive.reading.goals,...positive.reading.goals]}},
    ]){
        const match=await run(request);
        assert.deepEqual(match,{status:'unauthorized',applied:false});
    }
    assert.equal(workspace.view().revision,0);
});

test('an independently registered index-backed read provider preserves the native state intent',async()=>{
    const alternative=catalogText.replace('name="resource.inspect" handler="local.inspect"',
        'name="replica.read-local-state" handler="local.indexed-inspect"');
    const workspace=fixture('suspended');
    let reads=0;
    const result=await engine(workspace,{catalogText:alternative,snapshotProviders:{
        'local.indexed-inspect'(storage,id){
            reads++;
            const snapshot=storage.view();
            const task=new Map(snapshot.tasks.map(record=>[record.id,record])).get(id);
            return task?{resourceId:id,status:task.status,version:task.version,revision:snapshot.revision}:null;
        }
    }})(utterance('resume'));
    assert.equal(reads,1);
    assert.equal(result.status,'changed');
    assert.deepEqual(result.result.calls.map(call=>call.tool),
        ['replica.read-local-state','resource.compare-and-transition','resource.verify-transition']);
    assert.equal(workspace.view().tasks[0].status,'active');
});
