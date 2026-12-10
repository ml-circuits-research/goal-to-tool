# Intuition relevance experiment

The v2 generator builds 480 proof-labelled problems with 28,508 candidates. Training, validation, and test use 324, 72, and 84 distinct groups respectively. Cycles, conjunctive premises, zero-cost distractions, and over-budget alternatives make local similarity an unreliable proxy for support. The held-out families add explicit negative alternatives and reversed low-cost edges. Keep every turn and variant of a problem together. Training rechecks the positive support for each group.

The benchmark uses the same candidate pools and exact symbolic verifier for each ranker. It also removes one required premise and rechecks whether the full source can still solve the task. A dialogue ranking result is a candidate set. The benchmark records a separate verified solve.

| Frozen test, 84 groups | Budget | Incumbent verified solves | Candidate verified solves |
|---|---:|---:|---:|
| Relevance ranking | 12 | 0 | 0 |
| Relevance ranking | 24 | 0 | 48 |
| Relevance ranking | 36 | 43 | 84 |
| Actual dialogue ranking, 9 fixed groups | 24 | 0 | 6 |

Both models had zero verified solves with an essential premise removed. At budget 24, the candidate used 12,940 verifier operations across the positive held-out cases. The incumbent used 23,840 operations and solved none at that budget. These counts describe distinct success rates.

The checked-in v2 artifact is experimental. It failed to deliver a held-out solve gain at the strict 12-candidate budget. Hosts can load it deliberately with `loadModel` and pass it as `intuitionModel` to `createThinkingSession` for a covered setting. The dialogue benchmark uses budget 24. The production default stays with the incumbent.

The 817-parameter model fit in under one second with one CPU NumPy thread. The DGX GPU and Ploinky Worker job scheduler were available options. Training used local labels from the exact verifier and required neither LLM calls nor an exclusive GPU queue.

```sh
mkdir -p tmp
node scripts/intuition-corpus-v2.mjs tmp/intuition-corpus-v2.sop
INTUITION_PYTHON=/path/to/python-with-numpy node scripts/intuition-train.mjs tmp/intuition-corpus-v2.sop tmp/intuition-v2 v2
node scripts/intuition-benchmark-v2.mjs tmp/intuition-v2
```

The [training record](../../models/intuition-relevance/v2/training.sop), [split digests](../../models/intuition-relevance/v2/splits.sop), [comparison](../../models/intuition-relevance/v2/comparison.sop), and [model](../../models/intuition-relevance/v2/intuition-relevance-v2.sop) reproduce the reported experiment. This covers synthetic finite Horn, nonnegative weighted paths, and nonnegative bound chains. Natural-language grounding, other reasoning families, and general dialogue ability need their own evidence.
