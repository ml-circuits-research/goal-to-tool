import {checkSemanticGoal,queriedTarget} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {readPropertyGoal} from '../property-goal/index.mjs';
import {hasNativePassageFieldSupport} from './relation-verification.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {isReadingSourceId} from './reading-source.mjs';
import {ownsWhWord, passageRepairGoal, readingRepairFrame, whWord} from './reading-repair.mjs';

export const verifyTool = 'knowledge.verify-passage-answer';
const query = 'semantic-goal.query';
const info = 'semantic-goal.info';
const wh = whWord;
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
  const word = questionWords[0];
  return ownsWhWord(wires, clauses[0], word) ? word : null;
}

/** Validate the request again at the tool boundary, including the syntax witness for a recovered reading. */
export function publicQuestion({sop, text, syntax, sourceId, originalGoals} = {}) {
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
  if (originalGoals !== undefined)
    return !personal.test(text) && !live.test(text)
      ? readingRepairFrame({sop, text, syntax, sourceId, originalGoals}) : null;
  if (sop === passageRepairGoal) return null;
  const question = text.trim();
  if (/[?!]\s*\S/u.test(question)||personal.test(question)||live.test(question))return null;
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
            (slot.kind === 'atom' && ['assistant', 'user'].includes(slot.value) &&
              !(slot.key==='speaker'&&w.slots.some(name=>name.key==='name'&&name.kind==='string')))
        )
    )
  )
    return null;
  const byId = new Map(checked.wires.map(wire => [wire.id, wire]));
  const targets = checked.wires.flatMap(wire => wire.slots.map(slot => queriedTarget(slot, byId))
    .filter(target => target?.kind === 'noun').map(target => ({wire, target})));
  const identityQueries=checked.wires.filter(wire=>wire.slots.some(slot=>
    slot.key==='identity'&&slot.kind==='atom'&&slot.value==='asked'));
  const typedProperty = identityQueries.length ? readPropertyGoal(sop) : null;
  // The ordinary span verifier cannot establish arbitrary requested classes or modifiers.
  if (identityQueries.length && (identityQueries.length!==1||targets.length!==1||
      targets[0].target.node!==identityQueries[0].id||targets[0].wire.id!==checked.root ||
      typedProperty?.requestedRole !== 'year' || typedProperty.obligations.length || !typedProperty.evidence.requestedTarget ||
      !hasNativePassageFieldSupport(typedProperty.attribute))) return null;
  const preposed=typedProperty&&question.endsWith('?')?
    (question.match(/[\p{L}]+/gu)??[]).filter(word=>wh.test(word)):[];
  const first=wh.exec(question)?.[1].toLowerCase()??(sourceId&&scopedInterrogative(question,syntax))??
    (preposed.length===1?preposed[0].toLowerCase():null);
  if(!first||!question.slice(first.length).trim()||
      checked.wires[0].type!==query&&!recoveredQuestion(checked,syntax,first))return null;
  const namedEntities = checked.wires
    .map((wire) =>
      wire.slots
        .filter((slot) => slot.key === 'name')
        .map((slot) => String(slot.value))
        .join(' ')
    )
    .filter(Boolean);
  if(sourceId===undefined&&unfinished.test(question)&&!namedEntities.length)return null;
  return {question, namedEntities, sourceId, recovered: checked.wires[0].type !== query,
    ...(typedProperty && {typedProperty})};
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
    evidence: {originalSemanticGoal: sop, recoveredQuestion: frame.recovered,
      ...(frame.typedProperty && {requestedTarget: frame.typedProperty.evidence.requestedTarget}),
      ...(frame.sourceId && {sourceId: frame.sourceId})},
    requestText: cognitiveRequest(verifyTool, input)
  };
}

/** Recover only a fully read question against the exact selected user source. */
export function recoverSuppliedPassageQuestion({text, syntax, sourceId, goals, unread} = {}) {
  if (!Array.isArray(syntax) || syntax.length !== 1 ||
      !Array.isArray(unread) || unread.length !== 0 ||
      !Array.isArray(goals) || goals.length > 4 ||
      goals.some(goal => typeof goal?.sop !== 'string' || goal.sop.length > 8192))
    return {status: 'unmatched'};
  const originals = goals.map(goal => goal.sop);
  const input = {sop: passageRepairGoal, text, syntax: syntax[0], sourceId, originalGoals: originals};
  if (!publicQuestion(input)) return {status: 'unmatched'};
  return {
    status: 'grounded',
    skill: 'supplied-passage-question',
    tool: verifyTool,
    evidence: {
      recoveredQuestion: true,
      originalQuestion: text,
      originalSemanticGoals: originals,
      originalSyntax: syntax[0],
      sourceId
    },
    requestText: cognitiveRequest(verifyTool, input)
  };
}
