import { define, field, result, partial, requireValue as need, isRecord, numbers, budget, finiteTree } from './reasoning-common.mjs';
const abs = n => n < 0n ? -n : n;
export function gcdBig(a, b) { a = abs(a); b = abs(b); while (b) [a, b] = [b, a % b]; return a; }
function rational(n, d = 1n) { need(d !== 0n, 'A rational denominator cannot be zero'); if (d < 0n) { n = -n; d = -d; } const g = gcdBig(n, d), value = [n / g, d / g]; need(value.every(v => abs(v).toString(2).length <= 4096), 'Exact arithmetic exceeded 4096 bits'); return value; }
export function parseRational(value) {
 if (Number.isSafeInteger(value)) return [BigInt(value), 1n];
 need(typeof value === 'string' && /^-?\d{1,128}(?:\/-?\d{1,128})?$/.test(value), 'An exact rational must be a safe integer or bounded integer/fraction string');
 const [n, d = '1'] = value.split('/'); return rational(BigInt(n), BigInt(d));
}
const add = (a, b) => rational(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
const neg = a => [-a[0], a[1]], sub = (a, b) => add(a, neg(b));
const mul = (a, b) => rational(a[0] * b[0], a[1] * b[1]);
const div = (a, b) => rational(a[0] * b[1], a[1] * b[0]);
const format = a => a[1] === 1n ? String(a[0]) : a[0] + '/' + a[1];
const packed = a => ({ numerator: String(a[0]), denominator: String(a[1]), exact: format(a) });
function integer(value, name) { need(Number.isSafeInteger(value), name + ' must be a safe integer'); return BigInt(value); }
function extended(a, b) { let oldR = a, r = b, oldS = 1n, s = 0n, oldT = 0n, t = 1n; while (r) { const q = oldR / r; [oldR, r] = [r, oldR - q * r]; [oldS, s] = [s, oldS - q * s]; [oldT, t] = [t, oldT - q * t]; } if (oldR < 0n) return [-oldR, -oldS, -oldT]; return [oldR, oldS, oldT]; }
const mod = (a, m) => (a % m + m) % m;

const exactRationalEffect={concept:'rational-evaluation',inputRole:'input',required:true,
 fields:{input:'Record',numerator:'string',denominator:'string',exact:'string'}};
const nativeExactRational=definition=>({...definition,observedFacts:[exactRationalEffect]});

export const mathTools = [
 nativeExactRational(define('math.rational.evaluate', 'exact-math', 'Evaluate an explicit arithmetic expression using bounded exact rational arithmetic.', [field('expression', 'Record')], input => {
  finiteTree(input.expression, 32, 4096); const work = budget(input); let exhausted = false;
  function evaluate(node) {
   need(isRecord(node), 'An expression node must be a record'); if (!work.take()) { exhausted = true; return [0n, 1n]; }
   if (Object.hasOwn(node, 'value')) return parseRational(node.value);
   need(['add', 'subtract', 'multiply', 'divide', 'negate', 'power'].includes(node.op) && Array.isArray(node.args), 'Unsupported arithmetic expression operator');
   need(node.args.length === (node.op === 'negate' ? 1 : 2), 'Wrong arithmetic operator arity'); const a = evaluate(node.args[0]); if (exhausted) return a;
   if (node.op === 'negate') return neg(a); const b = evaluate(node.args[1]); if (exhausted) return b;
   if (node.op === 'add') return add(a, b); if (node.op === 'subtract') return sub(a, b); if (node.op === 'multiply') return mul(a, b); if (node.op === 'divide') return div(a, b);
   need(b[1] === 1n && abs(b[0]) <= 64n, 'A rational exponent must be an integer in -64..64'); need(!(a[0] === 0n && b[0] === 0n), 'Zero to the zero power is not defined by this arithmetic profile'); const exponent = abs(b[0]); return b[0] < 0n ? rational(a[1] ** exponent, a[0] ** exponent) : rational(a[0] ** exponent, a[1] ** exponent);
  }
  const value = evaluate(input.expression); return exhausted ? partial({ evaluatedNodes: work.work }, 'The exact expression was not fully evaluated.') : result(packed(value), 'The exact result is ' + format(value) + '.',{
   facts:[{concept:'rational-evaluation',input,...packed(value)}]
  });
 }, { expression: { op: 'add', args: [{ value: '1/3' }, { op: 'multiply', args: [{ value: '1/2' }, { value: '3/5' }] }] } }, { limits: 'At most 4096 expression nodes, depth32, 128-digit input integers, 4096-bit intermediate rationals; no eval or floating conversion.' })),
 define('math.integer.gcd', 'exact-math', 'Compute a greatest common divisor and a Bezout certificate.', [field('a', 'integer'), field('b', 'integer')], input => {
  const a = integer(input.a, 'a'), b = integer(input.b, 'b'), [g, x, y] = extended(a, b); return result({ gcd: String(g), x: String(x), y: String(y), a: String(a), b: String(b) }, 'The greatest common divisor is ' + g + ', with an exact Bezout certificate.', { evidence: [{ identity: 'a*x+b*y=gcd', left: String(a * x + b * y), right: String(g) }] });
 }, { a: 84, b: 30 }),
 define('math.integer.mod-inverse', 'exact-math', 'Find a modular multiplicative inverse with an exact gcd witness.', [field('a', 'integer'), field('modulus', 'integer')], input => {
  const a = integer(input.a, 'a'), m = integer(input.modulus, 'modulus'); need(m > 1n, 'modulus must exceed one'); const [g, x] = extended(a, m);
  return result({ exists: g === 1n, inverse: g === 1n ? String(mod(x, m)) : '', gcd: String(g), modulus: String(m) }, g === 1n ? 'The modular inverse is ' + mod(x, m) + '.' : 'No modular inverse exists because the gcd is not one.');
 }, { a: 17, modulus: 43 }),
 define('math.integer.chinese-remainder', 'exact-math', 'Solve compatible modular congruences, including non-coprime moduli.', [field('residues', 'Integers'), field('moduli', 'Integers')], input => {
  need(Array.isArray(input.residues) && Array.isArray(input.moduli) && input.residues.length > 0 && input.residues.length <= 64 && input.residues.length === input.moduli.length, 'Use equally sized nonempty congruence lists with at most64 entries'); let x = 0n, modulus = 1n; const work = budget(input), evidence = [];
  for (let i = 0; i < input.residues.length; i++) {
   if (!work.take()) return partial({ residue: String(x), modulus: String(modulus), combined: i }, 'Only the reported prefix of congruences has been combined.', evidence);
   const m = integer(input.moduli[i], 'modulus'); need(m > 0n, 'Every modulus must be positive'); const residue = mod(integer(input.residues[i], 'residue'), m), [g, inverse] = extended(modulus, m), delta = residue - x;
   if (delta % g) return result({ consistent: false, conflictAt: i, gcd: String(g) }, 'The congruences conflict at index ' + i + '.');
   const next = modulus * (m / g); x = mod(x + modulus * mod((delta / g) * inverse, m / g), next); modulus = next; need(modulus.toString(2).length <= 4096, 'CRT modulus exceeds4096 bits'); evidence.push({ through: i, residue: String(x), modulus: String(modulus) });
  }
  return result({ consistent: true, residue: String(x), modulus: String(modulus) }, 'All solutions are congruent to ' + x + ' modulo ' + modulus + '.', { evidence });
 }, { residues: [2, 3, 2], moduli: [3, 5, 7] }),
 define('math.linear.solve', 'exact-math', 'Solve a finite rational linear system by exact Gauss-Jordan elimination.', [field('system', 'Record')], input => {
  const system = input.system; need(isRecord(system) && Array.isArray(system.rows) && system.rows.length > 0 && system.rows.length <= 12 && Array.isArray(system.right) && system.right.length === system.rows.length, 'Use1..12 equations and a matching right-hand side');
  const columns = system.rows[0]?.length; need(Number.isSafeInteger(columns) && columns > 0 && columns <= 12 && system.rows.every(row => Array.isArray(row) && row.length === columns), 'Matrix rows must have equal width1..12');
  const matrix = system.rows.map((row, i) => [...row.map(parseRational), parseRational(system.right[i])]), work = budget(input), pivots = []; let row = 0;
  for (let col = 0; col < columns && row < matrix.length; col++) {
   const pivot = matrix.findIndex((r, i) => i >= row && r[col][0] !== 0n); if (pivot < 0) continue;
   if (!work.take((matrix.length + 1) * (columns + 1))) return partial({ reduced: matrix.map(r => r.map(format)), pivotColumns: pivots }, 'Elimination is incomplete; no solution claim is made.');
   [matrix[row], matrix[pivot]] = [matrix[pivot], matrix[row]]; const scale = matrix[row][col]; matrix[row] = matrix[row].map(v => div(v, scale));
   for (let r = 0; r < matrix.length; r++) if (r !== row && matrix[r][col][0]) { const factor = matrix[r][col]; matrix[r] = matrix[r].map((v, c) => sub(v, mul(factor, matrix[row][c]))); }
   pivots.push(col); row++;
  }
  const reduced = matrix.map(r => r.map(format)); if (matrix.some(r => r.slice(0, columns).every(v => v[0] === 0n) && r[columns][0] !== 0n)) return result({ consistent: false, reduced }, 'The linear system is inconsistent.');
  const free = Array.from({ length: columns }, (_, c) => c).filter(c => !pivots.includes(c)), particular = Array.from({ length: columns }, () => [0n, 1n]); pivots.forEach((col, r) => particular[col] = matrix[r][columns]);
  const basis = free.map(col => { const vector = Array.from({ length: columns }, () => [0n, 1n]); vector[col] = [1n, 1n]; pivots.forEach((p, r) => vector[p] = neg(matrix[r][col])); return vector.map(format); });
  return result({ consistent: true, unique: !free.length, particular: particular.map(format), nullspaceBasis: basis, freeColumns: free, reduced }, free.length ? 'Every solution is the particular vector plus a linear combination of the returned nullspace basis.' : 'The rational linear system has one exact solution.');
 }, { system: { rows: [[2, 1], [1, -1]], right: [5, 1] } }),
 define('math.polynomial.evaluate', 'calculation', 'Evaluate a polynomial and its derivative by Horner recurrences.', [field('coefficients', 'Numbers'), field('x', 'number')], input => {
  const coefficients = numbers(input.coefficients, 'coefficients', 1000); need(coefficients.length > 0 && Number.isFinite(input.x), 'Use at least one coefficient and a finite x'); const work = budget(input); let value = coefficients[0], derivative = 0;
  for (const coefficient of coefficients.slice(1)) { if (!work.take()) return partial({ processed: work.work + 1 }, 'Polynomial evaluation is incomplete.'); derivative = derivative * input.x + value; value = value * input.x + coefficient; need(Number.isFinite(value) && Number.isFinite(derivative), 'Polynomial numeric overflow'); }
  return result({ value, derivative, degree: coefficients.length - 1 }, 'The polynomial evaluates to ' + value + ' and its derivative to ' + derivative + '.');
 }, { coefficients: [2, -3, 1], x: 4 }, { semantics: 'Coefficients are in descending degree order. IEEE754 arithmetic; exact rational evaluation is a separate tool.' }),
 define('math.statistics.describe', 'calculation', 'Compute descriptive statistics with online variance accumulation.', [field('values', 'Numbers')], input => {
  const values = numbers(input.values, 'values', 2000); need(values.length, 'At least one value is required'); const work = budget(input); let count = 0, mean = 0, m2 = 0;
  for (const x of values) { if (!work.take()) return partial({ count, mean, variancePopulation: count ? m2 / count : 0 }, 'These descriptive statistics cover only the processed prefix.', [], 'summary'); count++; const delta = x - mean; mean += delta / count; m2 += delta * (x - mean); need(Number.isFinite(mean) && Number.isFinite(m2), 'Statistic numeric overflow'); }
  const sorted = [...values].sort((a, b) => a - b), median = sorted.length % 2 ? sorted[Math.floor(sorted.length / 2)] : sorted[sorted.length / 2 - 1] / 2 + sorted[sorted.length / 2] / 2;
  return result({ count, mean, median, minimum: sorted[0], maximum: sorted.at(-1), variancePopulation: Math.max(0, m2 / count), varianceSample: count > 1 ? Math.max(0, m2 / (count - 1)) : null }, 'Descriptive statistics were computed for ' + count + ' observations. Mean ' + mean + ', median ' + median + '.', { epistemic: 'summary' });
 }, { values: [1, 2, 3, 4, 5] }),
 define('math.unit.convert', 'calculation', 'Convert affine units only when their explicitly declared dimensions agree.', [field('value', 'number'), field('from', 'string'), field('to', 'string'), field('units', 'Records')], input => {
  need(Number.isFinite(input.value) && Array.isArray(input.units) && input.units.length <= 1000, 'Use a finite value and a bounded unit registry'); const byName = new Map();
  for (const unit of input.units) { need(isRecord(unit) && typeof unit.name === 'string' && typeof unit.dimension === 'string' && Number.isFinite(unit.scale) && unit.scale > 0 && Number.isFinite(unit.offset ?? 0) && !byName.has(unit.name), 'Each unit needs a unique name, dimension, positive scale and finite offset'); byName.set(unit.name, unit); }
  const from = byName.get(input.from), to = byName.get(input.to); need(from && to && from.dimension === to.dimension, 'Both units must exist and have the same declared dimension'); const base = input.value * from.scale + (from.offset ?? 0), converted = (base - (to.offset ?? 0)) / to.scale; need(Number.isFinite(converted), 'Converted value overflow');
  return result({ value: converted, unit: to.name, dimension: to.dimension }, input.value + ' ' + from.name + ' equals ' + converted + ' ' + to.name + ' under the supplied unit definitions.');
 }, { value: 1500, from: 'm', to: 'km', units: [{ name: 'm', dimension: 'length', scale: 1 }, { name: 'km', dimension: 'length', scale: 1000 }] }),
];
