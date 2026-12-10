import { define, field, result, partial, requireValue as need, isRecord, strings, unique, atom, complement, budget, dependency, finiteTree } from './reasoning-common.mjs';

export function normalizeHorn(input) {
 const facts = unique(strings(input.facts ?? [], 'facts').map(atom));
 need(Array.isArray(input.rules) && input.rules.length <= 2000, 'rules must contain at most 2000 ground Horn rules');
 const ids = new Set(), rules = input.rules.map((r, index) => {
  need(isRecord(r), 'Each rule must be a record'); const id = r.id ?? 'r' + index;
  need(typeof id === 'string' && id.length > 0 && !ids.has(id), 'Rule IDs must be unique nonempty strings'); ids.add(id);
  return { id, when: unique(strings(r.when, 'rule.when', 128).map(atom)), then: atom(r.then) };
 });
 return { facts: facts.sort(), rules, query: input.query === undefined ? '' : atom(input.query) };
}
export function hornClosure(data, limit = 10000) {
 const known = new Set(data.facts), proof = data.facts.map(literal => ({ literal, source: 'fact', rule: '', parents: [] }));
 const work = budget({ maxWork: limit }); let changed = true;
 while (changed) {
  changed = false;
  for (const rule of data.rules) {
   if (!work.take(1 + rule.when.length)) return { closure: [...known].sort(), proof, work: work.work, exhausted: true };
   if (!known.has(rule.then) && rule.when.every(x => known.has(x))) { known.add(rule.then); proof.push({ literal: rule.then, source: 'rule', rule: rule.id, parents: [...rule.when] }); changed = true; }
  }
 }
 return { closure: [...known].sort(), proof, work: work.work, exhausted: false };
}
const hornInput = { facts: ['sensor'], rules: [{ id: 'r1', when: ['sensor'], then: 'warm' }, { id: 'r2', when: ['warm'], then: 'alert' }], query: 'alert' };
const hornFields = [field('facts', 'Strings', false), field('rules', 'Records'), field('query', 'string', false)];
const normalized = [{ tool: 'logic.horn.normalize', as: 'normalized' }];
const forwarded = [{ tool: 'logic.horn.forward', as: 'deduction' }];

function validateFormula(formula) {
 finiteTree(formula, 32, 4096); const names = new Set();
 function visit(f) {
  need(isRecord(f) && typeof f.op === 'string', 'A formula must be a record with op');
  if (f.op === 'atom') { atom(f.name); need(!f.name.startsWith('~'), 'Negation uses op=not'); names.add(f.name); return; }
  if (f.op === 'true' || f.op === 'false') return;
  need(['not', 'and', 'or', 'implies', 'iff', 'xor'].includes(f.op), 'Unknown propositional operator');
  need(Array.isArray(f.args), 'Operator arguments must be a list');
  if (f.op === 'not') need(f.args.length === 1, 'not requires one argument');
  else if (['implies', 'iff', 'xor'].includes(f.op)) need(f.args.length === 2, f.op + ' requires two arguments');
  else need(f.args.length <= 128, 'An n-ary formula has too many arguments');
  f.args.forEach(visit);
 }
 visit(formula); return names;
}
export function evaluateFormula(f, assignment) {
 switch (f.op) {
  case 'atom': need(Object.hasOwn(assignment, f.name) && typeof assignment[f.name] === 'boolean', 'An assignment must give every atom a Boolean value'); return assignment[f.name];
  case 'true': return true;
  case 'false': return false;
  case 'not': return !evaluateFormula(f.args[0], assignment);
  case 'and': return f.args.every(x => evaluateFormula(x, assignment));
  case 'or': return f.args.some(x => evaluateFormula(x, assignment));
  case 'implies': return !evaluateFormula(f.args[0], assignment) || evaluateFormula(f.args[1], assignment);
  case 'iff': return evaluateFormula(f.args[0], assignment) === evaluateFormula(f.args[1], assignment);
  case 'xor': return evaluateFormula(f.args[0], assignment) !== evaluateFormula(f.args[1], assignment);
  default: throw new TypeError('Unknown formula operator');
 }
}
function truthSearch(formulas, input, predicate) {
 const names = unique(formulas.flatMap(f => [...validateFormula(f)])).sort(); need(names.length <= 20, 'Truth-table tools allow at most 20 atoms');
 const work = budget(input), total = 2 ** names.length;
 for (let mask = 0; mask < total; mask++) {
  if (!work.take(formulas.length || 1)) return { complete: false, assignment: null, examined: mask, total };
  const assignment = Object.fromEntries(names.map((name, i) => [name, Boolean(Math.floor(mask / 2 ** i) % 2)]));
  if (predicate(formulas.map(f => evaluateFormula(f, assignment)))) return { complete: true, assignment, examined: mask + 1, total };
 }
 return { complete: true, assignment: null, examined: total, total };
}
const A = { op: 'atom', name: 'a' }, B = { op: 'atom', name: 'b' };
function modelResult(found, property, successMessage, falseMessage) {
 const value = { [property]: found.assignment !== null, witness: found.assignment ?? {}, examined: found.examined, totalAssignments: found.total };
 if (!found.complete) { value[property] = 'unknown'; return partial(value, 'The truth-table budget was exhausted; the answer is unknown.'); }
 return result(value, found.assignment ? successMessage : falseMessage);
}
function abductionInput(input) {
 const normalized = normalizeHorn(input), observations = unique(strings(input.observations, 'observations', 32).map(atom)), candidates = unique(strings(input.candidates, 'candidates', 18).map(atom));
 need(candidates.length <= 18, 'At most 18 abducible literals are permitted');
 return { ...normalized, observations, candidates };
}
function conflictPairs(closure) { const set = new Set(closure); return closure.filter(x => !x.startsWith('~') && set.has(complement(x))).map(literal => ({ positive: literal, negative: complement(literal) })); }
const abductiveInput = { facts: [], rules: [{ id: 'rain-wet', when: ['rain'], then: 'wet' }, { id: 'sprinkler-wet', when: ['sprinkler'], then: 'wet' }], observations: ['wet'], candidates: ['rain', 'sprinkler'], costs: { rain: 2, sprinkler: 1 } };
const abductionFields = [...hornFields.filter(f => f.name !== 'query'), field('observations', 'Strings'), field('candidates', 'Strings'), field('maxExplanations', 'integer', false)];
const abductionEnums = [{ tool: 'logic.abduction.enumerate', as: 'explanations' }];
const minimalDep = [{ tool: 'logic.abduction.minimal', as: 'minimal' }];

export const logicTools = [
 define('logic.horn.normalize', 'deduction', 'Normalize finite ground Horn facts and rules, retaining explicit negative literals.', hornFields, input => {
  const data = normalizeHorn(input); return result(data, 'The ground Horn problem contains ' + data.facts.length + ' facts and ' + data.rules.length + ' rules.');
 }, hornInput),
 define('logic.horn.forward', 'deduction', 'Compute the least Horn closure with explicit derivation support.', hornFields, (input, context) => {
  const data = dependency(context, 'normalized'), closure = hornClosure(data, budget(input).limit), value = { ...closure, query: data.query, entailed: data.query ? closure.closure.includes(data.query) ? true : closure.exhausted ? 'unknown' : false : false };
  return closure.exhausted ? partial(value, 'The Horn closure is partial; ' + closure.closure.length + ' literals are already supported.', closure.proof) : result(value, data.query ? (value.entailed ? 'The query follows from the supplied facts and rules.' : 'The query is not derivable in this complete ground Horn closure.') : 'The finite Horn closure is complete.', { evidence: closure.proof });
 }, hornInput, { dependencies: normalized, limits: 'Ground finite Horn rules; explicit ~p is separate from p. maxWork counts rule scans and premise inspections. No negation as failure.' }),
 define('logic.horn.explain', 'deduction', 'Extract only the derivation ancestors supporting the requested Horn conclusion.', hornFields, (_input, context) => {
  const data = dependency(context, 'deduction'); need(typeof data.query === 'string' && data.query.length, 'An explanation needs query');
  if (!data.closure.includes(data.query)) return result({ query: data.query, supported: false, proof: [] }, 'The query has no derivation in the supplied closure.', { status: 'not-found' });
  const byLiteral = new Map(data.proof.map(p => [p.literal, p])), used = new Set(), proof = [];
  function visit(literal) { if (used.has(literal)) return; used.add(literal); const row = byLiteral.get(literal); need(row, 'A supported literal lacks its proof'); row.parents.forEach(visit); proof.push(row); }
  visit(data.query); return result({ query: data.query, supported: true, proof }, 'The query ' + data.query + ' is supported by ' + proof.length + ' proof steps.', { evidence: proof });
 }, hornInput, { dependencies: forwarded }),
 define('logic.horn.consistency', 'deduction', 'Find explicit positive/negative contradictions in a completed Horn closure.', hornFields, (_input, context) => {
  const data = dependency(context, 'deduction'), conflicts = conflictPairs(data.closure); return result({ consistent: conflicts.length === 0, conflicts }, conflicts.length ? 'The closure contains ' + conflicts.length + ' explicit contradictions.' : 'No literal and its explicit negation coexist in this closure.', { evidence: conflicts });
 }, hornInput, { dependencies: forwarded }),
 define('logic.horn.backchain', 'deduction', 'Regress a query through ground Horn rules and report a proof or missing leaves.', hornFields, (input, context) => {
  const data = dependency(context, 'normalized'); need(data.query, 'Backchaining needs query'); const facts = new Set(data.facts), work = budget(input), missing = new Set(); let cut = false;
  function visit(goal, active) {
   if (!work.take()) { cut = true; return null; } if (facts.has(goal)) return [{ literal: goal, rule: '', parents: [] }];
   if (active.has(goal)) return null; const next = new Set(active).add(goal), providers = data.rules.filter(r => r.then === goal);
   if (!providers.length) missing.add(goal);
   for (const rule of providers) { const children = []; let success = true; for (const premise of rule.when) { const proof = visit(premise, next); if (!proof) { success = false; break; } children.push(...proof); } if (success) return [...children, { literal: goal, rule: rule.id, parents: rule.when }]; }
   return null;
  }
  const proof = visit(data.query, new Set()), value = { supported: proof ? true : cut ? 'unknown' : false, query: data.query, proof: proof ?? [], missing: [...missing], work: work.work };
  return cut && !proof ? partial(value, 'Backward proof search reached its work budget.') : result(value, proof ? 'A backward proof supports the query.' : 'No proof was found in this finite ground rule system.', { evidence: proof ?? [] });
 }, hornInput, { dependencies: normalized }),
 define('logic.horn.verify-proof', 'verification', 'Verify an ordered proof against exact input facts and rule IDs.', [...hornFields, field('proof', 'Records')], input => {
  const data = normalizeHorn(input), known = new Set(data.facts), rules = new Map(data.rules.map(r => [r.id, r])), work = budget(input); need(Array.isArray(input.proof) && input.proof.length <= 10000, 'proof must be a bounded list');
  for (let index = 0; index < input.proof.length; index++) {
   if (!work.take()) return partial({ verified: false, checked: index }, 'The proof check is incomplete.');
   const step = input.proof[index]; need(isRecord(step), 'Each proof step must be a record'); atom(step.literal);
   if (!step.rule) { if (!data.facts.includes(step.literal)) return result({ verified: false, failedStep: index, reason: 'not-an-input-fact' }, 'The proof cites a literal that is not an input fact.'); }
   else { const rule = rules.get(step.rule); if (!rule || rule.then !== step.literal || !rule.when.every(x => known.has(x)) || !Array.isArray(step.parents) || [...step.parents].sort().join('\0') !== [...rule.when].sort().join('\0')) return result({ verified: false, failedStep: index, reason: 'invalid-rule-application' }, 'A proof step does not match an applicable input rule.'); }
   known.add(step.literal);
  }
  const verified = !data.query || known.has(data.query); return result({ verified, checked: input.proof.length, query: data.query }, verified ? 'Every proof step is valid and the query is established.' : 'The steps are valid but do not establish the query.');
 }, { ...hornInput, proof: [{ literal: 'warm', rule: 'r1', parents: ['sensor'] }, { literal: 'alert', rule: 'r2', parents: ['warm'] }] }),

 define('logic.proposition.evaluate', 'propositional', 'Evaluate a finite Boolean formula under a total assignment.', [field('formula', 'Record'), field('assignment', 'Record')], input => {
  const names = validateFormula(input.formula); need(isRecord(input.assignment), 'assignment must be a record'); for (const name of names) need(typeof input.assignment[name] === 'boolean', 'Every atom needs a Boolean assignment');
  return result({ truth: evaluateFormula(input.formula, input.assignment), atoms: [...names].sort() }, 'The formula has been evaluated under the supplied assignment.');
 }, { formula: { op: 'implies', args: [A, B] }, assignment: { a: true, b: false } }),
 define('logic.proposition.satisfy', 'propositional', 'Find a model of a finite Boolean formula or exhaust its assignments.', [field('formula', 'Record')], input => modelResult(truthSearch([input.formula], input, ([truth]) => truth), 'satisfiable', 'A satisfying assignment was found.', 'No satisfying assignment exists for the enumerated finite formula.'), { formula: { op: 'and', args: [A, { op: 'not', args: [B] }] } }),
 define('logic.proposition.entails', 'propositional', 'Test finite propositional entailment by searching for a countermodel.', [field('premises', 'Records'), field('conclusion', 'Record')], input => {
  need(Array.isArray(input.premises) && input.premises.length <= 64, 'At most 64 premises are allowed'); const found = truthSearch([...input.premises, input.conclusion], input, values => values.slice(0, -1).every(Boolean) && !values.at(-1));
  const value = { entailed: found.complete ? !found.assignment : 'unknown', countermodel: found.assignment ?? {}, examined: found.examined };
  return found.complete ? result(value, found.assignment ? 'The premises do not entail the conclusion; a countermodel is supplied.' : 'Every model of the premises satisfies the conclusion.') : partial(value, 'Entailment is unresolved because the assignment budget was reached.');
 }, { premises: [A, { op: 'implies', args: [A, B] }], conclusion: B }),
 define('logic.proposition.equivalent', 'propositional', 'Compare two formulas over all their shared finite assignments.', [field('left', 'Record'), field('right', 'Record')], input => {
  const found = truthSearch([input.left, input.right], input, ([a, b]) => a !== b), value = { equivalent: found.complete ? !found.assignment : 'unknown', countermodel: found.assignment ?? {}, examined: found.examined };
  return found.complete ? result(value, found.assignment ? 'The formulas differ on the supplied countermodel.' : 'The formulas are propositionally equivalent.') : partial(value, 'Equivalence is unresolved within the work budget.');
 }, { left: { op: 'implies', args: [A, B] }, right: { op: 'or', args: [{ op: 'not', args: [A] }, B] } }),
 define('logic.proposition.counterexample', 'propositional', 'Find an assignment falsifying a proposed universal Boolean claim.', [field('formula', 'Record')], input => modelResult(truthSearch([input.formula], input, ([truth]) => !truth), 'hasCounterexample', 'A counterexample falsifies the proposed claim.', 'The finite formula is true under every assignment.'), { formula: { op: 'implies', args: [A, B] } }),
 define('logic.cnf.unit-propagate', 'propositional', 'Propagate unit clauses and detect conflicts without claiming general SAT completeness.', [field('cnf', 'Record')], input => {
  need(isRecord(input.cnf) && Array.isArray(input.cnf.clauses) && input.cnf.clauses.length <= 2000, 'cnf.clauses must be a bounded list'); let clauses = input.cnf.clauses.map(c => unique(strings(c, 'clause', 128).map(atom))).filter(c => !c.some(l => c.includes(complement(l))));
  const assigned = new Set(), proof = [], work = budget(input);
  while (true) {
   if (clauses.some(c => !c.length)) return result({ consistent: false, assigned: [...assigned], residual: clauses, proof }, 'Unit propagation derived the empty clause.', { evidence: proof });
   const unit = clauses.find(c => c.length === 1); if (!unit) break;
   if (!work.take(1 + clauses.length)) return partial({ consistent: 'unknown', assigned: [...assigned], residual: clauses, proof }, 'Unit propagation stopped at its work budget.', proof);
   const literal = unit[0]; assigned.add(literal); proof.push({ literal, justification: 'unit-clause' }); clauses = clauses.filter(c => !c.includes(literal)).map(c => c.filter(l => l !== complement(literal)));
  }
  return result({ consistent: true, satisfied: !clauses.length, assigned: [...assigned], residual: clauses, proof }, clauses.length ? 'No unit clause remains; general satisfiability is still undecided.' : 'The propagated assignment satisfies every clause.', { evidence: proof });
 }, { cnf: { clauses: [['a'], ['~a', 'b'], ['~b', 'c']] } }),

 define('logic.abduction.enumerate', 'abduction', 'Enumerate consistent abducible subsets whose Horn closure explains all observations.', abductionFields, input => {
  const data = abductionInput(input), work = budget(input), explanations = [], total = 2 ** data.candidates.length, maxExplanations = input.maxExplanations ?? 256;
  need(Number.isSafeInteger(maxExplanations) && maxExplanations >= 1 && maxExplanations <= 4096, 'maxExplanations must lie in1..4096');
  for (let mask = 0; mask < total; mask++) {
   if (!work.take()) return partial({ explanations, examined: mask, total, candidates: data.candidates, observations: data.observations }, 'The explanation enumeration is incomplete; returned explanations are candidates.', [], 'hypothesis');
   const assumptions = data.candidates.filter((_, i) => Math.floor(mask / 2 ** i) % 2), closure = hornClosure({ facts: [...data.facts, ...assumptions], rules: data.rules }, Math.max(1, work.limit - work.work));
   if (!work.take(closure.work) || closure.exhausted) return partial({ explanations, examined: mask, total, candidates: data.candidates, observations: data.observations }, 'The abductive proof budget was exhausted.', [], 'hypothesis');
   if (!conflictPairs(closure.closure).length && data.observations.every(x => closure.closure.includes(x))) { if (explanations.length === maxExplanations) return partial({ explanations, examined: mask, total, candidates: data.candidates, observations: data.observations }, 'The explanation-output budget was reached.', [], 'hypothesis'); explanations.push({ assumptions, consequences: closure.closure, proof: closure.proof }); }
  }
  return result({ explanations, examined: total, total, candidates: data.candidates, observations: data.observations }, 'Found ' + explanations.length + ' consistent explanations in the declared hypothesis universe.', { epistemic: 'hypothesis' });
 }, abductiveInput, { semantics: 'An explanation is a consistent set of assumed ground literals sufficient under the rules. Sufficiency does not establish the truth or probability of assumptions.' }),
 define('logic.abduction.minimal', 'abduction', 'Keep subset-minimal explanations after complete finite enumeration.', abductionFields, (input, context) => {
  const data = dependency(context, 'explanations'), minimal = [], work = budget(input);
  for (const a of data.explanations) { let dominated = false; for (const b of data.explanations) { if (!work.take(1 + b.assumptions.length)) return partial({ verifiedMinimal: minimal, observations: data.observations }, 'Subset-minimality checking is incomplete.', [], 'hypothesis'); if (b.assumptions.length < a.assumptions.length && b.assumptions.every(x => a.assumptions.includes(x))) { dominated = true; break; } } if (!dominated) minimal.push(a); }
  return result({ explanations: minimal, observations: data.observations, minimality: 'subset-minimal-within-declared-universe' }, 'There are ' + minimal.length + ' subset-minimal candidate explanations.', { epistemic: 'hypothesis' });
 }, abductiveInput, { dependencies: abductionEnums }),
 define('logic.abduction.discriminate', 'abduction', 'Find unobserved consequences that distinguish minimal hypotheses.', abductionFields, (_input, context) => {
  const data = dependency(context, 'minimal'), values = unique(data.explanations.flatMap(e => e.consequences)).filter(x => !data.observations.includes(x)), n = data.explanations.length;
  const questions = values.map(literal => { const yes = data.explanations.map((e, i) => e.consequences.includes(literal) ? i : -1).filter(i => i >= 0); return { literal, supports: yes, partitionBalance: Math.min(yes.length, n - yes.length) }; }).filter(q => q.supports.length > 0 && q.supports.length < n).sort((a, b) => b.partitionBalance - a.partitionBalance || a.literal.localeCompare(b.literal));
  return result({ questions, hypothesisCount: n }, questions.length ? 'Testing ' + questions[0].literal + ' would distinguish candidate explanations.' : 'No represented consequence distinguishes these hypotheses.', { epistemic: 'candidate' });
 }, abductiveInput, { dependencies: minimalDep, semantics: 'Balanced logical discrimination; no empirical probabilities, observation costs, or diagnostic accuracy are inferred.' }),
 define('logic.abduction.check', 'abduction', 'Verify one proposed explanation for consistency and sufficiency.', [...abductionFields, field('assumptions', 'Strings')], input => {
  const data = abductionInput(input), assumptions = unique(strings(input.assumptions, 'assumptions', 18).map(atom)); need(assumptions.every(x => data.candidates.includes(x)), 'Every assumption must be an allowed abducible');
  const closure = hornClosure({ facts: [...data.facts, ...assumptions], rules: data.rules }, budget(input).limit), conflicts = conflictPairs(closure.closure), explained = data.observations.filter(x => closure.closure.includes(x));
  const value = { assumptions, consistent: conflicts.length ? false : closure.exhausted ? 'unknown' : true, sufficient: conflicts.length ? false : closure.exhausted ? 'unknown' : explained.length === data.observations.length, explained, conflicts, proof: closure.proof };
  return closure.exhausted ? partial(value, 'Explanation verification is incomplete.', closure.proof, 'hypothesis') : result(value, value.sufficient ? 'The proposed assumptions consistently explain every observation.' : 'The proposed explanation is inconsistent or insufficient.', { epistemic: 'hypothesis', evidence: closure.proof });
 }, { ...abductiveInput, assumptions: ['rain'] }),
 define('logic.abduction.rank', 'abduction', 'Rank minimal hypotheses by explicitly supplied additive assumption costs.', [...abductionFields, field('costs', 'Record')], (input, context) => {
  need(isRecord(input.costs), 'costs must be a record'); const data = dependency(context, 'minimal'), ranked = data.explanations.map(e => { let cost = 0; for (const x of e.assumptions) { need(Object.hasOwn(input.costs, x) && Number.isFinite(input.costs[x]) && input.costs[x] >= 0, 'Every used assumption needs a finite nonnegative cost'); cost += input.costs[x]; } need(Number.isFinite(cost), 'Cost overflow'); return { assumptions: e.assumptions, cost }; }).sort((a, b) => a.cost - b.cost || a.assumptions.join().localeCompare(b.assumptions.join()));
  return result({ ranked }, 'Candidate explanations are ordered by the declared costs, not by a learned probability.', { epistemic: 'hypothesis' });
 }, abductiveInput, { dependencies: minimalDep }),
];
