import { define, field, result, partial, requireValue as need, isRecord, unique, budget } from './reasoning-common.mjs';
const scalar = x => typeof x === 'string' || typeof x === 'boolean' || Number.isFinite(x);
export function normalizeCsp(problem) {
 need(isRecord(problem) && isRecord(problem.domains), 'problem.domains must be a record'); const entries = Object.entries(problem.domains); need(entries.length > 0 && entries.length <= 24, 'A CSP needs 1..24 variables');
 const domains = Object.fromEntries(entries.map(([name, values]) => { need(name.length > 0 && Array.isArray(values) && values.length <= 64 && values.every(scalar), 'Each finite domain must contain at most 64 scalar values'); return [name, unique(values)]; }));
 need(Array.isArray(problem.constraints) && problem.constraints.length <= 1000, 'constraints must be a bounded list');
 const ids = new Set(), constraints = problem.constraints.map((c, index) => {
  need(isRecord(c) && Object.hasOwn(domains, c.left) && Object.hasOwn(domains, c.right) && c.left !== c.right, 'A binary constraint must name two distinct variables');
  need(['eq', 'ne', 'lt', 'le', 'allowed'].includes(c.operator), 'Unsupported finite-CSP constraint operator');
  if (['lt', 'le'].includes(c.operator)) need([...domains[c.left], ...domains[c.right]].every(Number.isFinite), 'Ordered domains must be numerical');
  const id = c.id ?? 'c' + index; need(typeof id === 'string' && id.length > 0 && !ids.has(id), 'Constraint IDs must be unique nonempty strings'); ids.add(id);
  const row = { id, left: c.left, right: c.right, operator: c.operator };
  if (c.operator === 'allowed') { need(Array.isArray(c.pairs) && c.pairs.length <= 4096 && c.pairs.every(p => Array.isArray(p) && p.length === 2 && p.every(scalar)), 'allowed requires a finite list of scalar pairs'); row.pairs = c.pairs.map(p => [...p]); }
  return row;
 });
 return { domains, constraints };
}
export function constraintHolds(constraint, a, b) {
 switch (constraint.operator) { case 'eq': return a === b; case 'ne': return a !== b; case 'lt': return a < b; case 'le': return a <= b; case 'allowed': return constraint.pairs.some(([x, y]) => a === x && b === y); default: throw new TypeError('Unknown constraint'); }
}
export function propagateArcConsistency(data, work) {
 const domains = Object.fromEntries(Object.entries(data.domains).map(([n, v]) => [n, [...v]])), arcs = data.constraints.flatMap((c, index) => [{ constraint: index, from: c.left, to: c.right, reverse: false }, { constraint: index, from: c.right, to: c.left, reverse: true }]), queue = [...arcs], removals = [];
 for (let at = 0; at < queue.length; at++) {
  const arc = queue[at], constraint = data.constraints[arc.constraint], keep = [];
  for (const a of domains[arc.from]) {
   let supported = false;
   for (const b of domains[arc.to]) { if (!work.take()) return { domains, constraints: data.constraints, removals, consistent: Object.values(domains).some(v => !v.length) ? false : 'unknown', exhausted: true }; if (arc.reverse ? constraintHolds(constraint, b, a) : constraintHolds(constraint, a, b)) { supported = true; break; } }
   if (supported) keep.push(a);
  }
  if (keep.length < domains[arc.from].length) {
   const removed = domains[arc.from].filter(v => !keep.includes(v)); domains[arc.from] = keep; removals.push({ variable: arc.from, values: removed, constraint: constraint.id });
   if (!keep.length) return { domains, constraints: data.constraints, removals, consistent: false, exhausted: false };
   queue.push(...arcs.filter(other => other.to === arc.from && !(other.from === arc.to && other.constraint === arc.constraint)));
  }
 }
 return { domains, constraints: data.constraints, removals, consistent: !Object.values(domains).some(v => !v.length), exhausted: false };
}
const sample = { problem: { domains: { a: [1, 2, 3], b: [1, 2, 3], c: [1, 2, 3] }, constraints: [{ left: 'a', right: 'b', operator: 'lt' }, { left: 'b', right: 'c', operator: 'lt' }] }, assignment: { a: 1, b: 2, c: 3 } };
const fields = [field('problem', 'Record')];
function violations(data, assignment, partialAllowed = false) {
 const issues = [];
 for (const [variable, domain] of Object.entries(data.domains)) { if (!Object.hasOwn(assignment, variable)) { if (!partialAllowed) issues.push({ variable, reason: 'unassigned' }); } else if (!domain.includes(assignment[variable])) issues.push({ variable, reason: 'outside-domain' }); }
 for (const variable of Object.keys(assignment)) if (!Object.hasOwn(data.domains, variable)) issues.push({ variable, reason: 'undeclared-variable' });
 for (const c of data.constraints) if (Object.hasOwn(assignment, c.left) && Object.hasOwn(assignment, c.right) && !constraintHolds(c, assignment[c.left], assignment[c.right])) issues.push({ constraint: c.id, reason: 'constraint-false' });
 return issues;
}
export const cspTools = [
 define('csp.normalize', 'constraint', 'Validate finite domains and explicit binary constraints.', fields, input => { const data = normalizeCsp(input.problem); return result(data, 'The finite CSP has ' + Object.keys(data.domains).length + ' variables and ' + data.constraints.length + ' constraints.'); }, sample),
 define('csp.ac3', 'constraint', 'Enforce arc consistency and retain reasons for removed domain values.', fields, (input, context) => {
  const data = propagateArcConsistency(context.evidence.normalized, budget(input));
  return data.exhausted ? partial(data, 'Arc consistency is partial; the removed values already lack support.', data.removals) : result(data, data.consistent ? 'Arc consistency reached a fixed point; a complete solution may still require search.' : 'An empty domain proves that this finite CSP is unsatisfiable.', { evidence: data.removals });
 }, sample, { dependencies: [{ tool: 'csp.normalize', as: 'normalized' }], limits: 'AC-3 for declared binary constraints. maxWork counts candidate value-pair checks. Arc consistency is not a complete decision method.' }),
 define('csp.solve', 'constraint', 'Find a finite-CSP solution with MRV ordering and bounded backtracking.', fields, (input, context) => {
  const data = context.evidence.pruned, work = budget(input); if (!data.consistent) return result({ satisfiable: false, assignment: {}, searched: 0 }, 'The propagated empty domain establishes unsatisfiability.');
  let cut = false, best = {}; const variables = Object.keys(data.domains);
  function visit(assignment) {
   if (!work.take()) { cut = true; return null; } if (Object.keys(assignment).length > Object.keys(best).length) best = { ...assignment };
   if (Object.keys(assignment).length === variables.length) return assignment;
   const choices = [];
   for (const variable of variables.filter(x => !Object.hasOwn(assignment, x))) {
    const values = [];
    for (const value of data.domains[variable]) { if (!work.take(1 + data.constraints.length)) { cut = true; return null; } if (!violations(data, { ...assignment, [variable]: value }, true).length) values.push(value); }
    choices.push({ variable, values });
   }
   choices.sort((a, b) => a.values.length - b.values.length || a.variable.localeCompare(b.variable));
   for (const value of choices[0].values) { const found = visit({ ...assignment, [choices[0].variable]: value }); if (found) return found; if (cut) return null; } return null;
  }
  const assignment = visit({}), value = { satisfiable: assignment ? true : cut ? 'unknown' : false, assignment: assignment ?? {}, partialAssignment: best, searched: work.work };
  return cut ? partial(value, 'The search budget ended; the partial assignment satisfies currently bound constraints but may have no extension.', [], 'candidate') : result(value, assignment ? 'A complete assignment satisfies all declared constraints.' : 'The finite search exhausted every compatible assignment.');
 }, sample, { dependencies: [{ tool: 'csp.ac3', as: 'pruned' }], semantics: 'The returned partial assignment is a locally consistent search state, not a guaranteed prefix of a solution.' }),
 define('csp.verify', 'verification', 'Check a supplied complete assignment against original domains and constraints.', [...fields, field('assignment', 'Record')], input => {
  const data = normalizeCsp(input.problem); need(isRecord(input.assignment), 'assignment must be a record'); const issues = violations(data, input.assignment); return result({ verified: !issues.length, violations: issues }, issues.length ? 'The assignment violates ' + issues.length + ' declared requirements.' : 'The assignment satisfies every declared domain and constraint.', { evidence: issues });
 }, sample),
 define('csp.all-different', 'constraint', 'Prune all-different domains by testing perfect-matching support for each value.', [field('domains', 'Record')], input => {
  const normalized = normalizeCsp({ domains: input.domains, constraints: [] }), domains = normalized.domains, variables = Object.keys(domains), work = budget(input), removed = []; let cut = false;
  function matching(forcedVariable, forcedValue) {
   const owners = new Map(); if (forcedVariable !== undefined) owners.set(forcedValue, forcedVariable);
   function augment(variable, seen) { for (const value of domains[variable]) { if (!work.take()) { cut = true; return false; } if (seen.has(value) || value === forcedValue && forcedVariable !== undefined) continue; seen.add(value); const prior = owners.get(value); if (prior === undefined || augment(prior, seen)) { owners.set(value, variable); return true; } } return false; }
   for (const variable of variables) if (variable !== forcedVariable && !augment(variable, new Set())) return false; return true;
  }
  const feasible = matching(); if (cut) return partial({ domains, removed }, 'All-different feasibility is unresolved within the work budget.');
  if (!feasible) return result({ feasible: false, domains, removed }, 'No injective assignment exists for the supplied domains.');
  for (const variable of variables) for (const value of [...domains[variable]]) { const supported = matching(variable, value); if (cut) return partial({ domains, removed, feasible: true }, 'All-different filtering is incomplete; removed values are unsupported.', removed); if (!supported) { domains[variable] = domains[variable].filter(x => x !== value); removed.push({ variable, value }); } }
  return result({ feasible: true, domains, removed }, 'Every retained value occurs in at least one injective assignment.', { evidence: removed });
 }, { domains: { a: [1, 2], b: [1, 2], c: [2, 3] } }, { limits: 'At most 24 variables, 64 values per variable. Perfect matching supports all-different only, not other CSP constraints.' }),
 define('csp.mrv', 'heuristic', 'Choose an unresolved variable by minimum remaining values, breaking ties by degree.', [...fields, field('assignment', 'Record', false)], input => {
  const data = normalizeCsp(input.problem), assignment = input.assignment ?? {}; need(isRecord(assignment), 'assignment must be a record'); const bad = violations(data, assignment, true); need(!bad.length, 'The supplied partial assignment violates the CSP');
  const candidates = Object.keys(data.domains).filter(variable => !Object.hasOwn(assignment, variable)).map(variable => ({ variable, values: data.domains[variable].filter(value => !violations(data, { ...assignment, [variable]: value }, true).length), degree: data.constraints.filter(c => c.left === variable || c.right === variable).length }));
  candidates.sort((a, b) => a.values.length - b.values.length || b.degree - a.degree || a.variable.localeCompare(b.variable));
  return result({ chosen: candidates[0]?.variable ?? '', candidates }, candidates.length ? 'Try variable ' + candidates[0].variable + ' next; this is an ordering heuristic.' : 'Every variable is already assigned.', { epistemic: 'candidate' });
 }, { problem: sample.problem, assignment: {} }),
];
