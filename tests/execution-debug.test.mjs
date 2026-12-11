import assert from 'node:assert/strict';
import test from 'node:test';
import {runAgent} from '../lib/engine.mjs';
import {parseSop} from '../lib/sop.mjs';
import {compileFixtureTools,makeTools,worldFor} from '../skills/learned-obligations/world.mjs';
import {registerToolDefinitions} from '../tools/default/catalog.mjs';
import {fixtureSession} from '../skills/learned-obligations/session-projection/fixtures.mjs';

test('optional execution debug preserves real scoped traces and isolates observer mutations',async()=>{
    const ordinaryEvents=[],events=[],debug=[];
    const ordinary=fixtureSession(6371,{runOptions:{onEvent:(...params)=>ordinaryEvents.push(params)}});
    const watched=fixtureSession(6371,{runOptions:{
        onEvent:(...params)=>events.push(params),
        onDebug(row,detailed){
            debug.push(structuredClone({row,detailed}));
            row.kind='altered';
            if(detailed?.objective)detailed.objective.trace.length=0;
            if(detailed?.planSop)throw Error('A trace viewer failed');
        }
    }});
    const a=await ordinary.session.submit({requestText:ordinary.original});
    const b=await watched.session.submit({requestText:watched.original});
    assert.equal(b.status,'solved');
    assert.equal(a.cnlText,b.cnlText);
    assert.equal(a.result.traceText,b.result.traceText);
    assert.deepEqual(events,ordinaryEvents);
    assert.ok(events.every(args=>args.length===1&&args[0].type==='agent.event'));
    assert.equal(debug.filter(entry=>entry.row.kind==='planned').length,13);
    const observed=debug.filter(entry=>entry.row.kind==='observed');
    assert.deepEqual(observed.map(entry=>entry.detailed.observationSop),b.result.observations.map(row=>row.text));
    assert.ok(debug.filter(entry=>['assessed','planned'].includes(entry.row.kind)).every(entry=>
        Number.isFinite(entry.detailed.elapsedMs)&&entry.detailed.elapsedMs>=0));
    assert.ok(debug.some(entry=>entry.row.type==='agent.debug'&&entry.row.kind==='assessed'&&
        entry.detailed.objective.goal?.concept==='lf-count'));
    assert.equal(debug.at(-1).row.outcome,'solved');
});

test('debug does not expose a rejected observation as checked source evidence',async()=>{
    const world=worldFor(6371,0),definitions=makeTools(world),compiled=compileFixtureTools(definitions);
    const {invoke}=registerToolDefinitions(definitions,{compiled});
    const catalogText=compiled.catalogText+`
@g goal.intent concept="debug-relation"
@p kb.pattern concept="lf-relation" source=?source revision=?property job=?theme agent=?topic topic=?location
@w goal.want intent=$g pattern=$p order=1
`;
    const requestText=`@r semantic-goal.task concept="debug-relation" property="${world.revision}" agent=assistant theme="debug-job" location="${world.relations[0]}" source="${world.source}" topic="${world.anchors[0]}"`;
    const debug=[];
    const result=await runAgent({catalogText,requestText,invoke:async call=>{
        const actual=await invoke(call);
        const [header,...rows]=actual.trimEnd().split('\n');
        return [header.replace(call.operation,'wrong_operation'),...rows].join('\n');
    },onDebug:(row,detailed)=>debug.push({row,detailed})});
    assert.equal(result.status,'invalid_observation');
    assert.ok(parseSop(result.traceText).wires.some(row=>row.kind==='rejected'));
    assert.ok(debug.some(entry=>entry.row.kind==='rejected'));
    assert.ok(debug.every(entry=>!entry.detailed?.observationSop));
});
