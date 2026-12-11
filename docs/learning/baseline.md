# Learned SG fragments: controlled composition result

**The fit-selected library solves 40/40 fresh requests across all five source
contrasts.** The no-library and complete-library arms each solve 0/40. There
are 200 world episodes per arm, with zero false-verified replies or exceptions.
This meets the initial completion target under the preregistered per-invocation
limits for one composition family. It is an isolated SG experiment; production
chat and public QA scores have not changed.

## What changed

The original learner searched typed expressions of at most five operations,
using real tools and independent answer checks. Twelve of 129 set programs and
46 of 47 count programs survived their 40 fit checks per lesson. The 58-program
[archive](../../skills/learned-obligations/library.sop) remains intact.

The follow-up selector groups by exact typed SG pattern, literal conditions,
output type and typed frontier. It chooses one method per observed interface:
minimum sum of declared operation costs, then minimum operation count, then a
canonical structural tie break. It retains a five-operation set method and a
two-operation count method. Concrete values, sources, provider IDs, verification
counts and held-out answers do not rank the methods. Equal verification counts
alone do not authenticate common fit provenance; this experiment pins the
previously verified archive and its evidence.

The selected methods are a compression hypothesis. They do not establish
universal equivalence between archived methods. Ordinary compatible providers
remain eligible; omitted methods are not automatically restored after failure.
The library is experimental and does not replace production configuration.

## Frozen comparison

The new panel contains 40 distinct parameterized SG requests, each with five
source contrasts: 200 episodes per arm. Its compare-of-two-constrained-counts
composition is absent from fit. It is the same composition family studied
previously, with fresh requests and source seeds, not 40 structural families.
Selection and inputs were committed as `3858b12`, and the runner as `6bc2aff`,
before inspecting outcomes. No language reader, corpus import or neural model
participates. All arms share the same atomic catalog and native engine.

| Measurement | No library | All 58 methods | Two selected methods |
| --- | ---: | ---: | ---: |
| Requests verified on all five contrasts | 0/40 | 0/40 | 40/40 |
| Verified world episodes | 0/200 | 0/200 | 200/200 |
| False verified replies / exceptions | 0 / 0 | 0 / 0 | 0 / 0 |
| Open SG projection episodes | 200 | 0 | 0 |
| Terminal planning-budget exits | 0 | 200 | 0 |
| Compiler fragment applications per episode | 0 | 116 | 4 |
| Generated native rules per episode | 2 | 794 | 14 |
| Actual tool calls, total | 0 | 0 | 3,000 |
| Cumulative regression expansions | 400 | 409,600 | 1,977,200 |
| Median native runtime | 3.99 ms | 39.39 ms | 195.16 ms |
| Total SG expansion compilation time | 29.24 ms | 1,081.73 ms | 50.19 ms |

Every request has at least two different expected answers across its contrasts.
The independent oracle yields 62 left, 87 right and 51 equal outcomes. Native
facts, rather than a reference call sequence, determine final correctness.

Both count operands execute their own relation/class/threshold reads,
intersections, canonicalization and count. The final comparison consumes the
two observed counts. There are 15 accepted calls per episode, with replanning
between observations. Root independently checked all 600 arm records, 3,000
receipt/proof links and 200 budget audits; a separate fresh-source control also
reproduced the complete chain and independent answer.

## Budget interpretation

All arms have the same configured caps: 20 calls, cost 20, 2,048 expansions per
planning invocation, 64 solutions and depth 32. Every selected episode spends
cost 15, makes 15 calls and uses 9,886 cumulative expansions. Its largest single
search reaches 2,048 expansions. Finding an executable plan before that stop
establishes neither search completeness nor optimality.

The selected arm consumes more total work and time than the failed full-library
arm. This is completion under equal configured per-invocation limits, not an
overall speedup or a comparison at equal consumed aggregate compute. The
separate instrumented replay confirms budgets without replacing primary timings.

## Previous result and remaining limits

The previous frozen panel remains **0/40 in both arms**. Its requests, timings,
library and failures are unchanged in the [earlier evidence](../../skills/learned-obligations/README.md)
and the [published review](https://github.com/ml-circuits-research/nlu-demo/blob/3627681/fail-proposal/schema-learning-experiment-review.md).
The new three-arm result isolates active library selection as the change that
makes this finite composition tractable. It does not prove how each kind of
redundancy contributes to branching.

The learner covers bounded expression trees and explicit typed child frontiers,
not arbitrary shared-DAG mining, general guard languages or unknown ontology
alignments. Atomic semantics and the outer comparison are declared. Provider
renaming/order, policy denial, changed/missing evidence, changed thresholds,
operand reversal and unconsumed SG roles have controls. Arbitrary semantic port
renaming and broad language/dialogue transfer are not established. The next
scope should be chosen from these remaining boundaries, rather than treating
this result as a general chat score.

## Reproduce and review

```sh
node skills/learned-obligations/compression/run.mjs /tmp/new-fragment-selection --retrain
node skills/learned-obligations/compression/export.mjs /tmp/new-fragment-selection /tmp/new-selection-outcomes.sop
node --test skills/learned-obligations/compression.test.mjs
node skills/learned-obligations/compression/check-core.mjs
```

The [protocol](../../skills/learned-obligations/compression/PROTOCOL.md),
[frozen inputs](../../skills/learned-obligations/compression/frozen.sop),
[selected library](../../skills/learned-obligations/compression/selected.sop),
[case evidence](../../skills/learned-obligations/compression/outcomes.sop) and
[budget audit](../../skills/learned-obligations/compression/budget-audit.sop) are
committed evaluation artifacts. Full plan text and original observation bytes
remain reproducible in local output. The [review index](https://github.com/ml-circuits-research/nlu-demo/blob/main/fail-proposal/schema-learning-experiment-review.md)
links mirrored evidence for another session. No evaluation data is installed in
inference knowledge.

The implementation suite records 1,054 passes, 11 optional skips and no failures.
Six focused controls, package checks and upstream artifact-schema checks pass.
Whole-package clean peer-checker reproducibility still requires the separately
reported decimal-support dependency; local passing checks do not resolve it.
