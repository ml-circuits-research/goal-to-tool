import {CORRIDOR_FEATURE_VERSION, encodePool, featureCount} from '../../lib/intuition/features.mjs';

export const candidateWidth = featureCount(CORRIDOR_FEATURE_VERSION);
export const entityWidth = 4;

function endpoints(candidate) {
  const {concept, roles} = candidate;
  if (concept === 'assertion') return {head: roles.atom, body: []};
  if (concept === 'rule' && Array.isArray(roles.body)) return {head: roles.head, body: roles.body};
  if (concept === 'edge' || concept === 'bound') return {head: roles.to, body: [roles.from]};
  throw new TypeError('Unsupported premise type');
}

/** No training labels, candidate IDs, or group IDs are encoded. */
export function encodeGraph(goal, candidates, mode = 'graph') {
  if (!goal || !['prove', 'route', 'bound'].includes(goal.concept) ||
      typeof goal.target !== 'string' || goal.target.length > 512 ||
      (goal.concept !== 'prove' && typeof goal.start !== 'string') ||
      (goal.known !== undefined && (!Array.isArray(goal.known) || goal.known.length > 4096)) ||
      !Array.isArray(candidates) || candidates.length > 512 || !['graph', 'local'].includes(mode))
    throw new TypeError('Expected a bounded finite Horn or weighted proof pool');
  const known = new Set(goal.known);
  const atoms = new Map(), entities = [], body = [], head = [];
  let incidence = 0;
  const allocate = name => entities.push([
    Number(name === goal.start), Number(name === goal.target), Number(known.has(name)), 1,
  ]) - 1;
  function entity(name) {
    if (typeof name !== 'string' || !name || name.length > 512)
      throw new TypeError('Invalid premise endpoint');
    if (mode === 'local') return allocate(name);
    if (!atoms.has(name)) atoms.set(name, allocate(name));
    return atoms.get(name);
  }
  for (const candidate of candidates) {
    const terms = endpoints(candidate);
    incidence += 1 + terms.body.length;
    if (incidence > 4096 || terms.body.length > 128) throw new TypeError('Premise incidence exceeds graph budget');
    head.push(entity(terms.head));
    body.push(terms.body.map(entity));
  }
  return {
    candidates: encodePool(goal, candidates, CORRIDOR_FEATURE_VERSION).map(vector => Array.from(vector)),
    entities, body, head,
  };
}
