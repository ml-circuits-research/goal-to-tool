import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {openWorldCatalog,worldCatalogTools} from '../world-catalog/index.mjs';
import {createRelationalCursor,groundRelationalProof} from './index.mjs';

const plan=groundRelationalProof(
    '@g semantic-goal.query concept="population" possessor=$h\n@h semantic-goal.query concept="capital" possessor="Chile"',
    {text:'What is the population of the capital of Chile?'});
const catalog=await openWorldCatalog({loadShard:file=>
    readFile(new URL('../world-catalog/assets/'+file,import.meta.url))});

async function fixture(options={},modify=(_,result)=>result){
    let count=0;
    const session=createThinkingSession({definitions:worldCatalogTools,context:{worldCatalog:{
        async lookup(input,limits){
            const result=await catalog.lookup(input,limits);
            return modify(++count,result,input);
        }
    }}});
    const cursor=createRelationalCursor(plan,options);
    const run=async()=>{
        let request;
        while((request=cursor.next())){
            const response=await session.submit({requestText:request.requestText,signal:cursor.signal});
            await cursor.observe(response);
        }
        return cursor.outcome();
    };
    return {cursor,run,count:()=>count};
}

const binding=(paused,label='country Chile')=>paused.choices.choices.find(row=>row.label===label).plan.evidence;

test('after a choice, replays the cited prefix and complete ambiguity before the record-bound tool call',async()=>{
    const {cursor,run}=await fixture();
    const paused=await run();
    assert.equal(paused.status,'paused');
    assert.equal(paused.steps.length,2);
    assert.ok(paused.citations.some(row=>row.value==='Santiago'));
    assert.equal(cursor.resume(binding(paused)),true);
    const done=await run();
    assert.equal(done.status,'proved');
    assert.deepEqual(done.values,[5720000]);
    assert.deepEqual(done.steps.map(row=>row.phase),[undefined,undefined,'revalidate','revalidate','selected']);
    assert.equal(new Set(done.steps.flatMap(step=>step.calls.map(call=>call.operation))).size,5);
    assert.ok(done.steps.at(-1).input.record.includes('Chile'));
    assert.ok(done.citations.every(citation=>citation.sourceRevision===done.citations[0].sourceRevision));
    assert.equal(done.citations.length,2);
    assert.equal(cursor.resume(binding(paused)),false);
});

test('stops after a changed citation, candidate set, scope, conflicting data, or revision',async()=>{
    for(const [label,modify,reason,calls] of [
        ['country Chile',(n,r)=>n===3?{...r,values:r.values.map(row=>({...row,url:row.url+'-changed'}))}:r,
            'changed-intermediate-evidence',3],
        ['country Chile',(n,r)=>n===4?{...r,candidates:r.candidates.slice(1),found:r.found-1}:r,
            'changed-ambiguity',4],
        ['country Panama',(_,r)=>r,'incompatible-record-scope',4],
        ['country Chile',(n,r)=>n===5?{...r,status:'conflict'}:r,'conflicting-record-data',5],
        ['country Chile',(n,r)=>n===5?{...r,values:r.values.map(row=>({...row,sourceRevision:'changed'}))}:r,
            'changed-catalog-revision',5],
    ]){
        const {cursor,run,count}=await fixture({},modify);
        assert.equal(cursor.resume(binding(await run(),label)),true);
        const final=await run();
        assert.equal(final.reason,reason);
        assert.equal(final.values,undefined);
        assert.equal(count(),calls);
    }
});

test('pause waiting is separate from charged active time, expiry, reads and bytes',async()=>{
    let now=0;
    const {cursor,run}=await fixture({clock:()=>now,maxMs:150,maxPauseMs:5000},(_,result)=>{
        now+=25;
        return result;
    });
    const paused=await run();
    assert.equal(paused.budget.activeMs,50);
    now+=2000;
    assert.equal(cursor.resume(binding(paused)),true);
    const proved=await run();
    assert.equal(proved.status,'proved');
    assert.equal(proved.budget.activeMs,125);
    assert.equal(proved.budget.reads,5);
    assert.ok(proved.budget.bytes>paused.budget.bytes);

    const stale=await fixture({clock:()=>now,maxPauseMs:50});
    const old=await stale.run();
    now+=51;
    assert.equal(stale.cursor.resume(binding(old)),false);
    assert.equal(stale.cursor.outcome().reason,'expired-record-selection');
    assert.equal(stale.count(),2);

    const dataLimited=await fixture({maxBytes:22000});
    assert.equal(dataLimited.cursor.resume(binding(await dataLimited.run())),true);
    assert.equal((await dataLimited.run()).reason,'budget');
    assert.equal(dataLimited.count(),3);

    const timeLimited=await fixture({clock:()=>now,maxMs:100},(_,result)=>{
        now+=25;
        return result;
    });
    assert.equal(timeLimited.cursor.resume(binding(await timeLimited.run())),true);
    assert.equal((await timeLimited.run()).reason,'budget');
    assert.equal(timeLimited.count(),4);

    const limited=await fixture({maxReads:4});
    assert.equal((await limited.run()).reason,'budget');
    assert.equal(limited.count(),2);
});

test('cancel and rejected receipts cannot lead to a terminal fact',async()=>{
    const {cursor,run}=await fixture();
    const paused=await run();
    assert.equal(cursor.resume({selectedRecord:'unknown',attribute:'population'}),false);
    cursor.cancel();
    assert.equal(cursor.resume(binding(paused)),false);
    assert.equal(cursor.outcome().status,'cancelled');
    assert.equal(cursor.next(),undefined);
});
