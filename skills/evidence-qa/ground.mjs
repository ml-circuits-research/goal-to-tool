import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {isReadingSourceId} from './reading-source.mjs';

export const verifyTool = 'knowledge.verify-passage-answer';
const query = 'semantic-goal.query';
const info = 'semantic-goal.info';
const wh = /^(who|whom|whose|what|which|when|where|how|why)\b/iu;
const personal = /\b(?:i|my|mine|me|we|ours?|us|you|yours?)\b/iu;
const live =
  /\b(?:current(?:ly)?|latest|now|today|tomorrow|yesterday|(?:this|next|last) (?:week|month|year))\b/iu;
const unfinished = /\b(?:he|she|they|his|her|their)\b/iu;
const asList = (value) =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

function recoveredQuestion(checked, syntax, word) {
  const root = checked.wires[0];
  if (
    root.type !== info ||
    !root.slots.some((s) => s.kind === 'atom' && s.value === 'asked') ||
    typeof syntax !== 'string'
  )
    return false;
  let wires;
  try {
    ({wires} = parseSop(syntax));
  } catch {
    return false;
  }
  return (
    wires.some(
      (wire) =>
        wire.type === 'syntax.nominal' &&
        String(wire.head).toLowerCase() === word &&
        wires.some(
          (clause) =>
            clause.type === 'syntax.clause' &&
            ['subject', 'complement'].some((role) =>
              asList(clause[role]).some((v) => v?.$ref === wire.id.$ref)
            )
        )
    ) ||
    wires.some(
      (clause) =>
        clause.type === 'syntax.clause' &&
        asList(clause.modifier).some(
          (v) => typeof v === 'string' && v.toLowerCase() === word
        )
    )
  );
}

// A preposition can carry the requested slot before or after the verb. Reject
// embedded relative-clause questions unless the interrogative clause owns the slot.
function scopedInterrogative(text, syntax) {
  if (!text.endsWith('?') || typeof syntax !== 'string') return null;
  const tokens = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const questionWords = tokens.filter(token => wh.test(token));
  if (questionWords.length !== 1) return null;
  let wires;
  try { ({wires} = parseSop(syntax)); } catch { return null; }
  const clauses = wires.filter(wire => wire.type === 'syntax.clause' && wire.form === 'interrogative');
  if (clauses.length !== 1) return null;
  const clause = clauses[0], word = questionWords[0];
  const refs = [...asList(clause.subject), ...asList(clause.complement),
    ...wires.filter(w => w.type === 'syntax.relation' && w.from?.$ref === clause.id.$ref && w.marker).map(w => w.to)];
  return refs.some(ref => {
    const noun = wires.find(w => w.id.$ref === ref?.$ref && w.type === 'syntax.nominal');
    return noun && [noun.head, ...asList(noun.dependent)].some(value => String(value).toLowerCase() === word);
  }) ? word : null;
}

/** Validate the request again at the tool boundary, including the syntax witness for a recovered reading. */
export function publicQuestion({sop, text, syntax, sourceId} = {}) {
  if (
    (sourceId !== undefined && !isReadingSourceId(sourceId)) ||
    typeof text !== 'string' ||
    text.length > 900 ||
    typeof sop !== 'string' ||
    sop.length > 8192 ||
    (syntax !== undefined &&
      (typeof syntax !== 'string' || syntax.length > 16384))
  )
    return null;
  const question = text.trim(),
    first = wh.exec(question)?.[1].toLowerCase() ?? (sourceId && scopedInterrogative(question, syntax));
  if (
    !first ||
    !question.slice(first.length).trim() ||
    /[?!]\s*\S/u.test(question) ||
    personal.test(question) ||
    live.test(question) ||
    (sourceId === undefined && unfinished.test(question))
  )
    return null;
  const checked = checkSemanticGoal(sop);
  if (
    !checked.ok ||
    checked.wires.some(
      (w) =>
        ![query, info].includes(w.type) ||
        w.slots.some(
          (slot) =>
            [
              'given',
              'depends',
              'condition',
              'concession',
              'exception',
              'modality'
            ].includes(slot.key) ||
            (slot.kind === 'atom' && ['assistant', 'user'].includes(slot.value))
        )
    )
  )
    return null;
  if (
    checked.wires[0].type !== query &&
    !recoveredQuestion(checked, syntax, first)
  )
    return null;
  const namedEntities = checked.wires
    .map((wire) =>
      wire.slots
        .filter((slot) => slot.key === 'name')
        .map((slot) => String(slot.value))
        .join(' ')
    )
    .filter(Boolean);
  return {question, namedEntities, sourceId, recovered: checked.wires[0].type !== query};
}

export function groundPassageQuestion(sop, {text, syntax = [], sourceId} = {}) {
  if (!Array.isArray(syntax) || syntax.length !== 1) return {status: 'unmatched'};
  const input = {sop, text, syntax: syntax[0], ...(sourceId !== undefined && {sourceId})};
  const frame = publicQuestion(input);
  if (!frame) return {status: 'unmatched'};
  return {
    status: 'grounded',
    skill: frame.sourceId ? 'supplied-passage-question' : 'encyclopedia-question',
    tool: verifyTool,
    evidence: {originalSemanticGoal: sop, recoveredQuestion: frame.recovered, ...(frame.sourceId && {sourceId: frame.sourceId})},
    requestText: cognitiveRequest(verifyTool, input)
  };
}
