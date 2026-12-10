import {createHash} from 'node:crypto';
import {random, solveCandidates} from '../../lib/intuition/dataset.mjs';

const partitions = {
  train: {
    seed: 85100001, groups: 144,
    prove: ['ladder', 'branch', 'redundant'],
    route: ['parallel', 'diamond', 'loops'],
    bound: ['parallel', 'diamond', 'loops'],
  },
  validation: {
    seed: 90100001, groups: 24,
    prove: ['braid', 'fan'],
    route: ['cross', 'hub'],
    bound: ['cross', 'hub'],
  },
  test: {
    seed: 95700001, groups: 48,
    prove: ['tree', 'shared-join'],
    route: ['switchback', 'windows'],
    bound: ['switchback', 'windows'],
  },
};
const kinds = ['prove', 'route', 'bound'];

function shuffled(values, rng) {
  for (let i = values.length - 1; i > 0; i--) {
    const other = Math.floor(rng() * (i + 1));
    [values[i], values[other]] = [values[other], values[i]];
  }
  return values;
}

function shortestObserved(goal, pool) {
  const original = solveCandidates(goal, pool);
  if (!original.solved || !original.complete) throw Error('Generated pool must admit a verified witness');
  let compact = original;
  const searched = new Set();
  for (let round = 0; round < 2; round++) {
    for (const omitted of compact.support) {
      if (searched.has(omitted)) continue;
      searched.add(omitted);
      const proof = solveCandidates(goal, pool.filter(candidate => candidate.id !== omitted));
      if (proof.complete && proof.solved && proof.support.length < compact.support.length) compact = proof;
    }
  }
  const witness = new Set(compact.support);
  if (!solveCandidates(goal, pool.filter(candidate => witness.has(candidate.id))).solved)
    throw Error('Learning witness failed independent replay');
  return compact;
}

function createProblem(kind, motif, seed, split) {
  const rng = random(seed);
  const integer = limit => Math.floor(rng() * limit);
  let serial = 0;
  const token = () => createHash('sha256')
    .update(`intuition-graph/1/${seed}/${serial++}/${integer(2 ** 32)}/${integer(2 ** 32)}`)
    .digest('hex').slice(0,20);
  const atom = () => 'a' + token();
  const candidates = [];
  const add = (concept, roles) => candidates.push({id: 'p' + token(), concept, roles});
  const depth = 3 + integer(6);
  let goal;

  if (kind === 'prove') {
    const known = Array.from({length: 4 + integer(4)}, atom);
    const useful = [...known];
    for (const name of known) add('assertion', {atom: name});
    function step(body, head = atom(), polarity) {
      add('rule', {head, body: shuffled([...new Set(body)], rng), ...(polarity && {polarity})});
      if (polarity === undefined) useful.push(head);
      return head;
    }
    const leaf = () => known[integer(known.length)];
    const target = atom();
    let path = known[0];
    switch (motif) {
      case 'ladder':
      case 'branch':
      case 'redundant':
        for (let i = 0; i < depth; i++) {
          const head = i + 1 === depth ? target : atom();
          const basis = motif === 'branch' && i % 2 === 0 ? step([leaf(), leaf()]) : leaf();
          step(rng() < .25 ? [path] : [path, basis], head);
          if (motif === 'redundant' && rng() < .7) step([path, step([leaf()]), leaf()], head);
          path = head;
        }
        break;
      case 'braid': {
        let left = known[0], right = known[1];
        for (let i = 0; i < depth; i++) {
          const next = step([left, right]);
          right = step(rng() < .6 ? [left, leaf()] : [right, leaf()]);
          left = next;
        }
        step([left, right], target);
        break;
      }
      case 'fan': {
        const branch = Array.from({length: 2 + integer(3)}, () => step([leaf(), leaf()]));
        const joined = step(branch);
        step([joined, leaf()], target);
        step([joined, step([leaf()])], target);
        break;
      }
      case 'tree': {
        let level = Array.from({length: 3 + integer(5)}, () => step([leaf(), leaf()]));
        while (level.length > 1) {
          const next = [];
          for (let i = 0; i < level.length; i += 2)
            next.push(i + 1 === level.length ? level[i] : step(level.slice(i, i + 2)));
          level = next;
        }
        step([level[0], leaf()], target);
        if (rng() < .5) step([level[0], step([leaf()])], target);
        break;
      }
      case 'shared-join': {
        const spine = [leaf()];
        for (let i = 0; i < 2 + integer(3); i++) spine.push(step([spine.at(-1), leaf()]));
        const shared = spine.at(-1), gate = step([shared, leaf()]);
        const wing = step([gate, spine[integer(spine.length)], leaf()]);
        const tail = step([gate, shared, leaf()]);
        step([wing, tail], target);
        if (rng() < .5) step([gate, step([gate, leaf()])], target);
        break;
      }
      default:
        throw Error('Unknown Horn topology');
    }
    const count = 20 + integer(32);
    for (let i = 0; i < count; i++) {
      const blocker = atom(), detour = atom();
      const head = rng() < .4 ? target : useful[integer(useful.length)];
      const body = [blocker, useful[integer(useful.length)]];
      add('rule', {head, body: shuffled(body, rng), ...(rng() < .11 && {polarity: 'negative'})});
      if (rng() < .65) {
        add('rule', {head: blocker, body: [detour, leaf()]});
        if (rng() < .65) add('rule', {head: detour, body: [blocker]});
      }
      if (rng() < .15) add('assertion', {atom: blocker, polarity: 'negative'});
    }
    goal = {concept: kind, target, known};
  } else {
    const spine = Array.from({length: depth + 1}, atom);
    const cost = Array.from({length: depth}, () => 1 + integer(6));
    const budget = cost.reduce((sum, value) => sum + value, 0) + integer(6);
    const concept = kind === 'route' ? 'edge' : 'bound', field = kind === 'route' ? 'cost' : 'offset';
    const edge = (from, to, value) => add(concept, {from, to, [field]: value});
    const lane = spine.map(() => atom());
    for (let i = 0; i < depth; i++) {
      const from = spine[i], to = spine[i + 1], detour = atom();
      edge(from, to, cost[i]);
      if (motif === 'parallel' || motif === 'diamond' || motif === 'loops') {
        edge(from, detour, integer(3));
        edge(detour, to, cost[i] + integer(5));
        if (motif === 'diamond' && rng() < .65) edge(from, to, Math.max(0, cost[i] - integer(3)));
        if (motif === 'loops') {
          edge(to, from, integer(3));
          edge(detour, from, 0);
        }
      } else if (motif === 'cross' || motif === 'switchback') {
        edge(from, lane[i + 1], integer(5));
        edge(lane[i], to, 2 + integer(5));
        if (motif === 'switchback') {
          edge(lane[i + 1], lane[i], integer(3));
          if (i + 2 <= depth) edge(lane[i], spine[i + 2], 3 + integer(8));
        } else edge(lane[i], lane[i + 1], integer(5));
      } else if (motif === 'hub') {
        edge(from, lane[0], integer(6));
        edge(lane[0], to, integer(8));
      } else if (motif === 'windows') {
        edge(to, from, integer(5));
        if (i + 2 <= depth) edge(from, spine[i + 2], cost[i] + cost[i + 1] + integer(8) - 1);
        if (i + 3 <= depth) edge(from, spine[i + 3], budget + integer(8));
      } else {
        throw Error('Unknown path topology');
      }
    }
    const count = 14 + integer(15);
    for (let i = 0; i < count; i++) {
      const off = atom(), end = atom();
      edge(spine[integer(spine.length - 1)], off, integer(6));
      edge(end, spine[1 + integer(depth)], integer(6));
      if (rng() < .6) edge(off, end, budget + 1 + integer(14));
      if (rng() < .4) edge(off, spine[integer(spine.length - 1)], integer(4));
    }
    goal = {concept: kind, start: spine[0], target: spine.at(-1), maxCost: budget};
  }

  shuffled(candidates, rng);
  const oracle = shortestObserved(goal, candidates);
  const positive = new Set(oracle.support);
  const labels = candidates.map(candidate => ({candidate: candidate.id, relevance: Number(positive.has(candidate.id))}));
  return {id: 'g' + seed, group: 'g' + seed, split, family: kind + '/' + motif, seed, goal, candidates, labels, oracle};
}

export function generateCorpus(split) {
  const spec = partitions[split];
  if (!spec) throw new TypeError('Unknown corpus partition');
  return kinds.flatMap((kind, k) => spec[kind].flatMap((motif, m) =>
    Array.from({length: spec.groups}, (_, i) =>
      createProblem(kind, motif, spec.seed + k * 10000 + m * 1000 + i, split))));
}

export function counterfactual(episode) {
  let candidates = episode.candidates;
  for (let omission = 0; omission < episode.candidates.length; omission++) {
    const verification = solveCandidates(episode.goal, candidates);
    if (verification.complete && !verification.solved) return {...episode, candidates};
    if (!verification.complete || !verification.support.length) return null;
    candidates = candidates.filter(candidate => candidate.id !== verification.support[0]);
  }
  return null;
}
