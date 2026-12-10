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

test('complete statements and first-person reports admit a readback with syntax', async () => {
  const {createThinkingSession} = await import('../../lib/thinking-session.mjs');
  const {claimTools} = await import('./index.mjs');
  const memory=createClaimMemory(),ground=createClaimGrounder({memory});
  const location='@g semantic-goal.info concept="live" tense=present agent=$q location="Bern"\n' +
    '@q semantic-goal.query concept="technician" property=$i\n' +
    '@i semantic-goal.info concept="fix" tense=past theme=$v\n@v semantic-goal.query concept="valve"';
  const relativeSyntax=[
    '@n syntax.nominal dependent="The" head="technician"\n' +
    '@w syntax.nominal head="who"\n' +
    '@r syntax.clause form=declarative verb="fixed" subject=$w complement=$v\n' +
    '@v syntax.nominal dependent="the" head="valve"\n' +
    '@d syntax.clause form=declarative verb="lives" subject=$n\n' +
    '@rel syntax.relation marker="in" from=$d to=$p\n' +
    '@p syntax.nominal head="Bern"\n' +
    '@adj syntax.relation from=$n to=$r'
  ];
  const text='The technician who fixed the valve lives in Bern.';
  const plan=ground(location,{text,syntax:relativeSyntax});
  assert.equal(plan.tool,'claims.record');
  assert.equal(ground(location,{text:text.slice(0,-1),syntax:relativeSyntax}).tool,'claims.record');
  const runtime=createThinkingSession({definitions:claimTools,context:{claimMemory:memory}});
  const response=await runtime.submitText(plan.requestText);
  assert.equal(response.status,'solved',response.cnlText);
  assert.equal(response.result.calls.at(-1).handler,'claims.record');
  assert.ok(response.observation.value.id);
  const self='@g semantic-goal.profile concept="live" tense=present agent=user location="Turin"';
  assert.equal(ground(self,{text:'I live in Turin'}).tool,'claims.record');
  const simple='@g semantic-goal.info concept="arrive" tense=past agent=$s time="noon"\n@s semantic-goal.query concept="ferry"';
  const simpleSyntax=[
    '@n syntax.nominal dependent="The" head="ferry"\n' +
    '@m syntax.clause form=declarative verb="arrived" subject=$n\n' +
    '@r syntax.relation marker="at" from=$m to=$t\n@t syntax.nominal head="noon"'
  ];
  assert.equal(ground(simple,{text:'The ferry arrived at noon.',syntax:simpleSyntax}).tool,'claims.record');
  assert.equal(ground(simple,{text:'the ferry arrived at noon',syntax:simpleSyntax}).tool,'claims.record');
  assert.equal(ground(simple,{text:'The ferry arrived at noon'}).reason,'claim-confirmation-required');
});

test('an embedded interrogative or incomplete predicate cannot write, including a direct tool request', async () => {
  const {claimTools}=await import('./index.mjs');
  const {cognitiveRequest}=await import('../../tools/default/catalog.mjs');
  const {createThinkingSession}=await import('../../lib/thinking-session.mjs');
  const memory=createClaimMemory(),ground=createClaimGrounder({memory});
  const subject='@g semantic-goal.info concept="be" tense=present agent=$s location="metro"\n@s semantic-goal.query concept="stadium"';
  const questionSyntax='@n syntax.nominal dependent="The" head="stadium"\n' +
    '@m syntax.clause form=declarative verb="is" subject=$n\n' +
    '@r syntax.relation marker="in" from=$m to=$p\n@p syntax.nominal dependent="which" head="metro"';
  const question='The stadium is in which metro area';
  const call='@g semantic-goal.info concept="call" tense=present theme=$s\n@s semantic-goal.query concept="material"';
  const clozeSyntax='@n syntax.nominal dependent="The" head="material"\n' +
    '@m syntax.clause form=declarative verb="called" auxiliary="is" subject=$n';
  const notAdmitted=[
    [subject,question,questionSyntax,'interrogative-assertion'],
    [subject,'Is the stadium in the metro area.',questionSyntax,'interrogative-assertion'],
    [subject,'I wonder which metro area it is in.',questionSyntax,'interrogative-assertion'],
    [subject,'The stadium is in the',questionSyntax,'incomplete-assertion'],
    [call,'The material is called.',clozeSyntax,'incomplete-assertion'],
    [subject,'The stadium is in ___',questionSyntax,'incomplete-assertion'],
  ];
  for(const [sop,text,syntax,reason] of notAdmitted){
    const declined=ground(sop,{text,syntax:[syntax]});
    assert.equal(declined.status,'unmatched');
    assert.equal(declined.reason,reason,text);
    assert.throws(()=>memory.record(sop,text,'test',[syntax]));
  }
  const runtime=createThinkingSession({definitions:claimTools,context:{claimMemory:memory}});
  const response=await runtime.submitText(cognitiveRequest('claims.record',{circuit:subject,text:question,syntax:questionSyntax}));
  assert.equal(response.status,'tool_stopped',response.cnlText);
  assert.equal(memory.has('{"agent":{"concept":"stadium"},"concept":"be","location":"asked","tense":"present"}'),false);
});

test('explicit retention and reported quoted text preserve their source', () => {
  const memory=createClaimMemory(),ground=createClaimGrounder({memory});
  const instruction='@g semantic-goal.task concept="remember" agent=assistant theme=$t\n' +
    '@t semantic-goal.info concept="live" tense=present agent="Sam" location="Turin"';
  const syntax=['@d syntax.clause form=imperative verb="Remember"\n' +
    '@x syntax.relation marker="that" from=$d to=$m\n@p syntax.nominal head="Sam"\n' +
    '@m syntax.clause form=declarative verb="lives" subject=$p\n' +
    '@loc syntax.relation marker="in" from=$m to=$n\n@n syntax.nominal head="Turin"'];
  assert.equal(ground(instruction,{text:'Remember that Sam lives in Turin.',syntax}).tool,'claims.record');
  assert.equal(ground(instruction,{text:'Remember to visit Turin.'}).reason,'claim-confirmation-required');

  const quoted='@g semantic-goal.info concept="display" tense=present agent="Sam" theme="poster"';
  assert.equal(ground(quoted,{text:'Sam displays a poster reading “Where is the exit?”.'}).tool,'claims.record');
  assert.equal(ground(quoted,{text:'Sam displays a poster reading “Where is the exit?”?'}).reason,'interrogative-assertion');
});

test('bare fragments needing attribution remain distinct from definite questions', () => {
  const ground=createClaimGrounder({memory:createClaimMemory()});
  const content='@g semantic-goal.info concept="arrive" tense=past agent="Leila" time="noon"';
  const syntax=['@a syntax.nominal head="leila"\n@d syntax.clause form=declarative verb="arrived" subject=$a\n' +
    '@r syntax.relation marker="at" from=$d to=$b\n@b syntax.nominal head="noon"'];
  assert.equal(ground(content,{text:'leila arrived at noon',syntax}).reason,'claim-confirmation-required');
  assert.equal(ground(content,{text:'Leila arrived at noon',syntax}).tool,'claims.record');
  assert.equal(ground(content,{text:'leila arrived at noon.',syntax}).tool,'claims.record');
});
