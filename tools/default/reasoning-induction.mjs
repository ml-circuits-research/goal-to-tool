import { define, field, result, partial, requireValue as need, isRecord, numbers, budget } from './reasoning-common.mjs';

function examples(input) {
 need(Array.isArray(input.examples) && input.examples.length > 0 && input.examples.length <= 2000, 'examples must contain 1..2000 labeled records');
 return input.examples.map((row, index) => {
  need(isRecord(row) && isRecord(row.features) && typeof row.label === 'boolean', 'An example needs features and Boolean label');
  need(Object.keys(row.features).length <= 64 && Object.values(row.features).every(v => typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)), 'Features must be finite scalar values');
  return { id: row.id ?? 'e' + index, features: row.features, label: row.label };
 });
}
function matches(features, constraints) { return Object.entries(constraints).every(([key, value]) => Object.hasOwn(features, key) && features[key] === value); }
const sample = { examples: [{ id: 'e1', features: { color: 'red', shape: 'round' }, label: true }, { id: 'e2', features: { color: 'red', shape: 'square' }, label: true }, { id: 'e3', features: { color: 'blue', shape: 'round' }, label: false }], features: { color: 'red', shape: 'triangle' } };

export const inductionTools = [
 define('induction.conjunction.learn', 'induction', 'Learn the most specific equality conjunction shared by all positive examples.', [field('examples', 'Records')], input => {
  const rows = examples(input), positives = rows.filter(e => e.label), work = budget(input); need(positives.length, 'At least one positive example is required');
  let entries = Object.entries(positives[0].features);
  for (const row of positives.slice(1)) { if (!work.take(entries.length + 1)) return partial({ constraints: Object.fromEntries(entries), processedPositives: positives.indexOf(row), hypothesisOnly: true }, 'The inductive fit is incomplete.', [], 'hypothesis'); entries = entries.filter(([key, value]) => Object.hasOwn(row.features, key) && row.features[key] === value); }
  const constraints = Object.fromEntries(entries), counterexamples = rows.filter(e => matches(e.features, constraints) !== e.label).map(e => e.id);
  return result({ constraints, consistent: !counterexamples.length, counterexamples, positives: positives.length, examples: rows.length, hypothesisOnly: true }, counterexamples.length ? 'No equality conjunction in this fragment can accept all positives while rejecting these negatives.' : 'The learned conjunction fits the supplied examples; unseen predictions remain hypotheses.', { epistemic: 'hypothesis', evidence: rows.map(e => ({ example: e.id, label: e.label })) });
 }, sample, { semantics: 'Find-S over finite scalar equality features. No probabilistic calibration or claim of universal generalization. Missing positive fields remove that constraint.' }),
 define('induction.conjunction.predict', 'induction', 'Apply a verified training-fit conjunction to a new feature record.', [field('examples', 'Records'), field('features', 'Record')], (input, context) => {
  const learned = context.evidence.learned; need(isRecord(input.features), 'features must be a record');
  const missing = Object.keys(learned.constraints).filter(k => !Object.hasOwn(input.features, k));
  const prediction = !learned.consistent || missing.length ? 'unknown' : matches(input.features, learned.constraints);
  return result({ prediction, missing, constraints: learned.constraints, hypothesisOnly: true }, prediction === 'unknown' ? 'The available training fit or features do not justify a prediction.' : 'The learned conjunction predicts ' + prediction + '; this is an inductive hypothesis.', { epistemic: 'hypothesis' });
 }, sample, { dependencies: [{ tool: 'induction.conjunction.learn', as: 'learned' }] }),
 define('induction.sequence.fit', 'induction', 'Fit bounded arithmetic, geometric and quadratic sequence hypotheses.', [field('values', 'Numbers'), field('tolerance', 'number', false)], input => {
  const values = numbers(input.values, 'values', 1000); need(values.length >= 4, 'At least four sequence values are required'); const tolerance = input.tolerance ?? 1e-10; need(Number.isFinite(tolerance) && tolerance >= 0 && tolerance <= 0.01, 'tolerance must be in 0..0.01');
  const near = (x, y) => Math.abs(x - y) <= tolerance * Math.max(1, Math.abs(x), Math.abs(y)), candidates = [], differences = values.slice(1).map((v, i) => v - values[i]), work = budget(input);
  if (!work.take(values.length)) return partial({ candidates: [] }, 'The sequence-fit budget was exhausted.', [], 'hypothesis');
  if (differences.every(x => near(x, differences[0]))) candidates.push({ family: 'arithmetic', first: values[0], difference: differences[0], next: values.at(-1) + differences[0] });
  if (values.slice(0, -1).every(v => v !== 0)) { const ratios = values.slice(1).map((v, i) => v / values[i]); if (ratios.every(x => near(x, ratios[0]))) candidates.push({ family: 'geometric', first: values[0], ratio: ratios[0], next: values.at(-1) * ratios[0] }); }
  const second = differences.slice(1).map((v, i) => v - differences[i]);
  if (!near(second[0], 0) && second.every(x => near(x, second[0]))) candidates.push({ family: 'quadratic-finite-difference', first: values[0], firstDifference: differences[0], secondDifference: second[0], next: values.at(-1) + differences.at(-1) + second[0] });
  need(candidates.every(c => Number.isFinite(c.next)), 'Predicted sequence value overflow');
  return result({ candidates, tolerance, observations: values.length }, candidates.length ? 'These finite sequence hypotheses fit the observations; the next value is not logically determined.' : 'No supported family fits the observations within the declared tolerance.', { epistemic: 'hypothesis' });
 }, { values: [1, 4, 9, 16, 25] }),
 define('induction.table.counterexamples', 'induction', 'Find labeled examples that contradict an explicit equality-conjunction hypothesis.', [field('examples', 'Records'), field('constraints', 'Record')], input => {
  const rows = examples(input); need(isRecord(input.constraints), 'constraints must be a record'); const work = budget(input), counterexamples = [];
  for (const row of rows) { if (!work.take()) return partial({ counterexamples, examined: work.work }, 'Counterexample scanning is incomplete.'); const predicted = matches(row.features, input.constraints); if (predicted !== row.label) counterexamples.push({ id: row.id, predicted, actual: row.label, features: row.features }); }
  return result({ counterexamples, examined: rows.length, fits: !counterexamples.length }, counterexamples.length ? 'Found ' + counterexamples.length + ' observed counterexamples.' : 'The hypothesis matches every supplied example.', { evidence: counterexamples });
 }, { ...sample, constraints: { color: 'red', shape: 'round' } }),
 define('induction.rule.score', 'induction', 'Measure precision, recall and confusion counts for an explicit learned conjunction.', [field('examples', 'Records'), field('constraints', 'Record')], input => {
  const rows = examples(input); need(isRecord(input.constraints), 'constraints must be a record'); const work = budget(input), counts = { truePositive: 0, falsePositive: 0, trueNegative: 0, falseNegative: 0 };
  for (const row of rows) { if (!work.take()) return partial({ counts, examined: work.work }, 'Rule scoring is incomplete.', [], 'summary'); const prediction = matches(row.features, input.constraints); counts[prediction ? row.label ? 'truePositive' : 'falsePositive' : row.label ? 'falseNegative' : 'trueNegative']++; }
  const precisionDen = counts.truePositive + counts.falsePositive, recallDen = counts.truePositive + counts.falseNegative;
  return result({ counts, precision: precisionDen ? counts.truePositive / precisionDen : null, recall: recallDen ? counts.truePositive / recallDen : null, accuracy: (counts.truePositive + counts.trueNegative) / rows.length, examples: rows.length }, 'The score describes only the supplied labeled examples.', { epistemic: 'summary' });
 }, { ...sample, constraints: { color: 'red' } }),
];
