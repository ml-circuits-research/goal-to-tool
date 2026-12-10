import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createThinkingSession} from '../../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../../tools/default/catalog.mjs';
import {installIntentRoles} from '../../agenda-routing/catalog.mjs';
import {createTableSource,groundTableQuery,structuredTableTools,tableIntentRouting,
    tableClarifyIntent,tableClarifyTool} from '../index.mjs';

const data={id:'wood',title:'Mill records',record:'plank',identity:'name',
    columns:[
        {id:'name',label:'Stamp',type:'text',bind:true},
        {id:'fiber',label:'Fiber',type:'text',bind:true,clarify:true},
        {id:'finish',label:'Finish',type:'text',bind:true,clarify:true},
        {id:'height',label:'Depth',type:'integer',terms:['deep']},
        {id:'bay',label:'Bay',type:'text',clarify:true},
        {id:'private',label:'Owner',type:'text',access:'private'}
    ],rows:[
        {id:'a',cells:{name:'Alder',fiber:'maple',finish:'oiled',height:12,bay:'north',private:'a secret'}},
        {id:'b',cells:{name:'Birch',fiber:'maple',finish:'washed',height:10,bay:'south',private:'b secret'}},
        {id:'c',cells:{name:'Cedar',fiber:'spruce',finish:'maple',height:26,bay:'west',private:'c secret'}}
    ]};
const table=await createTableSource(data);
const compiled=installIntentRoles(buildToolCatalog(structuredTableTools),tableIntentRouting());
const opts={table,allowTableBinding:true};
const known='@g semantic-goal.query concept="deep" tense=present theme="Alder" manner=asked';
const query=(concept,filter)=>'@g semantic-goal.query concept="'+concept+'" possessor=$r\n'+
    '@r semantic-goal.query concept="plank" property="'+filter+'"';
const response=(plan,environment=opts)=>createThinkingSession({
    definitions:structuredTableTools,compiled,context:environment
}).submitText(plan.requestText);

test('requires enabled selection and exact typed complete circuits with no external source',async()=>{
    assert.equal(groundTableQuery(known,{table}),null);
    const plan=groundTableQuery(known,opts);
    assert.equal(plan.evidence.originalSemanticGoal,known);
    assert.equal((await response(plan)).observation.evidence[0].value,12);
    assert.equal((await response(plan,{table})).status,'tool_stopped');
    const switched=await createTableSource({...data,id:'unselected'});
    assert.equal((await response(plan,{...opts,table:switched})).status,'tool_stopped');
    const altered=structuredClone(data);
    altered.rows[0].cells.height=400;
    const refreshed=await createTableSource(altered);
    assert.equal((await response(plan,{...opts,table:refreshed})).status,'tool_stopped');
    for(const sop of [
        query('depth','map'),query('depth','a secret'),query('owner','spruce'),
        known+' time="yesterday"',known+' source="foreign"','@g semantic-goal.task concept="delete" theme="Alder"'
    ]) assert.equal(groundTableQuery(sop,opts),null,sop);
});

test('eligible ambiguity asks a native intent for only public non-answer distinctions',async()=>{
    const role=query('depth','maple');
    const rolePlan=groundTableQuery(role,opts);
    assert.equal(rolePlan.intent,tableClarifyIntent);
    const ambiguity=await response(rolePlan);
    assert.equal(ambiguity.result.calls.at(-1).handler,tableClarifyTool);
    assert.equal(ambiguity.observation.value.reason,'ambiguous-filter-role');
    assert.deepEqual(ambiguity.observation.evidence.map(hit=>hit.columnId),['fiber','finish']);
    const lookalikes=structuredClone(data);
    lookalikes.rows[2].cells.finish='natural';
    const selected=await createTableSource(lookalikes);
    const scoped={...opts,table:selected};
    const rowPlan=groundTableQuery(role,scoped);
    assert.equal(rowPlan.intent,tableClarifyIntent);
    const clarified=await response(rowPlan,scoped);
    assert.equal(clarified.observation.value.reason,'ambiguous-identity');
    assert.deepEqual(clarified.observation.evidence.map(hit=>[hit.rowId,hit.columnId,hit.value]),
        [['a','finish','oiled'],['b','finish','washed']]);
    assert.doesNotMatch(clarified.cnlText,/12|10|secret/u);
    const followup='@g semantic-goal.query concept="depth" possessor=$r\n'+
        '@r semantic-goal.query concept="plank" property="maple" property="washed"';
    const corrected=await response(groundTableQuery(followup,scoped),scoped);
    assert.equal(corrected.observation.evidence[0].value,10);
});
