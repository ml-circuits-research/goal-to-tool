import {deepEqual, equal} from 'node:assert/strict';
import test from 'node:test';
import {rankCandidates, scoreCandidate, suggestCandidate} from './index.mjs';
import {makeGroups, verifySynthetic} from './synthetic.mjs';

const query = {sourceId: 'story', turn: 10, kind: 'entity', number: 'singular'};
const recent = {id: 'second', entityId: 'x', sourceId: 'story', turn: 9,
  kind: 'entity', number: 'singular', verified: true};
const score = (input) => input.at(-1);

test('ranker considers bounded, verified receipts in the active source', () => {
  const candidates = [
    recent, {...recent, id: 'other-source', sourceId: 'different'},
    {...recent, id: 'future', turn: 10}, {...recent, id: 'too-old', turn: 1},
    {...recent, id: 'not-verified', verified: false}, {...recent, id: 'plural', number: 'plural'}
  ];
  deepEqual(rankCandidates({query, candidates, score}).map(({id}) => id), ['second']);
  deepEqual(rankCandidates({query, candidates: [recent, recent], score}), []);
});

test('a tie between entities abstains; repeated evidence for one entity does not', () => {
  const thresholds = {score: 0.5, gap: 0};
  const distinct = {...recent, id: 'third', entityId: 'y'};
  const repeated = {...recent, id: 'third'};
  equal(suggestCandidate(rankCandidates({query, candidates: [recent, distinct], score}), thresholds), null);
  equal(suggestCandidate(rankCandidates({query, candidates: [recent, repeated], score}), thresholds).candidateId, 'second');
  equal(scoreCandidate({input: [[1]], bias: [0], output: [1], outputBias: 0}, [0]), 0.5);
});

test('absent-link examples can rank a candidate but cannot pass the independent witness check', () => {
  const group = makeGroups('heldout').find(({control}) => control === 'absent-link');
  const [first] = rankCandidates({...group, score});
  equal(verifySynthetic(group, first.id), false);
});
