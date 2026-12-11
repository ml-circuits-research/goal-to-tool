# SG fragment learning: first frozen result

**The acceptance target failed: 0/40 additional correctly solved requests.**
The learner finds verified training programs and expands new SG compositions,
but its complete library exhausts native search before the first observation.
This is an oracle-SG experiment, not a language or GPT-2 comparison.

## Protocol and result

Training uses eight finite worlds, each with five source contrasts, separately
for constrained set intersection and group cardinality. Enumerate typed
contract-derived expressions in cost order, capped at 256 candidates per
lesson and five operations per expression. Retain all verified survivors.
Source values enter the solver only through real atomic read tools.

The held-out structure compares counts of two differently constrained groups;
it is absent from fit. There are 40 distinct parameterized SG requests in this
one structural family, each evaluated on five source contrasts: 200 episodes
per arm. Both arms share the atomic catalog, outer comparison interpretation,
source evidence access and limits: 20 steps, cost 20, 2,048 regression
expansions per invocation, 64 solutions and depth 32. The optional library is
the only treatment. The independent evaluator uses a separate row loop.

| Measurement | Baseline, no library | Learned library |
| --- | ---: | ---: |
| Requests verified on all five contrasts | 0/40 | 0/40 |
| Verified world episodes | 0/200 | 0/200 |
| False verified replies / exceptions | 0 / 0 | 0 / 0 |
| Open SG projection episodes | 200 | 0 |
| Native search budget exits | 0 | 200 |
| Tool invocations | 0 | 0 |
| Total regression expansions | 400 | 409,600 |
| Median native runtime | 3.59 ms | 37.80 ms |
| Total expansion compilation time | 21.91 ms | 1,061.76 ms |

Zero false verified replies is vacuous here: neither arm answers. The target
was at least ten additional robustly solved requests, zero false verifications
and an execution trace demonstrating novel composition. None is claimed.

## What was learned and where execution stops

Fit tested 129 set candidates and 47 count candidates, through 2,438 actual
native executions. Twelve set programs and 46 count programs survive all
40 fit checks for their lesson. The resulting 58-template SOP library contains
no world IDs, provider names, concrete selector values or answers. Count
fragments accept a typed child frontier; set fragments retain every selector.
The compiler combines these on the unseen compare-of-two-counts SG before
native planning. It emits obligations and rules, never observations.

Each evaluation request matches 116 fragment applications and emits 794 native
rules. All 22 SG slots are structurally accounted for and no compiler frontier
is dropped. Native search then spends exactly 2,048 expansions and invokes
nothing. Root review independently reproduced these structural counts.
This locates the measured failure in search after expansion, rather than an
observed missing source row. Library redundancy and eager alternative expansion
are the leading explanation; the run does not isolate their separate causal
contributions.

Without the library, count/set projection remains open. The old compositional
reader produces an IR for all 40 inputs, but every node in that IR remains
unresolved; admission is not executable projection. The temporal-extremum
projector admits none. This baseline measures the explicit shared experimental
interface, not an improvement to unmodified end-to-end chat.

Authored one-template controls execute the composition with actual changed
observations and provider substitution. They establish finite feasibility, not
learned held-out success: those manually selected fixtures are excluded from
the primary table. A frozen baseline that times out is not proof of impossibility.

## Reproduce and review

```sh
node skills/learned-obligations/run.mjs /tmp/new-sg-fragment-result
node --test skills/learned-obligations/experiment.test.mjs
node skills/learned-obligations/check-core.mjs
```

The committed [frozen cases](../../skills/learned-obligations/frozen.sop),
[learned library](../../skills/learned-obligations/library.sop) and
[per-case outcomes](../../skills/learned-obligations/outcomes.sop) are evaluation
artifacts. The [schema](../../skills/learned-obligations/schema.sop) and core
validation command check their format. Full local JSON traces remain outside
repositories; the reproduction command recreates them. Case-level failures are
also published under
[nlu-demo/fail-proposal/schema-learning-v3](https://github.com/ml-circuits-research/nlu-demo/tree/main/fail-proposal/schema-learning-v3).

The canonical pre-fit SOP freeze is
`bb4415bb98393770353a92601ac0e79d32c1166d070a44f24fe71c7f3e3f23f7`,
committed as `0c6d63c` before training. The learned library checksum is
`8a472944627b260b765b293329bc1a1ed51fb9e33071db94adfb874dde8ce664`.
Implementation/evidence checkpoints are `700386a` and `ae27315`. The expanded
case evidence checksum is
`0d374fb8f89caf92bed7dc8465e309fece5c06e751ebb8f6d0258ae598a9663f`.
Budgets and library were not tuned after held-out outcomes were inspected.

The full implementation suite recorded 1,047 passes, 11 optional skips and no
failures. The export-only evidence update passes five focused controls,
package checks and upstream artifact-schema checks. Root independently checked
all 200 case joins, statuses, timings, empty answers/proofs, expansion counts
and byte-identical copies published with the demo's failure review.

## Review findings and limits

Pre-fit review rejected a manifest that counted ten requests over five source
variants as 50 requests. It was corrected to 40 distinct requests before fit.
The first fit also compared boxed SOP collections with raw oracle arrays and
wrongly rejected set programs; correcting output decoding preceded held-out
comparison. These are evaluation implementation errors, not learner failures.

The implementation uses bounded expression trees with typed SG frontiers,
not arbitrary shared-DAG subgraph mining. Atomic semantics and the outer
comparison are declared, not learned. Container canonicalization is an explicit
set representation convention. Provider-name substitution is tested; arbitrary
semantic port renaming is not established. Unsupported SG slots remain pending.
No neural model, NLU change, corpus import or production chat activation is part
of this experiment. The earlier selected-effect provenance correction is a
separate prerequisite, not evidence of solving gain.

A next experiment should first reduce redundant learned methods and repeated
subexpressions while preserving ordinary alternatives and verified boundaries.
Select that rule using fit evidence, then freeze new held-out requests. Do not
retroactively replace this negative result with a selected-library replay.
Clean peer-checker reproducibility still requires publishing the sibling
checker's decimal support; local validation is reported with that limitation.
