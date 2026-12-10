import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {zipSync} from 'fflate';
import {solveCandidates} from '../../lib/intuition/dataset.mjs';
import {rankBaseline} from '../../lib/intuition/evaluation.mjs';
import {loadModel} from '../../lib/intuition/model.mjs';
import {generateIntuitionCorpusV3} from '../../scripts/intuition-corpus-v2.mjs';
import {counterfactual, generateCorpus} from './corpus.mjs';
import {graphScores, loadGraphModel, loadGraphZip, rankGraphCandidates} from './model.mjs';

const folder = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Expected the training checkpoint directory');
const budgets = [6, 8, 12, 18];
const checkpoints = [4, 8, 12, 18];
const sha = content => createHash('sha256').update(content).digest('hex');
const dataset = Object.fromEntries(['train', 'validation', 'test'].map(split => [split, generateCorpus(split)]));

function auditSplits(splits) {
  const groups = new Set(), labels = new Set(), symbols = new Set(), owners = new Map();
  const summary = {};
  for (const [split, episodes] of Object.entries(splits)) {
    const families = new Set(episodes.map(episode => episode.family));
    for (const family of families) {
      if (owners.has(family)) throw Error('Topology crosses the frozen partition boundary');
      owners.set(family, split);
    }
    for (const episode of episodes) {
      if (groups.has(episode.group)) throw Error('Duplicate problem group');
      groups.add(episode.group);
      const identifiers = new Set();
      for (const candidate of episode.candidates) {
        if (labels.has(candidate.id)) throw Error('Repeated candidate ID across groups');
        labels.add(candidate.id);
        for (const key of ['atom','head','from','to']) if (candidate.roles[key]) identifiers.add(candidate.roles[key]);
        for (const name of candidate.roles.body ?? []) identifiers.add(name);
      }
      for (const name of identifiers) {
        if (symbols.has(name)) throw Error('Repeated entity ID across groups');
        symbols.add(name);
      }
    }
    summary[split] = {
      groups: episodes.length, families: [...families], sha256: sha(JSON.stringify(episodes)),
      proofSizes: Object.fromEntries(budgets.map(k =>
        [k,episodes.filter(episode => episode.oracle.support.length <= k).length])),
    };
  }
  return summary;
}

async function checkpoint(mode, epoch) {
  const root = resolve(folder,mode + '-' + epoch);
  const [metadata, weights] = await Promise.all([
    readFile(resolve(root,'model.json'),'utf8'), readFile(resolve(root,'weights.f32')),
  ]);
  return {root, metadata, weights, model:loadGraphModel(metadata,weights)};
}

function summarize(rows, budgetIndex) {
  const denominator = rows.length;
  return {
    groups: denominator,
    solved: rows.reduce((sum,row) => sum + Number(row.checks[budgetIndex].solved),0),
    incomplete: rows.reduce((sum,row) => sum + Number(!row.checks[budgetIndex].complete),0),
    verifierOperations: rows.reduce((sum,row) => sum + row.checks[budgetIndex].operations,0),
    meanSupportRecall: rows.reduce((sum,row) => sum + row.recall[budgetIndex],0) / denominator,
  };
}

function evaluate(episodes, method, model) {
  const isGraph = method === 'graph' || method === 'local' || method === 'untrained';
  const rank = episode => isGraph
    ? rankGraphCandidates({goal:episode.goal,candidates:episode.candidates,model,limit:budgets.at(-1)}).candidates
    : rankBaseline({method,episode,model});
  const rows = [];
  let rankMs = 0;
  for (const episode of episodes) {
    const begin = performance.now();
    const chosen = rank(episode).map(record => record.candidate);
    rankMs += performance.now() - begin;
    const support = new Set(episode.labels.filter(label => label.relevance === 1).map(label => label.candidate));
    rows.push({
      group:episode.group,kind:episode.goal.concept,
      checks:budgets.map(k => solveCandidates(episode.goal,chosen.slice(0,k))),
      recall:budgets.map(k => chosen.slice(0,k).filter(candidate => support.has(candidate.id)).length / Math.max(1,support.size)),
    });
  }
  function compute(set) {
    return Object.fromEntries(budgets.map((budget,i) => [budget,summarize(set,i)]));
  }
  return {
    rows, all:compute(rows), rankMeanMs:rankMs / rows.length,
    byKind:Object.fromEntries([...new Set(rows.map(row => row.kind))].map(kind =>
      [kind,compute(rows.filter(row => row.kind === kind))])),
  };
}

async function pick(mode, episodes) {
  const scores = [];
  for (const epoch of checkpoints) {
    const candidate = await checkpoint(mode,epoch);
    const result = evaluate(episodes,mode,candidate.model);
    scores.push({epoch,solve12:result.all[12].solved,solve8:result.all[8].solved,operations12:result.all[12].verifierOperations});
  }
  const selected = [...scores].sort((a,b) =>
    b.solve12 - a.solve12 || b.solve8 - a.solve8 || a.operations12 - b.operations12 || a.epoch - b.epoch)[0];
  return {scores,...await checkpoint(mode,selected.epoch)};
}

function paired(result, baseline, budget) {
  const index = budgets.indexOf(budget);
  let wins = 0, losses = 0;
  for (let i = 0; i < result.rows.length; i++) {
    const row = result.rows[i], incumbent = baseline.rows[i];
    if (row.group !== incumbent.group) throw Error('Mismatched paired ordering');
    const difference = Number(row.checks[index].solved) - Number(incumbent.checks[index].solved);
    wins += Number(difference > 0);
    losses += Number(difference < 0);
  }
  const discordant = wins + losses;
  let p = 0;
  let term = (0.5) ** discordant;
  for (let i = 0; i <= Math.min(wins,losses); i++) {
    p += term;
    term *= (discordant - i) / (i + 1);
  }
  return {wins,losses,exactTwoSidedP:Math.min(1,2*p)};
}

const splitAudit = auditSplits(dataset);
const graph = await pick('graph',dataset.validation);
const local = await pick('local',dataset.validation);
const [untrained, v2, v3] = await Promise.all([
  checkpoint('graph',0).then(value => value.model),
  readFile(new URL('../../models/intuition-relevance/v2/intuition-relevance-v2.sop',import.meta.url),'utf8').then(loadModel),
  readFile(new URL('../../models/intuition-relevance/v3/intuition-relevance-v3.sop',import.meta.url),'utf8').then(loadModel),
]);
const methods = [
  ['v2','neural',v2], ['v3','neural',v3], ['symbolic','symbolic-weighted',v3],
  ['random','random',v3], ['untrained','untrained',untrained],
  ['local','local',local.model], ['graph','graph',graph.model],
];
const oldTest = generateIntuitionCorpusV3().filter(episode => episode.split === 'test');
const negatives = dataset.test.map(counterfactual).filter(Boolean).map(episode => ({...episode,labels:[]}));
const results = {};
for (const [name,method,model] of methods) {
  const fresh = evaluate(dataset.test,method,model);
  const prior = evaluate(oldTest,method,model);
  const negative = evaluate(negatives,method,model);
  if (budgets.some(k => negative.all[k].solved !== 0)) throw Error('Unexpected verifier acceptance of an unsolved counterfactual');
  results[name] = {fresh,prior,negative};
  process.stderr.write(name + ': fresh @12=' + fresh.all[12].solved + ', v3 @12=' + prior.all[12].solved + '\n');
}

const stronger = results.v3.fresh.all[12].solved >= results.symbolic.fresh.all[12].solved ? 'v3' : 'symbolic';
const pairedPrimary = paired(results.graph.fresh,results[stronger].fresh,12);
const score12 = results.graph.fresh.all[12].solved;
const archived12 = results.graph.prior.all[12].solved;
const preserve = archived12 >= Math.max(results.v3.prior.all[12].solved,results.symbolic.prior.all[12].solved) - 5;
const recommend = score12 > results[stronger].fresh.all[12].solved && preserve;

const parity = JSON.parse(await readFile(resolve(graph.root,'parity.json'),'utf8'));
const example = dataset.train[0];
const logits = graphScores({goal:example.goal,candidates:example.candidates,model:graph.model});
const parityError = Math.max(...logits.map((logit,i) => Math.abs(logit-parity[i])));
if (logits.length !== parity.length || !Number.isFinite(parityError) || parityError > 0.00005)
  throw Error('The JS implementation disagrees with torch inference');

const encoder = new TextEncoder();
const entries = {
  'model.json':encoder.encode(graph.metadata),
  'weights.b64':encoder.encode(graph.weights.toString('base64')),
};
const zip = zipSync(entries,{mtime:new Date(2000,0,1)});
await writeFile(resolve(folder,'intuition-graph.zip'),zip);
const loaded = await loadGraphZip(zip);
const zipLogits = graphScores({goal:example.goal,candidates:example.candidates,model:loaded});
if (zipLogits.some((value,i)=>value !== logits[i])) throw Error('ZIP roundtrip changed model scores');

function aggregates(evaluation) {
  const {rows,...result} = evaluation;
  return result;
}
const report = {
  splitAudit, budgets, validation:{graph:graph.scores,local:local.scores},
  chosen:{graph:graph.model,local:local.model}, stronger,pairedPrimary,preserve,recommend,
  artifact:{sha256:sha(zip),bytes:zip.length,parityError,node:process.version},
  metrics:Object.fromEntries(Object.entries(results).map(([name,reports]) =>
    [name,Object.fromEntries(Object.entries(reports).map(([split,evaluation])=>[split,aggregates(evaluation)]))])),
};
await writeFile(resolve(folder,'results.json'),JSON.stringify(report,null,2) + '\n');
