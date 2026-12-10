const MaxCandidates = 12;
const MaxTurnDistance = 8;

function eligible(query, candidate) {
  return candidate.verified === true &&
    candidate.sourceId === query.sourceId &&
    Number.isSafeInteger(candidate.turn) &&
    candidate.turn >= query.turn - MaxTurnDistance && candidate.turn < query.turn &&
    typeof candidate.id === 'string' && candidate.id.length > 0 &&
    typeof candidate.entityId === 'string' && candidate.entityId.length > 0 &&
    (query.kind === undefined || candidate.kind === query.kind) &&
    (!query.number || !candidate.number || query.number === candidate.number) &&
    (!query.explicitMention || query.explicitMention === candidate.mention);
}

const match = (one, two) => Number(Boolean(one && two && one === two));

export function features(query, candidate) {
  return [
    match(query.role, candidate.role),
    match(query.frame, candidate.frame),
    match(query.topic, candidate.topic),
    match(query.number, candidate.number),
    match(query.focus, candidate.focus),
    match(query.explicitMention, candidate.mention),
    Number(candidate.directWitness === true),
    Number(candidate.activeTopic === true),
    1 / (query.turn - candidate.turn)
  ];
}

function sigmoid(value) {
  return 1 / (1 + Math.exp(-value));
}

export function scoreCandidate(model, input) {
  const hidden = model.input.map((weights, i) =>
    Math.tanh(model.bias[i] + weights.reduce((sum, weight, j) => sum + weight * input[j], 0))
  );
  return sigmoid(model.outputBias + hidden.reduce((sum, value, i) =>
    sum + value * model.output[i], 0));
}

export function rankCandidates({query, candidates, score}) {
  if (!query || !Number.isSafeInteger(query.turn) || typeof query.sourceId !== 'string' ||
      !query.sourceId || !Array.isArray(candidates) || candidates.length > MaxCandidates ||
      candidates.some((candidate) => !candidate || typeof candidate !== 'object'))
    return [];
  if (new Set(candidates.map(({id}) => id)).size !== candidates.length) return [];
  return candidates.filter((candidate) => eligible(query, candidate))
    .map((candidate) => {
      const input = features(query, candidate);
      return {id: candidate.id, entityId: candidate.entityId, score: score(input), input};
    })
    .filter(({score: value}) => Number.isFinite(value))
    .sort((a, b) => b.score - a.score);
}

export function suggestCandidate(ranked, {score, gap}) {
  const best = ranked[0];
  if (!best || best.score < score) return null;
  const next = ranked.find(({entityId}) => entityId !== best.entityId);
  // Other evidence for the same entity does not create a competing referent.
  if (next && (best.score - next.score <= 0 || best.score - next.score < gap)) return null;
  return {candidateId: best.id, score: best.score};
}
