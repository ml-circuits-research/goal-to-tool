# Bounded proof selection with weighted reachability

The v3 experiment freezes 90 new test groups with extra backward cycles and zero-cost distractors. The generator supplies 408 training and 132 validation groups. The comparison uses fixed proof budgets and the existing rule verifier. The new ranker uses weighted forward and reverse adjacency, minimum-hop alternatives, and bounded premise readiness as six extra structural features. Existing v1 and v2 artifacts keep their original 32-feature encoder.

| Held-out comparison | Budget | Released neural v1 | Archived neural v2 | Equal-feature symbolic | Neural v3 |
|---|---:|---:|---:|---:|---:|
| Verified solves over 90 proofs | 12 | 0 | 44 | 60 | 60 |
| Verified solves over 90 proofs | 24 | 22 | 90 | 90 | 90 |
| Verified solves over 90 proofs | 36 | 90 | 90 | 90 | 90 |

At budget 12, the symbolic ranker and v3 both retrieved 93.3% of required proof premises. The same exact verifier used 5,976 operations for the symbolic order and 5,052 for v3. At budget 24, archived v2 required fewer verifier operations than v3 and solved the same number of problems. No method accepted any of the 90 missing-premise counterfactuals. The experiment measures ranking on a supplied pool and cannot recover facts outside it.

In nine fixed held-out dialogue groups, v1, v2 and v3 verified 0, 4 and 6 proofs at budget 12 and 2, 9 and 9 proofs at budget 24.

The model uses 961 trainable parameters. The fit took about 1.2 seconds on CPU NumPy. End-to-end dialogue invoked the actual intuition tool and then checked its candidate set with the same verifier. Its scope was finite Horn, nonnegative weighted paths, and nonnegative bound chains. Synthetic results do not establish open-domain dialogue ability, NLU accuracy, or a general neural advantage. The equal-feature symbolic baseline ties v3 on verified-solve rate.

The browser build ships `intuition-relevance-v3.sop`. A host can select it explicitly with `loadModel` and pass `intuitionModel` to `createThinkingSession`. The tool continues to mark rankings as candidates. The host is responsible for choosing a verifier and for reporting whether it established the goal.

```sh
mkdir -p tmp
node scripts/intuition-corpus-v2.mjs tmp/intuition-corpus-v3.sop v3
INTUITION_PYTHON=/path/to/python-with-numpy node scripts/intuition-train.mjs tmp/intuition-corpus-v3.sop tmp/intuition-v3 v3 sop-relevance-features-v2
node scripts/intuition-benchmark-v2.mjs tmp/intuition-v3 v3
```

See the [training record](../../models/intuition-relevance/v3/training.sop), [model](../../models/intuition-relevance/v3/intuition-relevance-v3.sop), and [comparison with dialogue traces](../../models/intuition-relevance/v3/comparison.sop).
