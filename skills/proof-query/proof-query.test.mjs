import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {zipSync} from 'fflate';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {loadModel} from '../../lib/intuition/model.mjs';
import {cognitiveRequest, cognitiveResult, defaultTools} from '../../tools/default/index.mjs';
import {loadGraphZip, rankGraphCandidates} from '../intuition-graph/model.mjs';
import {groundProofQuery, loadProofExampleZip, loadProofWorkspace, proofQueryTool,
  proofQueryTools, proofRankingTool, proofWorkspaceSchema} from './index.mjs';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const example = read('./example.sop');
const schema = read('./schema.sop');
const ranker = defaultTools.find(tool=>tool.name===proofRankingTool);
const definitions = [ranker,...proofQueryTools];
const intuitionModel = loadModel(read('../../models/intuition-relevance/v3/intuition-relevance-v3.sop'));
const session = proofWorkspace => createThinkingSession({definitions,intuitionModel,context:{proofWorkspace}});
const sample = {
  text:'Can you prove launch readiness?',
  sop:'@g1 semantic-goal.task concept="prove" agent=assistant theme=$q1\n@q1 semantic-goal.query concept="readiness" property="launch"',
  syntax:['@x0 syntax.clause form=interrogative auxiliary="Can" verb="prove" subject=$x1 complement=$x2\n@x1 syntax.nominal head="you"\n@x2 syntax.nominal dependent="launch" head="readiness"'],
};
const fragment = {
  text:'Prove launch readiness.',
  sop:'@g1 semantic-goal.query concept="readiness" property="prove" property="launch"',
  syntax:['@x0 syntax.nominal dependent="Prove" dependent="launch" head="readiness"\n@x1 syntax.clause form=fragment complement=$x0'],
};
const fullCalls = [proofRankingTool,proofQueryTool];
const custom = `
@board proof-board.workspace name="Observing rota"
@open proof-board.proposition label="observatory access"
@permit proof-board.proposition label="access permit"
@weather proof-board.proposition label="weather clearance"
@record proof-board.assertion name="Permit register" proposition=$permit
@forecast proof-board.assertion name="Forecast confirmation" proposition=$weather
@admit proof-board.rule name="Open observing session" premise=$permit premise=$weather conclusion=$open
`;
const customPrompt = {
  text:'Can you prove observatory access?',
  sop:'@p semantic-goal.task concept="prove" agent=assistant theme=$t\n@t semantic-goal.query concept="access" property="observatory"',
  syntax:['@c syntax.clause form=interrogative auxiliary="Can" verb="prove" subject=$y complement=$n\n@y syntax.nominal head="you"\n@n syntax.nominal dependent="observatory" head="access"'],
};
const ground = (reading, workspace, limit) => groundProofQuery(reading.sop,{...reading,workspace,limit});

test('both actual brainVSS sample readings produce the declared ReAct rank and verification calls',async()=>{
  const workspace = await loadProofWorkspace(example);
  for (const reading of [sample,fragment]) {
    const plan = ground(reading,workspace);
    assert.equal(plan.tool,proofQueryTool);
    const response = await session(workspace).submitText(plan.requestText);
    assert.equal(response.status,'solved',response.cnlText);
    assert.deepEqual(response.result.calls.map(call=>call.handler),fullCalls);
    const ranking = cognitiveResult(response.result,proofRankingTool);
    assert.equal(ranking.epistemic,'candidate');
    const proof = response.observation.value;
    assert.equal(proof.sourceId,workspace.id);
    assert.equal(proof.proofStatus,'proved');
    assert.equal(proof.established,true);
    assert.deepEqual(new Set(proof.proof.map(step=>step.id)),
      new Set(['display_service','mount_check','front_review','host_record','prepare_gallery','launch_check']));
    assert.deepEqual(proof.candidateIds,ranking.value.ranked.map(row=>row.candidate.id));
    assert.equal(proof.proof.at(-1).conclusion.label,'launch readiness');
    assert.equal(proof.proof.at(-1).relation,'rule');
  }
});

test('the shipped graph artifact can rank the actual English sample before verification',async()=>{
  const workspace = await loadProofWorkspace(example);
  const model = await loadGraphZip(readFileSync(new URL('../intuition-graph/intuition-graph.zip',import.meta.url)));
  const plan = ground(sample,workspace);
  const chat = createThinkingSession({definitions,context:{proofWorkspace:workspace},
    intuitionRanker: request=>rankGraphCandidates({...request,model})});
  const response = await chat.submitText(plan.requestText);
  assert.equal(response.status,'solved',response.cnlText);
  assert.deepEqual(response.result.calls.map(call=>call.handler),fullCalls);
  assert.equal(response.observation.value.modelId,model.id);
  assert.equal(response.observation.value.proofStatus,'proved');
});

test('a user board uses its own proposition IDs, named rules and bounded candidate selection',async()=>{
  const workspace = await loadProofWorkspace(custom);
  const plan = ground(customPrompt,workspace);
  assert.equal(plan.status,'grounded');
  const complete = await session(workspace).submitText(plan.requestText);
  assert.equal(complete.observation.value.established,true);
  assert.equal(complete.observation.value.proof.at(-1).name,'Open observing session');
  assert.deepEqual(complete.observation.value.proof.at(-1).premises.map(term=>term.atom),['permit','weather']);

  const narrow = ground(customPrompt,workspace,1);
  const checked = await session(workspace).submitText(narrow.requestText);
  assert.deepEqual(checked.result.calls.map(call=>call.handler),fullCalls);
  assert.equal(checked.observation.epistemic,'summary');
  assert.equal(checked.observation.value.proofStatus,'unknown');
  assert.equal(checked.observation.value.established,false);
  assert.equal(checked.observation.value.verificationComplete,true);
  assert.deepEqual(checked.observation.value.proof,[]);
});

test('no selected source, stale source, and fabricated premises cannot produce a proof',async()=>{
  const workspace = await loadProofWorkspace(custom);
  const different = await loadProofWorkspace(custom.replace('Observing rota','Another rota'));
  assert.equal(ground(customPrompt,undefined).reason,'missing-proof-workspace');
  assert.equal(ground(sample,workspace).reason,'unknown-proof-target');
  const plan = ground(customPrompt,workspace);
  const original = await session(workspace).submitText(plan.requestText);
  const input = structuredClone(original.observation.input);
  const stale = await session(()=>different).submitText(plan.requestText);
  assert.equal(stale.status,'tool_stopped');
  assert.equal(cognitiveResult(stale.result,proofQueryTool).status,'not-found');
  input.candidates[0] = {id:'record',concept:'assertion',roles:{atom:'open'}};
  const forged = await session(workspace).submitText(cognitiveRequest(proofQueryTool,input));
  assert.equal(forged.status,'tool_stopped');
  assert.equal(cognitiveResult(forged.result,proofQueryTool).status,'invalid');
});

test('invalid syntax, mismatched goals and outside action stay ungrounded',async()=>{
  const workspace=await loadProofWorkspace(example);
  for (const reading of [
    {...sample,text:'Can you prove launch readiness? Now mark it approved.'},
    {...sample,sop:sample.sop.replace('concept="prove"','concept="approve"')},
    {...sample,sop:sample.sop.replace('property="launch"','property="arrival"')},
    {...sample,syntax:[]},
    {...sample,syntax:[sample.syntax[0],sample.syntax[0]]},
    {...sample,unread:['Change the board.']},
    {...fragment,syntax:[fragment.syntax[0].replace('form=fragment','form=imperative')]},
  ]) assert.equal(ground(reading,workspace).status,'unmatched');
});

test('core module schema bytes and ZIP are portable, board references are checked',async()=>{
  const encoder = new TextEncoder();
  const archive = (schemaText,source)=>zipSync({'schema.sop':encoder.encode(schemaText),'example.sop':encoder.encode(source)});
  assert.equal(schema,proofWorkspaceSchema);
  assert.equal(await loadProofExampleZip(new Blob([archive(schema,example)])),example);
  await assert.rejects(loadProofExampleZip(archive(schema+'\n',example)),/canonical/u);
  await assert.rejects(loadProofWorkspace(custom.replace('premise=$weather','premise=$foreign')),/declared proposition/u);
  await assert.rejects(loadProofWorkspace(custom.replace('premise=$weather','premise=$permit')),/distinct premises/u);
  const workspace = await loadProofWorkspace(custom);
  assert.throws(()=>{workspace.propositions[0].label='overridden';},TypeError);
});
