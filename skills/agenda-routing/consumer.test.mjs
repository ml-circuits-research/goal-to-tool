import assert from 'node:assert/strict';
import test from 'node:test';
import { createGoalConsumer } from './consumer.mjs';

const tool=(name,kind='read',family='workspace')=>({name,kind,family});
const request=concept=>'@goal semantic-goal.task concept="'+concept+'" agent=assistant';
const plan=(tool,requestText=request(tool))=>({status:'grounded',tool,requestText});
const declaration=(name,options='')=>'@'+name+' consumer.lowerer binding="'+name+'" access="read"'+options;

test('reordering lowerers cannot pick a different effect and equivalent projections deduplicate',()=>{
    const definitions=[tool('facts.list'),tool('tasks.list')];
    const left=declaration('facts'),right=declaration('tasks');
    const lowerers={facts:()=>plan('facts.list'),tasks:()=>plan('tasks.list')};
    for(const source of [left+'\n'+right,right+'\n'+left]) {
        const consume=createGoalConsumer({source,lowerers,definitions});
        assert.equal(consume('goal',{}).reason,'conflicting-goal-projections');
    }
    const verified=lowerers.facts();
    const consume=createGoalConsumer({source:left+'\n'+right,
        lowerers:{facts:()=>verified,tasks:()=>verified},definitions});
    assert.equal(consume('goal',{}),verified);
});

test('only a declared session-claim binding can produce a registered write',()=>{
    const definitions=[tool('claim.save','write','session-claims'),tool('account.reset','write','account')];
    const source='@claim consumer.lowerer binding="claim" access="claim"\n'+declaration('other');
    const consume=createGoalConsumer({source,definitions,
        lowerers:{claim:()=>plan('claim.save'),other:()=>plan('account.reset')}});
    assert.equal(consume('goal',{}).tool,'claim.save');
    const denied=createGoalConsumer({source,definitions,lowerers:{
        claim:()=>plan('account.reset'),other:()=>plan('claim.save')
    }});
    assert.equal(denied('goal',{}).status,'unmatched');
    const mislabelled=createGoalConsumer({source:declaration('claim'),definitions:[
        ...definitions,tool('question.list')
    ],lowerers:{claim:()=>plan('question.list',request('claim.save'))}});
    assert.equal(mislabelled('goal',{}).status,'unmatched');
});

test('native mode omits the legacy fallback and soft prior-source clarification stays scoped',()=>{
    const source=declaration('legacy',' legacy-only=true')+'\n'+declaration('prior',' soft=true')+'\n'+
        declaration('definition',' intent="answer.lexical-senses" reference-on-miss=true');
    const definitions=[tool('legacy.lookup'),tool('dictionary.define')];
    const intentSource='@lexical routing.intent name="answer.lexical-senses" description="Return senses."';
    const consume=createGoalConsumer({source,definitions,nativeIntents:true,intentSource,lowerers:{
        legacy(){throw Error('Legacy lowerer should not execute');},
        prior:()=>({status:'needs_input',reason:'missing-verified-source'}),
        definition:(sop,evidence,{intent})=>sop==='supported'
            ? {...plan('dictionary.define',request(intent)),intent} : {status:'unmatched'},
    }});
    assert.equal(consume('supported').intent,'answer.lexical-senses');
    assert.equal(consume('supported').referenceOnMiss,true);
    assert.equal(consume('other').reason,'missing-verified-source');
});
