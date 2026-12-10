/** Shared bounded data contracts for the default reasoning toolbox. */
export const isRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
export const requireValue = (condition, message) => { if (!condition) throw new TypeError(message); };
export function strings(value, name, maximum = 2000) { requireValue(Array.isArray(value) && value.length <= maximum && value.every(x => typeof x === 'string' && x.length > 0 && x.length <= 256), name + ' must be a bounded list of nonempty strings'); return [...value]; }
export function numbers(value, name, maximum = 2000) { requireValue(Array.isArray(value) && value.length <= maximum && value.every(Number.isFinite), name + ' must be a bounded list of finite numbers'); return [...value]; }
export const unique = values => [...new Set(values)];
export const complement = literal => literal.startsWith('~') ? literal.slice(1) : '~' + literal;
export function atom(value) { requireValue(typeof value === 'string' && /^~?[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/.test(value), 'Use a ground literal such as p or ~p'); return value; }
export function budget(input, defaultLimit = 10000) { const limit = input.maxWork ?? defaultLimit; requireValue(Number.isSafeInteger(limit) && limit >= 1 && limit <= 1000000, 'maxWork must be an integer in 1..1000000'); let work = 0; return { take(amount = 1) { if (work + amount > limit) return false; work += amount; return true; }, get work() { return work; }, limit }; }
export function result(value, summary, { status = 'ok', complete = status === 'ok', epistemic = 'entailed', evidence = [], facts, coverage } = {}) { return { status, complete, epistemic, value, evidence, summary, ...(facts&&{facts}), ...(coverage&&{coverage}) }; }
export const partial = (value, summary, evidence = [], epistemic = 'entailed') => result(value, summary, { status: 'partial', complete: false, evidence, epistemic });
export const field = (name, datatype, required = true, description = '') => ({ name, datatype, required, ...(description ? { description } : {}) });
export function define(name, family, description, fields, run, sample, options = {}) {
 return {
  name, family, description, kind: 'pure', inputFields: [...fields, field('maxWork', 'integer', false, 'A finite algorithmic-work budget; exact counting is documented per algorithm.')],
  dependencies: options.dependencies ?? [], sample: { input: sample, expectedStatus: 'ok' },
  semantics: options.semantics ?? 'A finite computation over explicitly supplied data. Entailed means relative to that input and this declared fragment.',
  limits: options.limits ?? 'Finite data only; maxWork 1..1000000, default 10000. No natural-language interpretation or external world assertion.',
  run(input, context = {}) {
   try {
    requireValue(isRecord(input), 'The input must be a plain record');
    finiteTree(input, 40, 100000); budget(input);
    for (const dependency of options.dependencies ?? []) requireValue(isRecord(context.evidence?.[dependency.as]), 'Missing confirmed prerequisite ' + dependency.tool + ' as ' + dependency.as);
    return run(input, context);
   } catch (error) {
    if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
    return result({ reason: error.message }, 'The input is invalid: ' + error.message + '.', { status: 'invalid', complete: false, epistemic: 'summary' });
   }
  },
 };
}
export function dependency(context, name) { const value = context.evidence?.[name]; requireValue(isRecord(value), 'Missing prerequisite ' + name); return value; }
export function finiteTree(value, maxDepth = 32, maxNodes = 20000) {
 const seen = new Set(); let count = 0;
 function visit(x, depth) {
  requireValue(++count <= maxNodes && depth <= maxDepth, 'Data exceeds the finite structure budget');
  if (x === null || typeof x === 'string' || typeof x === 'boolean') return;
  if (typeof x === 'number') { requireValue(Number.isFinite(x), 'Numbers must be finite'); return; }
  requireValue((Array.isArray(x) || isRecord(x)) && !seen.has(x), 'Data must be an acyclic tree of plain values');
  seen.add(x); for (const child of Object.values(x)) visit(child, depth + 1); seen.delete(x);
 }
 visit(value, 0); return value;
}
