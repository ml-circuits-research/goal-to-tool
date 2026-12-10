/** Application tools compiled and invoked through the unchanged SOP interfaces. */
import { weightedMean } from './weighted-mean.mjs';
import {
  defaultTools, buildToolCatalog, registerToolDefinitions,
} from '../../src/default-tools/index.mjs';

export const MEAN = 'learning.weighted-mean';
export const COMPARE = 'learning.weighted-mean.compare';

const invalid = (errorType, message) => ({
  status: 'invalid', complete: false, epistemic: 'observed',
  value: { errorType, message }, evidence: [], summary: message,
});

/** The original function remains the sole numerical implementation. */
export function evaluateWeightedMean(input) {
  try {
    const value = weightedMean(input.samples);
    return {
      status: 'ok', complete: true, epistemic: 'observed', value,
      evidence: [{ implementation: 'weighted-mean.mjs#weightedMean', arithmetic: 'IEEE-754 binary64' }],
      summary: `The weighted mean is ${value.mean} over ${value.count} samples with total weight ${value.weightSum}.`,
    };
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return invalid(error.name, error.message);
    throw error;
  }
}

/** A strict consumer of the planner-supplied, confirmed prerequisite value. */
export function compareWeightedMean(input, context) {
  const mean = context?.evidence?.mean;
  if (!mean || !Number.isFinite(mean.mean) || !Number.isFinite(mean.weightSum)
      || mean.weightSum <= 0 || !Number.isSafeInteger(mean.count) || mean.count < 1) {
    return invalid('MissingEvidence', 'A complete weighted-mean result is required.');
  }
  if (!Number.isFinite(input.threshold)) return invalid('TypeError', 'A finite comparison threshold is required.');
  const relation = mean.mean < input.threshold ? 'below' : mean.mean > input.threshold ? 'above' : 'equal';
  return {
    status: 'ok', complete: true, epistemic: 'entailed',
    value: { ...mean, threshold: input.threshold, relation },
    evidence: [{ provider: MEAN, mean: mean.mean, weightSum: mean.weightSum, count: mean.count }],
    summary: `The observed weighted mean ${mean.mean} is ${relation} the threshold ${input.threshold}.`,
  };
}

const samplesField = {
  name: 'samples', datatype: 'Records',
  description: 'Ordered records with finite value and nonnegative finite weight; common value unit, dimensionless relative weights.',
};

export const learningExtensionTools = Object.freeze([
  Object.freeze({
    name: MEAN, family: 'application-statistics', kind: 'pure',
    description: 'Compute the weighted arithmetic mean using the existing weightedMean function.',
    inputFields: [samplesField], run: evaluateWeightedMean,
    sample: { input: { samples: [{ value: 10, weight: 1 }, { value: 20, weight: 3 }] } },
    semantics: 'The observed result is the original synchronous IEEE-754 computation for the complete input record. TypeError and RangeError produce invalid observations, never successful means. No unit inference, source authentication, or statistical uncertainty is claimed.',
    limits: '1..10000 samples; finite values; finite nonnegative weights; finite weighted sum and positive finite weight sum. Existing SOP carrier and execution budgets also apply. No cancellation parameter or external effect.',
  }),
  Object.freeze({
    name: COMPARE, family: 'application-statistics', kind: 'pure',
    description: 'Compare a confirmed weighted mean with an explicit threshold in the same value unit.',
    inputFields: [samplesField, { name: 'threshold', datatype: 'number' }],
    dependencies: [{ tool: MEAN, as: 'mean' }], run: compareWeightedMean,
    sample: { input: { samples: [{ value: 10, weight: 1 }, { value: 20, weight: 3 }], threshold: 17 } },
    semantics: 'The same original input reaches the prerequisite. The observed prerequisite value, not a recalculation or sample identifier, determines below/equal/above using JavaScript numeric comparison. Equality is binary64 equality without tolerance.',
    limits: 'Requires a complete, usable weighted-mean receipt for exactly the same input and a finite threshold. A failed prerequisite cannot establish this goal.',
  }),
]);

export function createLearningApplication(options = {}) {
  const definitions = Object.freeze([...defaultTools, ...learningExtensionTools]);
  const compiled = buildToolCatalog(definitions);
  const registered = registerToolDefinitions(definitions, { ...options, compiled });
  return { ...registered, definitions };
}
