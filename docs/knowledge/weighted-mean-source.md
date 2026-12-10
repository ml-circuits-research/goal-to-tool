# Source for an independent extension

[weighted-mean.mjs](../../examples/learning-extension/weighted-mean.mjs) exports `weightedMean(samples)`. Each sample has a finite numeric value and a non-negative finite numeric weight. The sum of weights must be strictly positive. A batch contains between 1 and 10.000 samples. The operation is pure and synchronous; it does not read files, network, or conversation context.

The result contains the weighted mean, the sum of weights, and the sample count. Type/bound validation produces `TypeError`, and a zero sum or overflow produces `RangeError`. Calculations use JavaScript IEEE-754 numbers; the result does not represent exact rational arithmetic.

This module serves independent testing of the procedure by which a coding agent adds a capability from code and documentation. The extension does not replace or extend the default catalog of 100 tools.
