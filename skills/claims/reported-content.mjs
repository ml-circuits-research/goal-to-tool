// Lift one open content role through an attributed reporting clause only
// when this session contains a statement that fills exactly that role.
const reportVerbs = new Set(['say', 'mention', 'report', 'state']);
const own = (obj, key) => Object.hasOwn(obj, key);

export function reportedContentKey(tree, has) {
  if (!tree || !reportVerbs.has(tree.concept) || tree.agent !== 'user' || tree.tense !== 'past') return null;
  const content = tree.theme;
  if (!content || typeof content !== 'object' || Array.isArray(content) ||
      typeof content.concept !== 'string' || content.agent !== 'user') return null;
  const outer = Object.entries(tree).filter(([key]) => !['concept', 'tense', 'agent', 'theme'].includes(key));
  // Time and recipient can describe the reporting event itself.
  if (outer.length !== 1 || outer[0][0] !== 'location' || outer[0][1] !== 'asked' || own(content, 'location')) return null;
  const key = JSON.stringify(Object.fromEntries(Object.entries({...content, location:'asked'})
    .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)));
  return has(key) ? key : null;
}
