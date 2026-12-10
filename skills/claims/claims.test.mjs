import test from 'node:test';
import assert from 'node:assert/strict';
import {createClaimGrounder,createClaimMemory} from './index.mjs';
test('keeps the source of conflicting observations and supports later role queries',()=>{
  const memory=createClaimMemory(),ground=createClaimGrounder({memory});
  const fact='@g semantic-goal.profile concept="live" tense=present agent=user location="Paris"';
  const query='@q semantic-goal.query concept="live" tense=present agent=user location=asked';
  assert.equal(ground(query).status,'unmatched');
  assert.equal(ground(fact,{text:'I live in Paris.'}).tool,'claims.record');
  assert.equal(memory.record(fact,'I live in Paris.','op1'),memory.record(fact,'I live in Paris.','op1'));
  memory.record(fact.replace('Paris','Rome'),'I live in Rome.','op2');
  assert.equal(ground(query).tool,'claims.lookup');
  assert.deepEqual(memory.lookup('{"agent":"user","concept":"live","location":"asked","tense":"present"}').map(x=>x.value),['Paris','Rome']);
  assert.equal(ground(query.replace('user','assistant')).status,'unmatched');
});
test('discharges exactly observed givens across local wire renaming',()=>{
  const memory=createClaimMemory();
  const profile='@g semantic-goal.profile concept="be" tense=present theme="Ada" theme=$q\n@q semantic-goal.query concept="name" possessor=user';
  memory.record(profile,'My name is Ada.','first');
  const query='@root semantic-goal.query concept="name" possessor=user';
  const joined=query+' given=$previous\n'+profile.replace('@g ','@previous ').replaceAll('$q','$desc').replace('@q ','@desc ');
  assert.equal(memory.resolveGivens(joined).request,query);
  assert.equal(memory.resolveGivens(joined.replace('Ada','Eve')),null);
});
test('an interrogative cannot become a stored assertion through a statement-shaped misreading',()=>{
  const memory=createClaimMemory(),ground=createClaimGrounder({memory});
  const reading='@g semantic-goal.info concept="be" theme="silver" theme=$t\n@t semantic-goal.info concept="medal"';
  for(const text of ['what is a silver medal', 'The medal is silver?']){
    assert.equal(ground(reading,{text}).status,'unmatched');
    assert.throws(()=>memory.record(reading,text,'op'));
  }
});
test('an embedded self-report location query reuses only the matching user-attributed predicate',()=>{
  const memory=createClaimMemory(),ground=createClaimGrounder({memory});
  const statement='@g semantic-goal.profile concept="work" tense=present agent=user location="Turin"';
  const query='@g semantic-goal.query concept="mention" tense=past agent=user theme=$content location=asked\n@content semantic-goal.info concept="work" tense=present agent=user';
  assert.equal(ground(query).status,'unmatched');
  memory.record(statement,'I work in Turin.','one');
  assert.equal(ground(query).tool,'claims.lookup');
  assert.equal(ground(query.replace('location=asked','time=asked')).status,'unmatched');
  assert.equal(ground(query.replace('concept="work"','concept="study"')).status,'unmatched');
  assert.equal(ground(query.replace('agent=user','agent=assistant')).status,'unmatched');
});
