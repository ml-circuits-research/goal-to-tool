# Schema learning: baseline and proposal adoption

This is the implementation ledger for the supplied
[schema-learning proposal](https://github.com/ml-circuits-research/nlu-demo/blob/b65af62/fail-proposal/goal-to-tool-schema-learning-proposals.md).
The proposal reviewed toolkit revision `436b349`; later changes must be
evaluated rather than assumed to satisfy it. This ledger separates existing
evidence from the next experiments. It does not declare a chat capability gain.

## Existing baseline

The ordinary solver regresses outstanding obligations through the installed
SOP tool contracts, executes one eligible action, accepts a checked native
observation, and replans. Intuition remains optional. Learned structures cannot
assert facts, bypass source reads, authorize actions or remove alternatives.

Contract-backed scalar extraction (`f754dab`) preserves cross-role equality
and typed anonymous ports. The optional primary reactive branch hint
(`ced0fc7`, bounded further in `010b7ff`) breaks ties at the existing lower
cost. These changes address parts of the proposal, but the learner still
groups whole ordered witness graphs. It does not mine connected fragments
from differently shaped solutions, accept collection values, or synthesize
new decomposition edges. A complete-graph recognizer is not evidence that
the system learned a reusable method.

The [native scalar arena](../../skills/planning-arena/README.md) at `086e1eb`
constructs a finite world and all capabilities before selecting a goal.
Private measurements enter only through real reads. A terminal formula oracle
and a separate forward search over fact subsets evaluate values and cost;
the reference plan is not an agent input. Source misses and budget exits are
censored. Schema-valid wrong values are rejected by the independent oracle.

| Baseline partition | Unique episodes | Verified | Incorrect | Source misses | Expansions off → on |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fit | 108 | 78 | 6 | 24 | 2,853; no hinted fit arm |
| Development | 108 | 78 | 6 | 24 | 2,784 → 2,785 |
| Structural worlds | 54 | 37 | 2 | 15 | 2,898 → 2,930 |
| Reconvergent targets, subset of structural worlds | 18 | 12 | 0 | 6 | 1,773 → 1,773 |

There are 270 unique episodes and 162 additional paired hint replays, not
432 independent problems. Neither verified outcomes nor optimal verified costs
improve with hints. Reconvergent targets receive zero positive hint scores.
This is a negative result for the current whole-graph hint, not a test of
fragment composition. The arena uses a small scalar algebra, a fixed oracle
goal reader and a tiny fact universe; it does not measure language, collection
reasoning, broad knowledge or dialogue.

Of 193 verified baseline trajectories, only 78 belong to the fit partition;
73 of those support extraction. The 17 distinct extracted DAG shapes and
16 signatures across all splits must not be reported as training diversity.
Fit contains 13 shapes and 13 signatures. No neural model has been fitted on
these trajectories.

## Adoption sequence

| Stage | Change and reuse | Required evidence before the next stage |
| --- | --- | --- |
| 1. Effect provenance | Extend optional proof evidence in the existing planner and observation validator. Preserve the selected pre-ground `tool.provide` ordinal, ordered needs and normalized typed variable/port occurrences; record the observation witness actually accepted. | Equal and unequal port values, two compatible effects, swapped declaration order and renamed providers retain the actual selected identity. Ambiguous receipt correspondence abstains; ground equality alone proves no binding. |
| 2. Bounded collection values | Extend the existing proof-schema family with explicit allowed nominal list/closed-record profiles. Keep ordered values boxed; preserve type, scope, source, revision and coverage. | Bounded validation preserves duplicates and order, rejects open question records and unknown conditions, and never turns a collection member into an inferred method. |
| 3. Connected fragments | Mine connected 2–5-operation portions of verified support DAGs. Declare owner, body, output roots and every crossing frontier premise. Reuse existing contracts and proof-schema validation. | Recurrence across different whole-graph shapes, contract-derived equality, preserved sharing and argument direction; malformed boundaries or unsupported guards abstain. No second tool catalog. |
| 4. Guidance experiment | Match fragment signatures against open obligations through the existing bounded hint hook. Compare ordinary search, a fixed unlearned structural heuristic and learned fragment guidance. | Improvement on unseen compositions at the same preregistered cap, with changed providers and source data. Record ties, positive matches, decisions changed, oracle correctness and total runtime. |
| 5. Composite expansion | A separate arm may use a fragment to propose residual typed obligations and bind installed providers through their own contracts. Execute one action, then replan. | Actual observed frontier bindings; unchanged policy, budget and evidence rules; partial/missing observations invalidate assumptions. No saved executable plan or speculative fact enters belief. |
| 6. Broader curriculum | After the native mechanism works, adapt ProofWriter/RuleTaker and KQA Pro/KoPL, then FinQA. Add bounded abduction and reactive episodes separately. | Pinned sources and licensing checks, elementary reusable tools, structural splits, independent evaluators, finite declared abducibles and strict separation of hypothetical and observed facts. |

Stage 1 is the current implementation task. A Node reproducer already shows
the defect: when two independently bound effects become equal after grounding,
the recorded proof and arguments can become identical despite a changed
selected effect. This is a provenance defect, not a reason to add an
entity-specific rule. Collections, fragment mining and composite expansion
remain planned until implemented and measured.

The [FinQA intake audit](../intuition/learning-environments.md) is existing
preparatory work, not the next implementation priority. Its 6,251 annotated
program replays check evaluator/annotation consistency only. They are not
agent successes or independent semantic correctness. No further corpus
intake, model fit or public QA panel is needed to decide the native fragment
experiment.

## Preregister the fragment experiment

Freeze the world generator, fit/development/structural split definitions,
capability inventory, independent terminal oracle, search caps, extraction
limits and library-size rule before inspecting held-out outcomes. Library
selection uses fit recurrence and compression only. A development result may
guide a later version, whose final structural test must then remain fresh.
Do not repeatedly tune against the same structural holdout.

The first collection families should combine elementary finite reads,
selection, intersection, count and ordered comparison. Worlds exist before
queries. Training and evaluation use disjoint seeds, sources, providers and
whole-program structures. Counterfactual worlds distinguish accidental
numeric agreement from correct filtering/composition. Include empty inputs,
ties, incomplete reads, unknown values, missing intermediates and changed
observations. Keep boundary, unit, polarity, qualifier and scope requirements
explicit. Unsupported requirements remain unsupported rather than silently
disappearing during abstraction.

Use at least one larger cap to establish reachable headroom with ordinary
search and a fixed smaller cap to measure guidance. Report oracle success,
incorrect results, source misses, other censored exits, verified regressions,
expansions and wall time separately. A practical continuation target is at
least 20% fewer expansions on jointly verified episodes or a clear verified
completion gain at the fixed cap, without increased incorrect outcomes.
This is a proposed threshold, not an achieved score. Also report the matcher
cost and how often its score actually changed a queue decision; an inactive
hint cannot demonstrate or refute useful fragment composition.

## Separate learning and evaluation boundaries

Keep three learnable objects distinct: semantic-goal subgraphs to declarative
obligations, typed solution fragments, and episode policies for misses,
paging or clarification. A ranking model may accelerate existing candidates;
it cannot expose an SG condition hidden inside an opaque question record.
That compiler boundary requires its own tests and slot-conservation audit.

Teacher programs, expected values, hidden world facts, selected reference
paths and held-out outcomes stay outside solver inputs and model features.
Unchosen alternatives are not negative examples. Failure under a finite
budget is not evidence of impossibility. Missing source evidence does not
prove global absence. Neural fitting follows useful structural guidance;
without a model, systematic search remains available.

Oracle-goal solving, natural-language reading, knowledge acquisition and
multi-turn chat are separate evaluation arms. The latest public panel still
has eight acceptable replies out of 225 versus 43 for the fixed GPT-2 XL
baseline; the arena does not change that comparison. A new public comparison
requires a substantive ordinary-interface transfer result first.

## Reproducibility limit

The toolkit's generated interchange schemas require the peer checker's decimal
support. Current verification used the local peer checkout with that work
present. Clean committed peer parity remains a separate unresolved dependency;
passing local checks must not be described as clean upstream reproducibility.
