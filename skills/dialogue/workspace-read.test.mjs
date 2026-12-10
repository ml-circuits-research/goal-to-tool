import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {conversationToolDefinitions as definitions} from '../../tools/conversation-tools.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {createWorkspaceReadProjector} from './workspace-read.mjs';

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
