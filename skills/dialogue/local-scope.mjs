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
