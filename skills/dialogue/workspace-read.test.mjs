import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {conversationToolDefinitions as definitions} from '../../tools/conversation-tools.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {createWorkspaceReadProjector,describeWorkspaceView} from './workspace-read.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const source=read('./workspace-read.sop'), routingText=read('../../catalog/default/intent-providers.sop');
const project=createWorkspaceReadProjector({source,routingText,definitions});
const semantic='@q semantic-goal.query concept="question" property="open" quantity=asked location=$w\n@w semantic-goal.query concept="workspace"';
const recorded={goals:[{sop:semantic}],unread:[],syntax:[]};
const beSyntax='@sub syntax.nominal dependent="Which" dependent="workspace" head="questions"\n@c syntax.clause form=interrogative auxiliary="are" verb="resolved" subject=$sub';
const weakSemantic='@q semantic-goal.query concept="question" property="workspace" property=$r quantity=several\n@r semantic-goal.query concept="resolve" tense=present';
const weak={goals:[{sop:weakSemantic}],unread:[],syntax:[beSyntax]};
const text='Which workspace questions are resolved?';

test('primary projection executes an abstract scoped read with no syntax consultation', async()=>{
    const plan=project(recorded,{text:'How many open questions are in this workspace?',mode:'strict'});
    assert.equal(plan.intent,'answer.workspace-questions');
    assert.equal(plan.evidence.projection,'semantic');
    assert.equal(plan.evidence.requestedView,'count');
    const compiled=installIntentRoles(buildToolCatalog(definitions),routingText);
    const session=createThinkingSession({definitions,compiled,questions:[
        {id:'right',text:'Which route?',status:'open'},
        {id:'other',text:'Which gate?',status:'resolved',answer:'north'},
    ]});
    const before=session.workspace.view();
    const response=await session.submitText(plan.requestText);
    assert.equal(response.status,'solved',response.result?.detail);
    assert.equal(response.observation.value.total,1);
    assert.equal(response.observation.value.rows[0].id,'right');
    assert.deepEqual(session.workspace.view(),before);
});

test('semantic state predicates preserve the original reading without syntax assistance',()=>{
    const plan=project(weak,{text});
    assert.equal(plan.intent,'answer.workspace-questions');
    assert.equal(plan.evidence.originalSemanticGoal,weakSemantic);
    assert.equal(plan.evidence.syntax,undefined);
    assert.equal(plan.evidence.projection,'semantic');
    assert.equal(project(weak,{text,mode:'strict'}).evidence.view.status,'resolved');
});

test('fail closed on writes, unread suffix, foreign source, mismatched scope and unvalidated semantic goals',()=>{
    assert.equal(project({...weak,unread:['in my inbox']},{text:text+' in my inbox'}),null);
    assert.equal(project(weak,{text:text+' in my inbox'}),null);
    assert.equal(project(weak,{text:text+' and unsolved'}),null);
    assert.equal(project({...weak,goals:[{sop:'invalid'}]},{text}),null);
    const action='@g semantic-goal.task concept="suspend" agent=assistant theme=$t\n@t semantic-goal.query concept="question" quantity=several';
    assert.equal(project({...weak,goals:[{sop:action}]},{text}),null);
    const foreign=semantic.replace('"workspace"','"email"');
    assert.equal(project({...recorded,goals:[{sop:foreign}]},{text:'How many open questions are in email?'}),null);
});

test('expressed foreign qualifiers veto a local semantic plan in tolerant mode',()=>{
    const foreignSyntax='@n syntax.nominal dependent="Which" head="questions"\n'+
        '@c syntax.clause form=interrogative verb="are" subject=$n\n'+
        '@r syntax.relation marker="in" from=$c to=$f\n'+
        '@f syntax.nominal dependent="my" head="email"';
    assert.equal(project({...recorded,syntax:[foreignSyntax]},
        {text:'Which questions are in my email?'}),null);
});

test('requires an original whole scope token and retains a corroborated omitted count',()=>{
    assert.equal(project(recorded,{text:'How many open questions are there?',mode:'strict'}),null);
    const input={goals:[{sop:semantic.replace('quantity=asked','quantity=several')}],unread:[],syntax:[
        '@n syntax.nominal dependent="How" dependent="many" dependent="open" head="questions"\n'+
        '@c syntax.clause form=interrogative verb="are" subject=$n\n'+
        '@r syntax.relation marker="in" from=$c to=$s\n'+
        '@s syntax.nominal dependent="this" head="workspace"',
    ]};
    const text='How many open questions are in this workspace?';
    assert.equal(project(input,{text,mode:'strict'}),null);
    assert.equal(project(input,{text}).evidence.requestedView,'count');
});

test('a copular status predicate stays bound to the workspace query', async()=>{
    const reading={
        unread:[],
        goals:[{sop:'@q semantic-goal.query concept="question" property="workspace" quantity=several'}],
        syntax:['@subject syntax.nominal dependent="Which" dependent="workspace" head="questions"\n' +
            '@c syntax.clause form=interrogative verb="are" modifier="open" subject=$subject']
    };
    const text='Which workspace questions are open?';
    const plan=project(reading,{text});
    assert.equal(plan.evidence.projection,'syntax-corroborated');
    assert.equal(project(reading,{text,mode:'strict'}),null);
    assert.equal(project({...reading,syntax:[]},{text}),null);
    assert.equal(project(reading,{text:'Which workspace questions are open and resolved?'}),null);
    assert.equal(project(reading,{text:'Which workspace questions are open from my inbox?'}),null);
    const compiled=installIntentRoles(buildToolCatalog(definitions),routingText);
    const session=createThinkingSession({definitions,compiled,questions:[
        {id:'kept',text:'Which route?',status:'open'},
        {id:'excluded',text:'Which gate?',status:'resolved',answer:'north'},
    ]});
    const before=session.workspace.view();
    const response=await session.submitText(plan.requestText);
    assert.equal(response.status,'solved');
    assert.deepEqual(response.observation.value.rows.map(row=>row.id),['kept']);
    assert.deepEqual(session.workspace.view(),before);
});

test('a verified view only uses eligible provider receipts and preserves scoped filters',()=>{
    const sop='@q semantic-goal.query concept="task" property="suspended" quantity=asked location=$w\n'+
        '@w semantic-goal.query concept="workspace" relation=across possessor=user';
    const input={goals:[{sop}],unread:[],get syntax(){throw Error('Strict mode must not read syntax');}};
    const plan=project(input,{text:'How many suspended tasks are there across our workspace?',mode:'strict'});
    assert.deepEqual(plan.evidence.scope,{noun:'workspace',owner:'user'});
    assert.equal(plan.evidence.view.status,'suspended');
    const observation={tool:'task.list',status:'ok',complete:true,usable:true,epistemic:'observed',input:{status:'suspended',limit:1000},
        value:{rows:[{id:'hidden-count-identity',status:'suspended'}],total:1,offset:0,nextOffset:-1}};
    const render=receipt=>describeWorkspaceView(plan,{status:'solved',observation:receipt});
    assert.equal(render(observation),'1 matching record.');
    assert.match(render({...observation,input:{status:'active'}}),/could not verify/u);
    assert.match(render({...observation,tool:'memory.list-facts'}),/could not verify/u);
    assert.match(render({...observation,value:{...observation.value,total:2}}),/could not verify/u);
    assert.match(render({...observation,epistemic:'candidate'}),/could not verify/u);
    assert.equal(render({...observation,value:null}),undefined);
    const overflow={...observation,status:'partial',complete:false,
        value:{rows:observation.value.rows,total:1001,offset:0,nextOffset:1000}};
    assert.equal(describeWorkspaceView(plan,{status:'tool_stopped',observation:overflow}),undefined);
    assert.equal(render(overflow),undefined);
    const listing={...plan,evidence:{...plan.evidence,view:{...plan.evidence.view,kind:'rows',fields:['id']}}};
    assert.equal(describeWorkspaceView(listing,{status:'tool_stopped',observation:{...overflow,
        value:{...overflow.value,total:51,nextOffset:50}}}),undefined);
});

test('fact list shows the declared stored values and no provenance or inactive payload columns',()=>{
    const sop='@g semantic-goal.query concept="fact" property=$d quantity=several\n'+
        '@d semantic-goal.query concept="store" tense=present location=$w\n'+
        '@w semantic-goal.query concept="workspace" possessor=user';
    const plan=project({goals:[{sop}],unread:[]},{text:'Which facts are stored in our workspace?',mode:'strict'});
    const result=describeWorkspaceView(plan,{status:'solved',observation:{tool:'memory.list-facts',
        status:'ok',complete:true,usable:true,epistemic:'observed',input:{},value:{
            rows:[{identity:'parcel',value:{label:'blue'},status:'accepted',source:'private_source_text'}],
            total:1,offset:0,nextOffset:-1
        }}});
    assert.match(result,/parcel · .*blue/u);
    assert.doesNotMatch(result,/private_source_text/u);
});

test('explicit summary preserves the local recipient and reports an execution distribution',()=>{
    const sop='@g semantic-goal.task concept="give" agent=assistant theme=$s recipient=user\n'+
        '@s semantic-goal.task concept="summary" property="status" possessor=$w\n'+
        '@w semantic-goal.query concept="session" possessor=user';
    const text='Give me a status summary of our session.';
    const plan=project({goals:[{sop}],unread:[]},{text,mode:'strict'});
    assert.equal(plan.evidence.recipient,'user');
    const observation={tool:'history.summarize',status:'ok',complete:true,usable:true,epistemic:'summary',
        value:{turns:3,statusCounts:{solved:2,needs_input:1}}};
    assert.equal(describeWorkspaceView(plan,{status:'solved',observation}),
        'Execution status summary: 3 turns · 2 solved · 1 needs input.');
    assert.equal(project({goals:[{sop:sop.replace('recipient=user','recipient="neighbour"')}],unread:[]},{text,mode:'strict'}),null);
});

test('a retained predicate participant must bind the scoped workspace record',()=>{
    const text='Which workspace tasks are suspended?';
    const reader=sop=>({goals:[{sop}],unread:[]});
    const scoped='@root semantic-goal.query concept="task" property="workspace" property=$state quantity=several\n'+
        '@state semantic-goal.query concept="suspend" tense=present theme=$root';
    const plan=project(reader(scoped),{text,mode:'strict'});
    assert.equal(plan.evidence.view.status,'suspended');
    assert.equal(plan.evidence.originalSemanticGoal,scoped);
    assert.equal(project(reader(scoped.replace('theme=$root','theme=$other')+
        '\n@other semantic-goal.query concept="task"'),{text,mode:'strict'}),null);
});
