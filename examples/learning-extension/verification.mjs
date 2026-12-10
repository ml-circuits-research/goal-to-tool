/** Independent mathematical checks; this module never imports weightedMean. */
import assert from 'node:assert/strict';

export function integerMeanOracle(samples) {
  assert.ok(samples.length > 0);
  assert.ok(samples.every(row => Number.isSafeInteger(row.value) && Number.isSafeInteger(row.weight) && row.weight >= 0));
  // Exact integer products and sums are independent of the source's Number accumulation.
  const numerator = samples.map(row => BigInt(row.value) * BigInt(row.weight)).reduce((a, b) => a + b, 0n);
  const denominator = samples.map(row => BigInt(row.weight)).reduce((a, b) => a + b, 0n);
  assert.ok(denominator > 0n);
  return { mean: Number(numerator) / Number(denominator), weightSum: Number(denominator), count: samples.length };
}

export function verifyMeanValue(actual, expected) {
  assert.ok(actual && Number.isFinite(actual.mean));
  assert.equal(actual.weightSum, expected.weightSum);
  assert.equal(actual.count, expected.count);
  const tolerance = 8 * Number.EPSILON * Math.max(1, Math.abs(expected.mean));
  assert.ok(Math.abs(actual.mean - expected.mean) <= tolerance, `Observed ${actual.mean}; independent expectation ${expected.mean}`);
}
