import {writeFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {rankCandidates, scoreCandidate, suggestCandidate} from './index.mjs';
import {makeGroups, random, verifySynthetic} from './synthetic.mjs';

const featureCount = 9;
const width = 12;
const epochs = 12;
const learningRate = 0.035;
const controlLimit = 0.02;

function fit(groups, useRecency) {
  const draw = random(4187);
  const start = () => (draw() - 0.5) * 0.36;
  const model = {
    input: Array.from({length: width}, () => Array.from({length: featureCount}, start)),
    bias: Array(width).fill(0),
    output: Array.from({length: width}, start),
    outputBias: 0
  };
  const shape = (input) => useRecency ? input : [...input.slice(0, -1), 0];
  const training = groups.flatMap((group) =>
    rankCandidates({query: group.query, candidates: group.candidates, score: () => 0})
      .map((row) => ({
        input: shape(row.input),
        target: Number(row.entityId === group.intendedEntity)
      }))
  );
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let i = training.length - 1; i > 0; i--) {
      const j = Math.floor(draw() * (i + 1));
      [training[i], training[j]] = [training[j], training[i]];
    }
    for (const {input, target} of training) {
      const hidden = model.input.map((weights, neuron) =>
        Math.tanh(weights.reduce((sum, weight, j) => sum + weight * input[j], model.bias[neuron]))
      );
      const logit = hidden.reduce((sum, value, j) => sum + value * model.output[j], model.outputBias);
      const error = learningRate * (target - 1 / (1 + Math.exp(-logit)));
      model.outputBias += error;
      for (let neuron = 0; neuron < width; neuron++) {
        const delta = error * model.output[neuron] * (1 - hidden[neuron] ** 2);
        model.output[neuron] += error * hidden[neuron];
        model.bias[neuron] += delta;
        for (const [i, value] of input.entries()) model.input[neuron][i] += delta * value;
      }
    }
  }
  return model;
}

function evaluate(rankedGroups, thresholds) {
  const stats = {
    groups: rankedGroups.length, positives: 0, controls: 0, eligible: 0,
    eligiblePositive: 0, topRankCorrect: 0, correct: 0, wrong: 0,
    controlFalseAccept: 0, abstained: 0, verifierRejected: 0, verified: 0,
    byControl: {}
  };
  for (const {group, ranked} of rankedGroups) {
    const positive = group.intendedEntity !== null;
    stats.positives += Number(positive);
    stats.controls += Number(!positive);
    stats.eligible += Number(ranked.length > 0);
    stats.eligiblePositive += Number(ranked.some(({entityId}) => entityId === group.intendedEntity));
    stats.topRankCorrect += Number(ranked[0]?.entityId === group.intendedEntity);
    const suggestion = suggestCandidate(ranked, thresholds);
    if (!positive) {
      const row = stats.byControl[group.control] ??= {total: 0, suggestions: 0};
      row.total++;
      row.suggestions += Number(Boolean(suggestion));
    }
    if (!suggestion) {
      stats.abstained++;
      continue;
    }
    const verified = verifySynthetic(group, suggestion.candidateId);
    if (verified) stats.verified++;
    else stats.verifierRejected++;
    if (positive) stats[verified ? 'correct' : 'wrong']++;
    else stats.controlFalseAccept++;
  }
  return stats;
}

function calibrate(ranked) {
  let best;
  for (const score of [...Array.from({length: 41}, (_, i) => i / 40), 2]) {
    for (const gap of Array.from({length: 21}, (_, i) => i / 40)) {
      const thresholds = {score, gap};
      const stats = evaluate(ranked, thresholds);
      if (stats.controlFalseAccept / stats.controls > controlLimit) continue;
      if (!best || stats.correct > best.stats.correct ||
          (stats.correct === best.stats.correct && stats.wrong < best.stats.wrong))
        best = {thresholds, stats};
    }
  }
  return best;
}

const models = {};
for (const [name, withDistance] of [['learned', true], ['learnedNoRecency', false]]) {
  models[name] = fit(makeGroups('train'), withDistance);
}
const equalWeight = (input) => input.slice(0, -1).reduce((sum, value) => sum + value, 0) / (input.length - 1);
const combinedWeight = (input) => (equalWeight(input) * 8 + input.at(-1)) / 9;
const methods = {
  distance: (input) => input.at(-1),
  compatibility: equalWeight,
  compatibilityWithDistance: combinedWeight,
  learned: (input) => scoreCandidate(models.learned, input),
  learnedNoRecency: (input) => scoreCandidate(models.learnedNoRecency, [...input.slice(0, -1), 0])
};
const result = {};
for (const [name, score] of Object.entries(methods)) {
  const getRanked = (split) => makeGroups(split).map((group) => ({
    group, ranked: rankCandidates({query: group.query, candidates: group.candidates, score})
  }));
  const {thresholds, stats} = calibrate(getRanked('calibration'));
  const heldout = getRanked('heldout');
  // Warm above. Time scoring and ranking the identical bounded groups in JS.
  const start = performance.now();
  for (let pass = 0; pass < 10; pass++) for (const {group} of heldout)
    rankCandidates({query: group.query, candidates: group.candidates, score});
  result[name] = {
    thresholds, calibration: stats, heldout: evaluate(heldout, thresholds),
    meanMicroseconds: Number(((performance.now() - start) * 1000 / (heldout.length * 10)).toFixed(3))
  };
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(models));
console.log(JSON.stringify(result, null, 2));
