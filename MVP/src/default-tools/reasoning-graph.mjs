import { define, field, result, partial, requireValue as need, isRecord, strings, unique, budget } from './reasoning-common.mjs';

export function normalizeGraph(graph) {
 need(isRecord(graph), 'graph must be a record'); const nodes = strings(graph.nodes, 'graph.nodes', 512); need(unique(nodes).length === nodes.length, 'Graph nodes must have unique identities');
 need(Array.isArray(graph.edges) && graph.edges.length <= 10000, 'graph.edges must contain at most 10000 edges'); const set = new Set(nodes), directed = graph.directed ?? true; need(typeof directed === 'boolean', 'graph.directed must be Boolean');
 const edges = graph.edges.map((edge, index) => { need(isRecord(edge) && set.has(edge.from) && set.has(edge.to), 'Every edge endpoint must name a declared node'); const weight = edge.weight ?? 1; need(Number.isFinite(weight), 'Edge weights must be finite'); return { id: edge.id ?? 'e' + index, from: edge.from, to: edge.to, weight }; });
 return { nodes, edges, directed };
}
export function adjacency(graph, reversed = false) {
 const map = new Map(graph.nodes.map(node => [node, []]));
 for (const edge of graph.edges) { const from = reversed ? edge.to : edge.from, to = reversed ? edge.from : edge.to; map.get(from).push({ node: to, weight: edge.weight, id: edge.id }); if (!graph.directed) map.get(to).push({ node: from, weight: edge.weight, id: edge.id }); }
 return map;
}
function graphOf(context) { return context.evidence.graph; }
function start(graph, input) { need(graph.nodes.includes(input.source), 'source must name a graph node'); return input.source; }
function topo(graph, work) {
 need(graph.directed, 'Topological ordering requires a directed graph'); const degree = new Map(graph.nodes.map(x => [x, 0])), adj = adjacency(graph);
 for (const edge of graph.edges) degree.set(edge.to, degree.get(edge.to) + 1);
 const queue = graph.nodes.filter(x => degree.get(x) === 0), order = [];
 for (let at = 0; at < queue.length; at++) { if (!work.take(1 + adj.get(queue[at]).length)) return { order, residual: graph.nodes.filter(x => !order.includes(x)), exhausted: true }; const node = queue[at]; order.push(node); for (const edge of adj.get(node)) { degree.set(edge.node, degree.get(edge.node) - 1); if (!degree.get(edge.node)) queue.push(edge.node); } }
 return { order, residual: graph.nodes.filter(x => !order.includes(x)), exhausted: false };
}
const deps = [{ tool: 'graph.normalize', as: 'graph' }], graphFields = [field('graph', 'Record')];
const sample = { graph: { nodes: ['a', 'b', 'c', 'd'], edges: [{ from: 'a', to: 'b', weight: 2 }, { from: 'b', to: 'c', weight: 1 }, { from: 'a', to: 'c', weight: 5 }, { from: 'c', to: 'd', weight: 2 }], directed: true }, source: 'a', target: 'd', path: ['a', 'b', 'c', 'd'], durations: { a: 2, b: 3, c: 1, d: 4 } };
const undirected = { ...sample, graph: { ...sample.graph, directed: false } };
export const graphTools = [
 define('graph.normalize', 'graph', 'Validate explicit graph identities, endpoints, direction and finite edge weights.', graphFields, input => { const graph = normalizeGraph(input.graph); return result(graph, 'The graph contains ' + graph.nodes.length + ' nodes and ' + graph.edges.length + ' edges.'); }, sample, { limits: 'At most 512 vertices and 10000 edges; parallel edges are retained; explicit graph data only.' }),
 define('graph.reachable', 'graph', 'Compute reachable vertices with bounded breadth-first exploration.', [...graphFields, field('source', 'string')], (input, context) => {
  const graph = graphOf(context), source = start(graph, input), adj = adjacency(graph), seen = new Set([source]), queue = [source], tree = [], work = budget(input);
  for (let at = 0; at < queue.length; at++) { const node = queue[at]; if (!work.take(1 + adj.get(node).length)) return partial({ source, reachable: [...seen], frontier: queue.slice(at), tree }, 'Reachability is partial; the frontier remains available.', tree); for (const edge of adj.get(node)) if (!seen.has(edge.node)) { seen.add(edge.node); queue.push(edge.node); tree.push({ from: node, to: edge.node, edge: edge.id }); } }
  return result({ source, reachable: [...seen], tree }, 'Exactly ' + seen.size + ' vertices are reachable in the supplied graph.', { evidence: tree });
 }, sample, { dependencies: deps }),
 define('graph.shortest-path', 'graph', 'Find a minimum-weight path using bounded Dijkstra exploration.', [...graphFields, field('source', 'string'), field('target', 'string')], (input, context) => {
  const graph = graphOf(context), source = start(graph, input); need(graph.nodes.includes(input.target), 'target must name a graph node'); need(graph.edges.every(e => e.weight >= 0), 'Dijkstra requires nonnegative weights');
  const adj = adjacency(graph), distance = new Map([[source, 0]]), previous = new Map(), closed = new Set(), work = budget(input);
  while (true) {
   let node = null, best = Infinity; for (const [candidate, cost] of distance) if (!closed.has(candidate) && cost < best) { node = candidate; best = cost; }
   if (node === null) return result({ found: false, path: [], reachable: [...closed] }, 'The target is unreachable in the supplied graph.', { status: 'not-found' });
   if (!work.take(distance.size + adj.get(node).length)) return partial({ found: 'unknown', settled: [...closed], frontier: [...distance].filter(([x]) => !closed.has(x)).map(([node, pathCostUpperBound]) => ({ node, pathCostUpperBound })) }, 'The shortest-path search is incomplete.');
   closed.add(node);
   if (node === input.target) { const path = [node], edges = []; while (previous.has(path[0])) { const step = previous.get(path[0]); edges.unshift(step); path.unshift(step.from); } return result({ found: true, path, cost: best, edges }, 'A shortest path has total weight ' + best + '.', { evidence: edges }); }
   for (const edge of adj.get(node)) { const next = best + edge.weight; need(Number.isFinite(next), 'Path cost overflow'); if (next < (distance.get(edge.node) ?? Infinity)) { distance.set(edge.node, next); previous.set(edge.node, { from: node, to: edge.node, edge: edge.id, weight: edge.weight }); } }
  }
 }, sample, { dependencies: deps, limits: 'Nonnegative finite weights; work counts candidate scans and outgoing edges. Partial results do not assert optimality.' }),
 define('graph.topological', 'graph', 'Produce a topological order or a residual blocked by directed cycles.', graphFields, (input, context) => {
  const data = topo(graphOf(context), budget(input)), value = { acyclic: data.exhausted ? 'unknown' : !data.residual.length, order: data.order, residual: data.residual };
  return data.exhausted ? partial(value, 'Topological sorting is incomplete.') : result(value, value.acyclic ? 'Every precedence edge respects the returned order.' : 'A directed cycle prevents ordering all vertices; residual vertices may include descendants of cycles.');
 }, sample, { dependencies: deps }),
 define('graph.strong-components', 'graph', 'Partition a directed graph into strongly connected components.', graphFields, (input, context) => {
  const graph = graphOf(context), adj = adjacency(graph), reverse = adjacency(graph, true), visited = new Set(), order = [], work = budget(input);
  for (const root of graph.nodes) { if (visited.has(root)) continue; visited.add(root); const stack = [{ node: root, at: 0 }]; while (stack.length) { if (!work.take()) return partial({ components: [], visited: [...visited] }, 'The first component-search pass is incomplete.'); const frame = stack.at(-1), edges = adj.get(frame.node); if (frame.at >= edges.length) { order.push(frame.node); stack.pop(); } else { const next = edges[frame.at++].node; if (!visited.has(next)) { visited.add(next); stack.push({ node: next, at: 0 }); } } } }
  visited.clear(); const components = [];
  for (const root of order.reverse()) { if (visited.has(root)) continue; const component = [], stack = [root]; visited.add(root); while (stack.length) { const node = stack.pop(); if (!work.take(1 + reverse.get(node).length)) return partial({ components, pending: stack, unclassified: graph.nodes.filter(x => !components.flat().includes(x)) }, 'Strong-component classification is incomplete.'); component.push(node); for (const edge of reverse.get(node)) if (!visited.has(edge.node)) { visited.add(edge.node); stack.push(edge.node); } } components.push(component.sort()); }
  return result({ components }, 'The graph has ' + components.length + ' strongly connected components.');
 }, { graph: { nodes: ['a', 'b', 'c'], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'b', to: 'c' }], directed: true } }, { dependencies: deps }),
 define('graph.articulation', 'graph', 'Find articulation vertices of a finite undirected graph.', graphFields, (input, context) => {
  const graph = graphOf(context); need(!graph.directed, 'Articulation requires an undirected graph'); const adj = adjacency(graph), discovered = new Map(), low = new Map(), cut = new Set(), work = budget(input); let time = 0, exhausted = false;
  function visit(node, parent) { if (!work.take(1 + adj.get(node).length)) { exhausted = true; return; } discovered.set(node, ++time); low.set(node, time); let children = 0; for (const edge of adj.get(node)) { const next = edge.node; if (!discovered.has(next)) { children++; visit(next, node); if (exhausted) return; low.set(node, Math.min(low.get(node), low.get(next))); if (parent !== null && low.get(next) >= discovered.get(node)) cut.add(node); } else if (next !== parent) low.set(node, Math.min(low.get(node), discovered.get(next))); } if (parent === null && children > 1) cut.add(node); }
  for (const node of graph.nodes) if (!discovered.has(node) && !exhausted) visit(node, null);
  return exhausted ? partial({ examined: discovered.size }, 'Articulation analysis is incomplete; no final cut set is asserted.') : result({ articulation: [...cut].sort() }, 'Removing any listed articulation vertex increases the number of connected components.');
 }, undirected, { dependencies: deps }),
 define('graph.minimum-spanning', 'graph', 'Construct a minimum spanning forest by Kruskal edge selection.', graphFields, (input, context) => {
  const graph = graphOf(context); need(!graph.directed, 'Minimum spanning forest requires an undirected graph'); const parent = new Map(graph.nodes.map(x => [x, x])), find = x => { let node = x; while (parent.get(node) !== node) node = parent.get(node); return node; }, work = budget(input), selected = []; let cost = 0;
  for (const edge of [...graph.edges].sort((a, b) => a.weight - b.weight)) { if (!work.take()) return partial({ selected, cost }, 'The minimum-spanning computation is incomplete; selected edges form an acyclic partial forest.', selected); const a = find(edge.from), b = find(edge.to); if (a !== b) { parent.set(a, b); selected.push(edge); cost += edge.weight; need(Number.isFinite(cost), 'Forest cost overflow'); } }
  const components = unique(graph.nodes.map(find)).length; return result({ edges: selected, cost, components, connected: graph.nodes.length === 0 || components === 1 }, 'The minimum spanning forest has weight ' + cost + ' across ' + components + ' components.', { evidence: selected });
 }, undirected, { dependencies: deps }),
 define('graph.bipartite', 'graph', 'Check two-colorability and return a conflict edge when it fails.', graphFields, (input, context) => {
  const graph = graphOf(context); need(!graph.directed, 'Bipartite checking requires an undirected graph'); const adj = adjacency(graph), colors = new Map(), work = budget(input);
  for (const root of graph.nodes) { if (colors.has(root)) continue; colors.set(root, 0); const queue = [root]; for (let at = 0; at < queue.length; at++) { const node = queue[at]; if (!work.take(1 + adj.get(node).length)) return partial({ colors: Object.fromEntries(colors) }, 'Two-coloring is incomplete.'); for (const edge of adj.get(node)) { if (!colors.has(edge.node)) { colors.set(edge.node, 1 - colors.get(node)); queue.push(edge.node); } else if (colors.get(edge.node) === colors.get(node)) return result({ bipartite: false, conflict: { from: node, to: edge.node } }, 'A conflict prevents a bipartite coloring.'); } } }
  return result({ bipartite: true, colors: Object.fromEntries(colors) }, 'Every edge joins opposite color classes.');
 }, { graph: { nodes: ['a', 'b', 'c'], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }], directed: false } }, { dependencies: deps }),
 define('graph.critical-path', 'graph', 'Compute earliest starts and makespan for precedence-constrained node durations.', [...graphFields, field('durations', 'Record')], (input, context) => {
  const graph = graphOf(context), work = budget(input), sorted = topo(graph, work); need(isRecord(input.durations) && graph.nodes.every(n => Object.hasOwn(input.durations, n) && Number.isFinite(input.durations[n]) && input.durations[n] >= 0), 'Each node needs a nonnegative finite duration');
  if (sorted.exhausted) return partial({ ordered: sorted.order }, 'The precedence analysis is incomplete.');
  if (sorted.residual.length) return result({ feasible: false, residual: sorted.residual }, 'Cyclic precedence prevents this finite schedule.', { status: 'not-found' });
  const adj = adjacency(graph), starts = new Map(graph.nodes.map(x => [x, 0])), predecessor = new Map(); let finish = 0, last = null;
  for (const node of sorted.order) { if (!work.take(1 + adj.get(node).length)) return partial({ starts: Object.fromEntries(starts), lowerBound: finish }, 'The critical-path calculation is incomplete.'); const end = starts.get(node) + input.durations[node]; need(Number.isFinite(end), 'Schedule time overflow'); if (last === null || end > finish) { finish = end; last = node; } for (const edge of adj.get(node)) if (end > starts.get(edge.node)) { starts.set(edge.node, end); predecessor.set(edge.node, node); } }
  const path = []; while (last !== null) { path.unshift(last); last = predecessor.get(last) ?? null; }
  return result({ feasible: true, starts: Object.fromEntries(starts), makespan: finish, criticalPath: path }, 'The precedence-only makespan is ' + finish + '; resource capacity is not modeled.');
 }, sample, { dependencies: deps }),
 define('graph.path.verify', 'verification', 'Verify each edge of a supplied path and compute its least parallel-edge cost.', [...graphFields, field('path', 'Strings')], (input, context) => {
  const graph = graphOf(context), path = strings(input.path, 'path', 2000), adj = adjacency(graph), work = budget(input), edges = []; need(path.length && path.every(x => graph.nodes.includes(x)), 'A path must name at least one declared vertex'); let cost = 0;
  for (let i = 1; i < path.length; i++) { const choices = adj.get(path[i - 1]).filter(e => e.node === path[i]); if (!work.take(1 + adj.get(path[i - 1]).length)) return partial({ verified: false, checkedEdges: i - 1 }, 'Path verification is incomplete.'); if (!choices.length) return result({ verified: false, brokenAt: i - 1, from: path[i - 1], to: path[i] }, 'The path contains a nonexistent edge.'); const edge = choices.reduce((a, b) => a.weight <= b.weight ? a : b); cost += edge.weight; need(Number.isFinite(cost), 'Path cost overflow'); edges.push({ from: path[i - 1], to: path[i], edge: edge.id, weight: edge.weight }); }
  return result({ verified: true, path, cost, edges }, 'The path is valid; this check alone does not establish shortestness.', { evidence: edges });
 }, sample, { dependencies: deps }),
];
