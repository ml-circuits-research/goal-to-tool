/** Ordinary functions. They know nothing about SOP, tool contracts, or the agent. */
export function analyzePrecedence(graph) {
  function invalid(message) { const error = new TypeError(message); error.code = 'INVALID_GRAPH'; throw error; }
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) invalid('Expected node and edge lists.');
  const nodes = graph.nodes;
  if (nodes.some(name => typeof name !== 'string' || !name.length) || new Set(nodes).size !== nodes.length)
    invalid('Task names must be nonempty and unique.');
  const outgoing = new Map(nodes.map(name => [name, new Set()]));
  const indegree = new Map(nodes.map(name => [name, 0]));
  for (const edge of graph.edges) {
    if (!edge || !outgoing.has(edge.before) || !outgoing.has(edge.after)) invalid('Each precedence endpoint must name a declared task.');
    if (!outgoing.get(edge.before).has(edge.after)) {
      outgoing.get(edge.before).add(edge.after);
      indegree.set(edge.after, indegree.get(edge.after) + 1);
    }
  }
  const ready = nodes.filter(name => indegree.get(name) === 0).sort();
  const order = [];
  while (ready.length) {
    const current = ready.shift();
    order.push(current);
    for (const successor of outgoing.get(current)) {
      const remaining = indegree.get(successor) - 1;
      indegree.set(successor, remaining);
      if (remaining === 0) ready.push(successor);
    }
    ready.sort();
  }
  if (order.length !== nodes.length)
    return { status: 'cycle', remaining: nodes.filter(name => indegree.get(name) > 0).sort() };
  return { status: 'ok', order };
}

export function renderPrecedence(order) {
  if (!Array.isArray(order) || order.some(name => typeof name !== 'string')) throw new TypeError('Expected an ordered list of task names.');
  const quote = name => '"' + name.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
  if (!order.length) return 'There are no tasks.';
  return 'Perform ' + order.map(quote).join(', then ') + '.';
}
