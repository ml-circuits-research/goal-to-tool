// Recognize syntax that proves a qualifier is already enforced by the local read.
import {parseSop} from '../../lib/sop.mjs';
const list = (value) =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];
const lower = (value) => (typeof value === 'string' ? value.toLowerCase() : '');
const only = (node, names) =>
  Object.keys(node ?? {}).every(
    (k) => k === 'id' || k === 'type' || names.includes(k)
  );
const storage = new Set(['saved', 'stored', 'recorded']);
const history = new Set(['turn', 'turns']);
const local = new Set(['chat', 'conversation', 'workspace', 'session']);
const records = new Set(['fact', 'facts', 'question', 'questions', 'task', 'tasks', 'turn', 'turns', 'conflict', 'conflicts', 'contradiction', 'contradictions']);
const historyScopes = new Set(['chat', 'conversation', 'session']);
const isBareNominal = node => node?.type === 'syntax.nominal' && only(node, ['head', 'dependent']);

function isLocalRecordProperty(value, noun) {
  return value === 'workspace' && records.has(noun) && !history.has(noun) ||
    historyScopes.has(value) && (history.has(noun) || noun === 'history');
}

export function isLocalScope(relation, target) {
  return ['in', 'within'].includes(lower(relation.marker)) && only(relation, ['marker', 'from', 'to']) &&
    target?.type === 'syntax.nominal' && only(target, ['head', 'dependent']) &&
    local.has(lower(target.head)) &&
    list(target.dependent).every(d => ['the', 'this', 'current', 'present', 'our'].includes(lower(d)));
}

export function localScopeWitnesses(sources) {
  const flags = new Set();
  if (list(sources).length !== 1) return flags;
  let wires;
  try {
    ({wires} = parseSop(list(sources)[0]));
  } catch {
    return flags;
  }
  const nodes = new Map(wires.map((w) => [w.id.$ref, w]));
  const get = (ref) => nodes.get(ref?.$ref);
  const relations = wires.filter((w) => w.type === 'syntax.relation');
  const root = wires[0];
  const complements = list(root?.complement).map(get);
  if (root?.type === 'syntax.clause' && !root.negation) {
    const record = complements.length === 1 ? complements[0] : undefined;
    const relation = relations.length === 1 ? relations[0] : undefined;
    if (isBareNominal(record)) {
      const noun = lower(record.head);
      const modifiers = list(record.dependent).map(lower);
      for (const term of modifiers)
        if (isLocalRecordProperty(term, noun)) flags.add(`compound:${noun}:${term}`);
      if (modifiers.includes('our') && noun === 'history' && modifiers.some(term => historyScopes.has(term)))
        flags.add('shared-history-compound');
    }
    if (
      root.form === 'imperative' && only(root, ['form', 'verb', 'complement']) &&
      complements.length === 2 && wires.length === 3 && complements.every(isBareNominal) &&
      historyScopes.has(lower(complements[0].head)) &&
      list(complements[0].dependent).every(d => ['the', 'this', 'our', 'current'].includes(lower(d))) &&
      history.has(lower(complements[1].head))
    ) flags.add(`split-history-compound:${lower(complements[0].head)}`);
    if (
      root.form === 'imperative' && list(root.modifier).map(lower).join(' ') === 'instead' &&
      only(root, ['form', 'verb', 'modifier', 'complement']) &&
      record?.type === 'syntax.nominal' && only(record, ['head', 'dependent']) &&
      records.has(lower(record.head)) && relation?.from?.$ref === record.id.$ref &&
      isLocalScope(relation, get(relation.to)) &&
      list(get(relation.to).dependent).some(d => ['this', 'current', 'present', 'our'].includes(lower(d)))
    ) flags.add('local-scope-correction');
  }
  for (const w of wires) {
    if (
      w.type === 'syntax.clause' &&
      list(w.modifier).map(lower).join(' ') === 'so far' &&
      history.has(lower(get(w.complement)?.head))
    )
      flags.add('history-to-date');
    if (
      w.type === 'syntax.nominal' &&
      history.has(lower(w.head)) &&
      list(w.dependent).map(lower).includes('previous')
    )
      flags.add('history-previous');
  }
  for (const rel of relations) {
    const parent = get(rel.from),
      child = get(rel.to);
    if (
      lower(rel.marker) === 'in' &&
      local.has(lower(child?.head)) &&
      list(child.dependent).some((d) => lower(d) === 'our')
    )
      flags.add('shared-local-scope');
    if (
      rel.marker !== undefined ||
      parent?.type !== 'syntax.nominal' ||
      child?.type !== 'syntax.clause' ||
      !['fact', 'facts'].includes(lower(parent.head)) ||
      !only(rel, ['from', 'to'])
    )
      continue;
    const subject = get(child.subject);
    if (
      lower(child.verb) === 'know' &&
      child.form === 'declarative' &&
      only(child, ['form', 'verb', 'subject']) &&
      lower(subject?.head) === 'you' &&
      only(subject, ['head']) &&
      !relations.some((r) => r.from?.$ref === child.id.$ref)
    ) {
      flags.add('known-workspace-fact');
      flags.add(rel.id.$ref);
    }
    const scope = relations.filter((r) => r.from?.$ref === child.id.$ref);
    if (
      storage.has(lower(child.verb)) &&
      child.form === 'nonfinite' &&
      only(child, ['form', 'verb']) &&
      scope.length === 1 &&
      ['in', 'within'].includes(lower(scope[0].marker)) &&
      local.has(lower(get(scope[0].to)?.head)) &&
      list(get(scope[0].to).dependent).every((d) =>
        ['the', 'this', 'our', 'current'].includes(lower(d))
      )
    ) {
      flags.add('stored-local-fact');
      flags.add(rel.id.$ref);
    }
  }
  return flags;
}
