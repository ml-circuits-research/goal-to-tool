import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {isReadingSourceId} from './reading-source.mjs';

export const passageRepairGoal = '@question semantic-goal.query concept="passage-question" theme=asked';
export const whWord = /^(who|whom|whose|what|which|when|where|how|why)\b/iu;
const subordination = new Set([
  'after', 'although', 'as', 'because', 'before', 'since', 'that', 'until', 'when', 'where',
  'which', 'while', 'who', 'whom', 'whose'
]);
const clause = 'syntax.clause', nominal = 'syntax.nominal';
const relation = 'syntax.relation', coordination = 'syntax.coordination';
const refs = {
  [clause]: ['subject', 'complement'],
  [nominal]: [],
  [relation]: ['from', 'to'],
  [coordination]: ['conjunct']
};
const surfaces = {
  [clause]: ['verb', 'auxiliary', 'negation', 'modifier', 'discourse'],
  [nominal]: ['head', 'dependent'],
  [relation]: ['marker', 'negation'],
  [coordination]: ['conjunction']
};
const asList = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const words = value => value.normalize('NFKC').toLowerCase()
  .replace(/n['’]t/gu, ' n t')
  .match(/[\p{L}\p{M}\p{N}]+|[%=+~<>$€£¥]/gu) ?? [];
const one = field => typeof field === 'string' && field.length > 0;

export function ownsWhWord(wires, question, word, allowModifier = false) {
  const candidates = [
    ...asList(question.subject), ...asList(question.complement),
    ...wires.filter(w => w.type === relation && w.from?.$ref === question.id.$ref && w.marker).map(w => w.to)
  ];
  if (allowModifier && asList(question.modifier).some(term => String(term).toLowerCase() === word)) return true;
  return candidates.some(ref => {
    const noun = wires.find(w => w.id.$ref === ref?.$ref && w.type === nominal);
    return noun && [noun.head, ...asList(noun.dependent)].some(value => String(value).toLowerCase() === word);
  });
}

function syntaxQuestion(text, syntax) {
  const input = words(text);
  const interrogativeWords = input.filter(word => whWord.test(word));
  if (input.length > 96 || interrogativeWords.length !== 1) return false;
  const {wires} = parseSop(syntax);
  if (!wires.length || wires.length > 48) return false;
  const primary = wires.filter(wire => wire.type === clause && wire.form === 'interrogative');
  if (primary.length !== 1 || !one(primary[0].verb) ||
      !ownsWhWord(wires, primary[0], interrogativeWords[0], true)) return false;

  const byId = new Map(wires.map(wire => [wire.id.$ref, wire]));
  const spanWords = [];
  const links = new Map(wires.map(wire => [wire.id.$ref, new Set()]));
  function connect(from, to) {
    links.get(from).add(to);
    links.get(to).add(from);
  }
  for (const wire of wires) {
    const type = wire.type;
    if (!Object.hasOwn(refs, type) || !Object.keys(wire).every(key =>
      ['id', 'type', ...refs[type], ...surfaces[type]].includes(key) || type === clause && key === 'form'))
      return false;
    if (type === nominal && !one(wire.head) ||
        type === relation && (!wire.from?.$ref || !wire.to?.$ref || wire.from.$ref === wire.to.$ref) ||
        type === coordination && asList(wire.conjunct).length < 2) return false;
    for (const key of surfaces[type]) {
      for (const value of asList(wire[key])) {
        if (!one(value)) return false;
        spanWords.push(...words(value));
      }
    }
    for (const key of refs[type]) {
      for (const ref of asList(wire[key])) {
        const child = byId.get(ref?.$ref);
        if (!child || child === wire || (type === clause && ![nominal, coordination].includes(child.type)) ||
            (type === relation && child.type === relation)) return false;
        connect(wire.id.$ref, child.id.$ref);
      }
    }
  }
  // Every written word and every syntax wire must remain in the one question.
  if (input.sort().join(' ') !== spanWords.sort().join(' ')) return false;
  const visited = new Set([primary[0].id.$ref]);
  for (const id of visited) for (const next of links.get(id)) visited.add(next);
  if (visited.size !== wires.length) return false;

  return wires.every(wire => {
    if (wire.type !== clause || wire === primary[0]) return true;
    if (!one(wire.verb) || !['declarative', 'nonfinite'].includes(wire.form)) return false;
    const linked = wires.filter(edge => edge.type === relation && edge.to?.$ref === wire.id.$ref);
    if (linked.some(edge => {
      const marker = asList(edge.marker).map(term => term.toLowerCase()).join(' ');
      return wire.form === 'nonfinite' ? marker === 'to' || !marker : subordination.has(marker);
    })) return true;
    // A coordinated predicate without its own subject or auxiliary shares the
    // main interrogative's subject and tense. An independent clause is ineligible.
    return wire.form === 'declarative' && !wire.subject && !wire.auxiliary &&
      wires.some(edge => edge.type === coordination && edge.conjunction?.toLowerCase() === 'and' &&
        asList(edge.conjunct).some(ref => ref?.$ref === primary[0].id.$ref) &&
        asList(edge.conjunct).some(ref => ref?.$ref === wire.id.$ref));
  });
}

function sourceNames(originalGoals, text) {
  const entities = new Set();
  const surface = ' ' + words(text).join(' ') + ' ';
  for (const goal of originalGoals) {
    const {wires} = parseSop(goal);
    if (!wires.length || wires.length > 32 || wires.some(wire =>
      !['semantic-goal.query', 'semantic-goal.info'].includes(wire.type) ||
      ['given', 'depends', 'condition', 'concession', 'exception'].some(key => Object.hasOwn(wire, key)))) return null;
    // The old circuit may be schema-invalid. Carry names only when the raw
    // question supports them and the semantic schema validated their shape.
    if (!checkSemanticGoal(goal).ok) continue;
    for (const wire of wires) {
      const name = asList(wire.name).join(' ');
      if (name && words(name).length && surface.includes(' ' + words(name).join(' ') + ' '))
        entities.add(name);
    }
  }
  return [...entities];
}

/** Recompute the repair witness at each typed tool boundary. */
export function readingRepairFrame({sop, text, syntax, sourceId, originalGoals} = {}) {
  if (sop !== passageRepairGoal || !isReadingSourceId(sourceId) ||
      typeof text !== 'string' || text.length > 900 || !/^[^?!;\r\n]+\?\s*$/u.test(text) ||
      typeof syntax !== 'string' || syntax.length > 16384 ||
      !Array.isArray(originalGoals) || originalGoals.length > 4 ||
      originalGoals.some(goal => typeof goal !== 'string' || goal.length > 8192) ||
      originalGoals.reduce((size, goal) => size + goal.length, 0) > 16000) return null;
  try {
    if (!syntaxQuestion(text, syntax)) return null;
    const namedEntities = sourceNames(originalGoals, text);
    return namedEntities === null ? null : {
      question: text, namedEntities, sourceId, recovered: true
    };
  } catch {
    return null;
  }
}
