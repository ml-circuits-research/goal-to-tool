import test from 'node:test';
import assert from 'node:assert/strict';
import { reasoningTools, reasoningToolByName } from '../src/default-tools/reasoning.mjs';
import { finiteTree } from '../src/default-tools/reasoning-common.mjs';

async function execute(name, input, calls = []) {
 const tool = reasoningToolByName.get(name); assert.ok(tool, name); const evidence = {};
 for (const dep of tool.dependencies) { const previous = await execute(dep.tool, input, calls); if (previous.status !== 'ok' || !previous.complete) return previous; evidence[dep.as] = previous.value; }
 calls.push(name); return await tool.run(input, { evidence });
}
const checks = {
 'logic.horn.normalize': v => assert.deepEqual(v.facts, ['sensor']),
 'logic.horn.forward': v => assert.deepEqual(v.closure, ['alert', 'sensor', 'warm']),
 'logic.horn.explain': v => assert.deepEqual(v.proof.map(x => x.literal), ['sensor', 'warm', 'alert']),
 'logic.horn.consistency': v => assert.equal(v.consistent, true),
 'logic.horn.backchain': v => assert.equal(v.supported, true),
 'logic.horn.verify-proof': v => assert.equal(v.verified, true),
 'logic.proposition.evaluate': v => assert.equal(v.truth, false),
 'logic.proposition.satisfy': v => assert.deepEqual(v.witness, { a: true, b: false }),
 'logic.proposition.entails': v => assert.equal(v.entailed, true),
 'logic.proposition.equivalent': v => assert.equal(v.equivalent, true),
 'logic.proposition.counterexample': v => assert.deepEqual(v.witness, { a: true, b: false }),
 'logic.cnf.unit-propagate': v => assert.deepEqual(v.assigned, ['a', 'b', 'c']),
 'logic.abduction.enumerate': v => assert.equal(v.explanations.length, 3),
 'logic.abduction.minimal': v => assert.deepEqual(v.explanations.map(x => x.assumptions), [['rain'], ['sprinkler']]),
 'logic.abduction.discriminate': v => assert.deepEqual(v.questions.map(x => x.literal), ['rain', 'sprinkler']),
 'logic.abduction.check': v => assert.equal(v.sufficient, true),
 'logic.abduction.rank': v => assert.deepEqual(v.ranked[0], { assumptions: ['sprinkler'], cost: 1 }),
 'induction.conjunction.learn': v => assert.deepEqual(v.constraints, { color: 'red' }),
 'induction.conjunction.predict': v => assert.equal(v.prediction, true),
 'induction.sequence.fit': v => assert.equal(v.candidates[0].next, 36),
 'induction.table.counterexamples': v => assert.deepEqual(v.counterexamples.map(x => x.id), ['e2']),
 'induction.rule.score': v => assert.equal(v.accuracy, 1),
 'graph.normalize': v => assert.equal(v.nodes.length, 4),
 'graph.reachable': v => assert.deepEqual(v.reachable, ['a', 'b', 'c', 'd']),
 'graph.shortest-path': v => assert.deepEqual([v.path, v.cost], [['a', 'b', 'c', 'd'], 5]),
 'graph.topological': v => assert.deepEqual(v.order, ['a', 'b', 'c', 'd']),
 'graph.strong-components': v => assert.deepEqual(v.components, [['a', 'b'], ['c']]),
 'graph.articulation': v => assert.deepEqual(v.articulation, ['c']),
 'graph.minimum-spanning': v => assert.equal(v.cost, 5),
 'graph.bipartite': v => assert.deepEqual(v.colors, { a: 0, b: 1, c: 0 }),
 'graph.critical-path': v => assert.equal(v.makespan, 10),
 'graph.path.verify': v => assert.equal(v.cost, 5),
 'csp.normalize': v => assert.equal(v.constraints.length, 2),
 'csp.ac3': v => assert.deepEqual(v.domains, { a: [1], b: [2], c: [3] }),
 'csp.solve': v => assert.deepEqual(v.assignment, { a: 1, b: 2, c: 3 }),
 'csp.verify': v => assert.equal(v.verified, true),
 'csp.all-different': v => assert.deepEqual(v.domains, { a: [1, 2], b: [1, 2], c: [3] }),
 'csp.mrv': v => assert.equal(v.chosen, 'b'),
 'math.rational.evaluate': v => assert.equal(v.exact, '19/30'),
 'math.integer.gcd': v => assert.equal(v.gcd, '6'),
 'math.integer.mod-inverse': v => assert.equal(v.inverse, '38'),
 'math.integer.chinese-remainder': v => assert.deepEqual([v.residue, v.modulus], ['23', '105']),
 'math.linear.solve': v => assert.deepEqual(v.particular, ['2', '1']),
 'math.polynomial.evaluate': v => assert.deepEqual([v.value, v.derivative], [21, 13]),
 'math.statistics.describe': v => assert.deepEqual([v.mean, v.variancePopulation, v.varianceSample], [3, 2, 2.5]),
 'math.unit.convert': v => assert.equal(v.value, 1.5),
 'set.operations': v => assert.deepEqual(v.symmetricDifference, ['a', 'c']),
 'relation.transitive-closure': v => assert.ok(v.pairs.some(p => p.from === 'a' && p.to === 'c')),
 'relation.equivalence-classes': v => assert.deepEqual(v.classes, [['a', 'b', 'c'], ['d']]),
 'interval.normalize': v => assert.equal(v.length, 40),
 'interval.intersection': v => assert.deepEqual(v.windows, [{ start: 10, end: 20 }, { start: 40, end: 50 }]),
 'interval.earliest-fit': v => assert.deepEqual([v.start, v.end], [0, 20]),
 'combinatorics.matching': v => assert.equal(v.cardinality, 3),
 'probability.bayes': v => assert.ok(Math.abs(v.posterior.rain - 27 / 41) < 1e-14),
 'probability.entropy': v => assert.equal(v.bits, 1.5),
 'decision.expected-utility': v => assert.equal(v.best, 'umbrella'),
 'decision.pareto': v => assert.deepEqual(v.frontier, ['cheap', 'best']),
 'decision.minimax': v => assert.equal(v.selected, 'safe'),
 'decision.set-cover': v => assert.deepEqual([v.totalCost, v.covered, v.optimality], [3, true, 'not-established']),
 'decision.information-gain': v => assert.deepEqual([v.selected, v.ranked[0].gainBits, v.ranked[1].gainBits], ['check-rain', 1, 0]),
};
test('the reasoning registry has sixty distinct executable contracts and no undeclared dependency', () => {
 assert.equal(reasoningTools.length, 60); assert.equal(new Set(reasoningTools.map(x => x.name)).size, 60); assert.equal(Object.keys(checks).length, 60);
 for (const tool of reasoningTools) { assert.ok(tool.description && tool.semantics && tool.limits); for (const dep of tool.dependencies) assert.ok(reasoningToolByName.has(dep.tool)); }
});
for (const tool of reasoningTools) test('reasoning fixture: ' + tool.name, async () => {
 const input = structuredClone(tool.sample.input), initial = structuredClone(input), calls = [], output = await execute(tool.name, input, calls);
 assert.equal(output.status, 'ok', output.summary); assert.equal(output.complete, true); finiteTree(output); assert.deepEqual(input, initial); assert.equal(calls.at(-1), tool.name); checks[tool.name](output.value);
});

test('Horn closure agrees with all finite Boolean models and keeps hypotheses out of facts', async () => {
 const data = { facts: ['a'], rules: [{ id: 'ab', when: ['a'], then: 'b' }, { id: 'bc', when: ['b'], then: 'c' }, { id: 'xy', when: ['x'], then: 'y' }, { id: 'yx', when: ['y'], then: 'x' }], query: 'c' };
 const run = await execute('logic.horn.forward', data), names = ['a', 'b', 'c', 'x', 'y'], models = [];
 for (let mask = 0; mask < 32; mask++) { const truth = new Set(names.filter((_, i) => mask & (1 << i))); if (data.facts.every(x => truth.has(x)) && data.rules.every(r => !r.when.every(x => truth.has(x)) || truth.has(r.then))) models.push(truth); }
 assert.deepEqual(run.value.closure, names.filter(name => models.every(model => model.has(name))));
 const proof = await execute('logic.horn.explain', data); assert.deepEqual(proof.value.proof.map(p => p.literal), ['a', 'b', 'c']);
 const verification = await execute('logic.horn.verify-proof', { ...data, proof: proof.value.proof }); assert.equal(verification.value.verified, true);
 const forged = await execute('logic.horn.verify-proof', { ...data, proof: [{ literal: 'c', rule: 'bc', parents: ['b'] }] }); assert.equal(forged.value.verified, false);
 const unsupported = await execute('logic.horn.backchain', { ...data, query: 'x' }); assert.equal(unsupported.value.supported, false);
});

test('contradictions are explicit, and exhausted deduction is partial rather than false', async () => {
 const input = { facts: ['p', '~p'], rules: [], query: 'q' }, consistency = await execute('logic.horn.consistency', input); assert.equal(consistency.value.consistent, false); assert.deepEqual(consistency.value.conflicts, [{ positive: 'p', negative: '~p' }]);
 const bounded = await execute('logic.horn.forward', { ...reasoningToolByName.get('logic.horn.forward').sample.input, maxWork: 1 }); assert.equal(bounded.status, 'partial'); assert.equal(bounded.complete, false); assert.deepEqual(bounded.value.closure, ['sensor']);
});

test('propositional countermodels, vacuous entailment and budget status are distinct', async () => {
 const a = { op: 'atom', name: 'a' }, b = { op: 'atom', name: 'b' }, notA = { op: 'not', args: [a] };
 const falseClaim = await execute('logic.proposition.entails', { premises: [a], conclusion: b }); assert.equal(falseClaim.value.entailed, false); assert.deepEqual(falseClaim.value.countermodel, { a: true, b: false });
 const vacuous = await execute('logic.proposition.entails', { premises: [a, notA], conclusion: b }); assert.equal(vacuous.value.entailed, true);
 const partial = await execute('logic.proposition.satisfy', { formula: { op: 'and', args: [a, b] }, maxWork: 1 }); assert.equal(partial.status, 'partial'); assert.equal(partial.value.satisfiable, 'unknown');
 const units = await execute('logic.cnf.unit-propagate', { cnf: { clauses: [['a'], ['~a']] } }); assert.equal(units.value.consistent, false);
 const undecided = await execute('logic.cnf.unit-propagate', { cnf: { clauses: [['a', 'b'], ['~a', '~b']] } }); assert.equal(undecided.value.consistent, true); assert.equal(undecided.value.satisfied, false);
});

test('abduction enumerates local hypotheses, minimizes subsets and does not assert assumed causes', async () => {
 const input = { facts: [], rules: [{ id: 'ax', when: ['a'], then: 'x' }, { id: 'bx', when: ['b'], then: 'x' }, { id: 'cy', when: ['c'], then: 'y' }], observations: ['x', 'y'], candidates: ['a', 'b', 'c'] };
 const run = await execute('logic.abduction.minimal', input); assert.equal(run.epistemic, 'hypothesis'); assert.deepEqual(run.value.explanations.map(e => e.assumptions), [['a', 'c'], ['b', 'c']]); assert.deepEqual(input.facts, []);
 const insufficient = await execute('logic.abduction.check', { ...input, assumptions: ['a'] }); assert.equal(insufficient.value.sufficient, false);
 const conflicting = await execute('logic.abduction.check', { ...input, facts: ['~a'], assumptions: ['a', 'c'] }); assert.equal(conflicting.value.consistent, false);
 const bounded = await execute('logic.abduction.enumerate', { ...input, maxWork: 2 }); assert.equal(bounded.status, 'partial'); assert.equal(bounded.complete, false);
});

test('inductive predictions retain hypothesis status and inconsistent training does not become certainty', async () => {
 const input = { examples: [{ id: 'p', features: { color: 'red' }, label: true }, { id: 'n', features: { color: 'red' }, label: false }], features: { color: 'red' } };
 const learned = await execute('induction.conjunction.learn', input); assert.equal(learned.value.consistent, false); assert.equal(learned.epistemic, 'hypothesis');
 const prediction = await execute('induction.conjunction.predict', input); assert.equal(prediction.value.prediction, 'unknown');
 const missing = await execute('induction.conjunction.predict', { ...reasoningToolByName.get('induction.conjunction.predict').sample.input, features: {} }); assert.equal(missing.value.prediction, 'unknown');
 const sequence = await execute('induction.sequence.fit', { values: [2, 4, 8, 16] }); assert.equal(sequence.epistemic, 'hypothesis'); assert.equal(sequence.value.candidates[0].next, 32);
});

let seed = 717;
function random(n) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 8) % n; }
function refReach(graph, source, removed) {
 const found = new Set(source === removed ? [] : [source]); let changed = true;
 while (changed) { changed = false; for (const edge of graph.edges) { if (edge.from === removed || edge.to === removed) continue; if (found.has(edge.from) && !found.has(edge.to)) { found.add(edge.to); changed = true; } if (!graph.directed && found.has(edge.to) && !found.has(edge.from)) { found.add(edge.from); changed = true; } } }
 return found;
}
function componentCount(graph, removed) { let count = 0; const remaining = new Set(graph.nodes.filter(n => n !== removed)); while (remaining.size) { count++; for (const node of refReach(graph, [...remaining][0], removed)) remaining.delete(node); } return count; }
test('random graph results agree with independent relaxation, reachability and removal oracles', async () => {
 for (let trial = 0; trial < 20; trial++) {
  const nodes = ['a', 'b', 'c', 'd', 'e'], edges = []; for (const from of nodes) for (const to of nodes) if (from !== to && random(4) === 0) edges.push({ from, to, weight: random(8) }); const graph = { nodes, edges, directed: true };
  const distance = Object.fromEntries(nodes.map(n => [n, n === 'a' ? 0 : Infinity])); for (let i = 0; i < nodes.length - 1; i++) for (const edge of edges) distance[edge.to] = Math.min(distance[edge.to], distance[edge.from] + edge.weight);
  const shortest = await execute('graph.shortest-path', { graph, source: 'a', target: 'e' }); if (distance.e === Infinity) assert.equal(shortest.status, 'not-found'); else assert.equal(shortest.value.cost, distance.e);
  const components = (await execute('graph.strong-components', { graph })).value.components; for (const a of nodes) for (const b of nodes) assert.equal(components.some(c => c.includes(a) && c.includes(b)), refReach(graph, a).has(b) && refReach(graph, b).has(a));
  const undirected = { ...graph, directed: false }, base = componentCount(undirected), expected = nodes.filter(n => componentCount(undirected, n) > base), actual = await execute('graph.articulation', { graph: undirected }); assert.deepEqual(actual.value.articulation, expected);
 }
});

test('graph constraints reject impossible paths, cycles, negative Dijkstra weights and premature optimality', async () => {
 const graph = { nodes: ['a', 'b', 'c'], directed: true, edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'b', to: 'c' }] };
 assert.equal((await execute('graph.topological', { graph })).value.acyclic, false);
 assert.equal((await execute('graph.critical-path', { graph, durations: { a: 1, b: 1, c: 1 } })).status, 'not-found');
 assert.equal((await execute('graph.path.verify', { graph, path: ['c', 'a'] })).value.verified, false);
 assert.equal((await execute('graph.shortest-path', { graph: { ...graph, edges: [{ from: 'a', to: 'b', weight: -1 }] }, source: 'a', target: 'b' })).status, 'invalid');
 assert.equal((await execute('graph.shortest-path', { graph, source: 'a', target: 'c', maxWork: 1 })).status, 'partial');
 assert.equal((await execute('graph.bipartite', { graph: { nodes: ['a'], edges: [{ from: 'a', to: 'a' }], directed: false } })).value.bipartite, false);
});

function combinations(values, size) { const rows = []; function visit(at, selected) { if (selected.length === size) { rows.push(selected); return; } for (let i = at; i < values.length; i++) visit(i + 1, [...selected, values[i]]); } visit(0, []); return rows; }
test('minimum spanning weights agree with exhaustive tree subsets on unseen small graphs', async () => {
 for (let trial = 0; trial < 12; trial++) {
  const nodes = ['a', 'b', 'c', 'd'], edges = []; for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) edges.push({ from: nodes[i], to: nodes[j], weight: random(12) - 3 });
  const weights = combinations(edges, nodes.length - 1).filter(selected => componentCount({ nodes, edges: selected, directed: false }) === 1).map(selected => selected.reduce((sum, e) => sum + e.weight, 0));
  const result = await execute('graph.minimum-spanning', { graph: { nodes, edges, directed: false } }); assert.equal(result.value.cost, Math.min(...weights));
 }
});

function cartesian(domains) { const pairs = Object.entries(domains), rows = []; function visit(i, row) { if (i === pairs.length) { rows.push(row); return; } const [name, values] = pairs[i]; for (const value of values) visit(i + 1, { ...row, [name]: value }); } visit(0, {}); return rows; }
function refConstraint(c, a) { if (c.operator === 'ne') return a[c.left] !== a[c.right]; if (c.operator === 'eq') return a[c.left] === a[c.right]; if (c.operator === 'lt') return a[c.left] < a[c.right]; if (c.operator === 'le') return a[c.left] <= a[c.right]; return c.pairs.some(([x, y]) => a[c.left] === x && a[c.right] === y); }
test('CSP propagation and search preserve the independently enumerated solution set', async () => {
 for (let trial = 0; trial < 20; trial++) {
  const domains = { a: [1, 2, 3], b: [1, 2, 3], c: [1, 2, 3] }, variables = Object.keys(domains), constraints = [];
  for (let i = 0; i < 4; i++) { let a = random(3), b = random(3); if (a === b) b = (a + 1) % 3; constraints.push({ id: 'c' + i, left: variables[a], right: variables[b], operator: ['ne', 'eq', 'lt', 'le'][random(4)] }); }
  const problem = { domains, constraints }, solutions = cartesian(domains).filter(row => constraints.every(c => refConstraint(c, row))), propagated = await execute('csp.ac3', { problem });
  for (const solution of solutions) for (const [key, value] of Object.entries(solution)) assert.ok(propagated.value.domains[key].includes(value));
  const solved = await execute('csp.solve', { problem }); assert.equal(solved.status, 'ok'); assert.equal(solved.value.satisfiable, solutions.length > 0); if (solutions.length) assert.ok(solutions.some(row => Object.keys(domains).every(key => row[key] === solved.value.assignment[key])));
 }
 const multi = { domains: { x: [1, 2], y: [1, 2] }, constraints: [{ id: 'less', left: 'x', right: 'y', operator: 'lt' }, { id: 'equal', left: 'x', right: 'y', operator: 'eq' }] };
 const propagated = await execute('csp.ac3', { problem: multi }); assert.equal(propagated.value.consistent, false);
});

test('all-different filtering exactly preserves values supported by an injective assignment', async () => {
 for (let trial = 0; trial < 20; trial++) {
  const domains = Object.fromEntries(['a', 'b', 'c'].map(name => [name, [1, 2, 3, 4].filter(() => random(3) > 0)])), solutions = cartesian(domains).filter(row => new Set(Object.values(row)).size === 3), run = await execute('csp.all-different', { domains });
  assert.equal(run.status, 'ok'); assert.equal(run.value.feasible, solutions.length > 0);
  if (solutions.length) for (const name of Object.keys(domains)) assert.deepEqual(run.value.domains[name], domains[name].filter(value => solutions.some(row => row[name] === value)));
 }
});

test('CSP verification rejects extra variables and truncated search keeps its uncertainty', async () => {
 const input = reasoningToolByName.get('csp.verify').sample.input; assert.equal((await execute('csp.verify', { ...input, assignment: { ...input.assignment, z: 4 } })).value.verified, false);
 const normalized = await execute('csp.ac3', input), run = await reasoningToolByName.get('csp.solve').run({ ...input, maxWork: 1 }, { evidence: { pruned: normalized.value } }); assert.equal(run.status, 'partial'); assert.equal(run.value.satisfiable, 'unknown');
});

test('exact arithmetic checks certificates, inconsistent congruences and forbidden expressions', async () => {
 for (const [a, b] of [[0, 0], [-84, 30], [999999937, 2345]]) { const v = (await execute('math.integer.gcd', { a, b })).value; assert.equal(BigInt(a) * BigInt(v.x) + BigInt(b) * BigInt(v.y), BigInt(v.gcd)); }
 const inverse = await execute('math.integer.mod-inverse', { a: 12, modulus: 18 }); assert.equal(inverse.value.exists, false);
 const crt = await execute('math.integer.chinese-remainder', { residues: [2, 5], moduli: [6, 9] }); assert.equal(crt.value.consistent, true); assert.equal(BigInt(crt.value.residue) % 6n, 2n); assert.equal(BigInt(crt.value.residue) % 9n, 5n);
 const inconsistent = await execute('math.integer.chinese-remainder', { residues: [1, 2], moduli: [4, 6] }); assert.equal(inconsistent.value.consistent, false);
 for (const expression of [{ op: 'divide', args: [{ value: 1 }, { value: 0 }] }, { op: 'power', args: [{ value: 0 }, { value: 0 }] }, { op: 'eval', args: [{ value: 1 }] }]) assert.equal((await execute('math.rational.evaluate', { expression })).status, 'invalid');
});

function fractionNumber(text) { const [a, b = '1'] = text.split('/'); return Number(a) / Number(b); }
test('linear solution certificates satisfy original equations and nullspace equations', async () => {
 const system = { rows: [[1, 2, 3], [2, 4, 6]], right: [7, 14] }, run = await execute('math.linear.solve', { system }); assert.equal(run.value.unique, false);
 const vector = run.value.particular.map(fractionNumber); system.rows.forEach((row, i) => assert.ok(Math.abs(row.reduce((sum, x, j) => sum + x * vector[j], 0) - system.right[i]) < 1e-12));
 for (const basis of run.value.nullspaceBasis.map(row => row.map(fractionNumber))) system.rows.forEach(row => assert.ok(Math.abs(row.reduce((sum, x, j) => sum + x * basis[j], 0)) < 1e-12));
 const bad = await execute('math.linear.solve', { system: { rows: [[1, 2], [2, 4]], right: [3, 7] } }); assert.equal(bad.value.consistent, false);
});

test('interval normalization and earliest fit agree with an independent integer-grid oracle', async () => {
 for (let trial = 0; trial < 30; trial++) {
  const windows = Array.from({ length: 5 }, () => { const start = random(20) - 10; return { start, end: start + random(8) }; }), duration = random(5) + 1, run = await execute('interval.earliest-fit', { windows, duration });
  let expected = null; for (let start = -10; start <= 26; start++) { if (Array.from({ length: duration }, (_, i) => start + i).every(minute => windows.some(w => w.start <= minute && w.end >= minute + 1))) { expected = start; break; } }
  if (expected === null) assert.equal(run.status, 'not-found'); else assert.equal(run.value.start, expected);
 }
});

test('bipartite matching agrees with exhaustive injective assignments and returns valid partial matchings', async () => {
 for (let trial = 0; trial < 20; trial++) {
  const left = ['a', 'b', 'c'], right = ['x', 'y', 'z'], edges = []; for (const a of left) for (const b of right) if (random(3) > 0) edges.push({ left: a, right: b });
  let maximum = 0; for (const assignment of cartesian(Object.fromEntries(left.map(x => [x, ['', ...right]])))) { const values = Object.values(assignment).filter(Boolean); if (uniqueCount(values) !== values.length || !left.every(a => !assignment[a] || edges.some(e => e.left === a && e.right === assignment[a]))) continue; maximum = Math.max(maximum, values.length); }
  const run = await execute('combinatorics.matching', { left, right, edges }); assert.equal(run.value.cardinality, maximum);
  const cut = await execute('combinatorics.matching', { left, right, edges, maxWork: 1 }); assert.equal(uniqueCount(cut.value.matching.map(e => e.left)), cut.value.matching.length); assert.equal(uniqueCount(cut.value.matching.map(e => e.right)), cut.value.matching.length);
 }
});
function uniqueCount(values) { return new Set(values).size; }

test('probability and decision tools respect declared models and retain recommendation status', async () => {
 const impossible = await execute('probability.bayes', { prior: { a: 0.5, b: 0.5 }, likelihood: { a: 0, b: 0 } }); assert.equal(impossible.status, 'invalid');
 const entropy = await execute('probability.entropy', { probabilities: [1, 0] }); assert.equal(entropy.value.bits, 0);
 const utility = await execute('decision.expected-utility', reasoningToolByName.get('decision.expected-utility').sample.input); assert.equal(utility.epistemic, 'candidate');
 const impossibleCover = await execute('decision.set-cover', { universe: ['a', 'b'], sets: [{ id: 'a', cost: 0, elements: ['a'] }] }); assert.equal(impossibleCover.status, 'not-found'); assert.deepEqual(impossibleCover.value.uncovered, ['b']);
 const invalidObservation = await execute('decision.information-gain', { prior: { a: 1 }, tests: [{ name: 'bad', likelihoods: { yes: { a: 0.2 }, no: { a: 0.2 } } }] }); assert.equal(invalidObservation.status, 'invalid');
});

test('all tools reject invalid common budgets and finite data carriers without mutating inputs', async () => {
 for (const tool of reasoningTools) { const result = await tool.run({ ...tool.sample.input, maxWork: -1 }); assert.equal(result.status, 'invalid', tool.name); assert.equal(result.complete, false); }
 const cyclic = {}; cyclic.self = cyclic; assert.equal(reasoningToolByName.get('set.operations').run(cyclic).status, 'invalid');
 assert.equal((await execute('math.unit.convert', { value: 1, from: 'm', to: 's', units: [{ name: 'm', dimension: 'length', scale: 1 }, { name: 's', dimension: 'time', scale: 1 }] })).status, 'invalid');
});
