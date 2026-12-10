import assert from 'node:assert/strict';
import {test} from 'node:test';
import {zipSync} from 'fflate';
import {solveCandidates} from '../../lib/intuition/dataset.mjs';
import {counterfactual, generateCorpus} from './corpus.mjs';
import {encodeGraph} from './features.mjs';
import {graphScores,layerShapes,loadGraphModel,loadGraphZip,rankGraphCandidates} from './model.mjs';

const count = layerShapes().reduce((sum,[,input,output])=>sum+(input+1)*output,0);
const metadata = {format:1,id:'intuition-graph-graph-0',mode:'graph',width:48,rounds:4,epoch:0,trainingDigest:'a'.repeat(64)};
const goal = {concept:'prove',target:'z',known:['a','b']};
const candidates = [
  {id:'random_5',concept:'assertion',roles:{atom:'a'}},
  {id:'random_9',concept:'assertion',roles:{atom:'b'}},
  {id:'random_4',concept:'rule',roles:{head:'x',body:['a','b']}},
  {id:'random_1',concept:'rule',roles:{head:'z',body:['x']}},
  {id:'random_7',concept:'rule',roles:{head:'z',body:['a','y']}},
];
const bytes = values => {
  const raw = new Uint8Array(count * 4);
  const view = new DataView(raw.buffer);
  for (let i=0;i<count;i++) view.setFloat32(i*4,values(i),true);
  return raw;
};
const load = (weights, mode='graph') => loadGraphModel(JSON.stringify({...metadata,mode,id:'intuition-graph-'+mode+'-0'}),weights);
const archive = weights => zipSync({
  'model.json':new TextEncoder().encode(JSON.stringify(metadata)),
  'weights.b64':new TextEncoder().encode(Buffer.from(weights).toString('base64')),
});

test('portable ZIP loads as bytes or Blob without mutable caller-side weights',async () => {
  const weights = bytes(()=>0);
  const zipped = archive(weights);
  const model = await loadGraphZip(new Blob([zipped]));
  assert.equal(model.parameterCount,57841);
  const result = rankGraphCandidates({goal,candidates,model,limit:4});
  assert.equal(result.complete,false);
  assert.equal(result.examined,5);
  assert.deepEqual(result.candidates.map(row=>row.candidate.id),candidates.slice(0,4).map(row=>row.id));
  assert.equal(solveCandidates(goal,result.candidates.map(row=>row.candidate)).solved,true);
  weights.fill(255);
  assert.deepEqual(graphScores({goal,candidates,model}),[0,0,0,0,0]);
  await assert.rejects(loadGraphZip(archive(bytes(i=>i===0 ? NaN : 0))),/Nonfinite/u);
  assert.throws(()=>loadGraphModel(JSON.stringify(metadata),new Uint8Array(4)),/architecture/u);
  assert.throws(()=>rankGraphCandidates({goal,candidates,model,limit:513}),/rank limit/u);
});

test('graph edges use shared symbols and scores respect consistent renaming and reordering',() => {
  const model = load(bytes(i=>Math.sin(i+1)*.06));
  const baseline = graphScores({goal,candidates,model});
  assert.ok(baseline.some(value=>value!==baseline[0]));
  const rename = name=>'symbol_' + name;
  const revised = candidates.map(({id,concept,roles})=>({
    id:'different_' + id,concept,
    roles:Object.fromEntries(Object.entries(roles).map(([key,value])=>[key,
      Array.isArray(value)?value.map(rename):rename(value)])),
  })).reverse();
  const next = graphScores({
    goal:{...goal,target:rename(goal.target),known:goal.known.map(rename)}, candidates:revised,model,
  });
  assert.ok(next.every((score,i)=>Math.abs(score-baseline.at(-1-i)) < 0.000001));
  const graph = encodeGraph(goal,candidates,'graph');
  const local = encodeGraph(goal,candidates,'local');
  assert.deepEqual(graph.candidates,local.candidates);
  assert.ok(graph.entities.length < local.entities.length);
});

test('disjoint motifs and independently revalidated compact proofs',() => {
  const families = new Set();
  for (const split of ['train','validation','test']) {
    const groups = generateCorpus(split);
    for (const family of new Set(groups.map(group=>group.family))) {
      assert.ok(!families.has(family));
      families.add(family);
    }
    for (const group of groups.slice(0,5)) {
      const witness = new Set(group.oracle.support);
      assert.equal(solveCandidates(group.goal,group.candidates.filter(c=>witness.has(c.id))).solved,true);
      assert.equal(solveCandidates(group.goal,counterfactual(group).candidates).solved,false);
    }
  }
});
