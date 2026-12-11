# Learned SG fragments: generic query-root transfer

**The portable projector verifies 40/40 new requests across all five source
contrasts.** The legacy selected projector and the generic atoms-only control
each verify 0/40. There are 200 episodes per arm, with zero false-verified
answers or exceptions. This extends the earlier composition proof to a new
query root; it does not change production chat or public QA scores.

## What this step fixes

The previous selected projector only accepted a hand-written comparison root.
It rejected valid set and count roots even when their learned methods matched.
Restoring archived methods would not repair this: every archived set program
requires the same source reads, and every count program requires the same set
frontier. The next useful change was generic typed query-root application.

The [projector](../../skills/learned-obligations/root-projection/projector.mjs)
loads checked learned methods and source-independent atomic SOP declarations.
It matches the original node and all slots, infers an unambiguous result type,
resolves typed child queries and emits native obligations and rules. It has no
branches on the query concept. Port types and value links come from installed
SOP capabilities; provider choice remains in the native planner.

The set and count methods are the unchanged two-method library from the earlier
fit. Raw relation, numeric comparison and set intersection are declared atomic
semantics in [SOP](../../skills/learned-obligations/root-projection/atomic.sop),
with no provider names or multi-operation solution recipes. A shared pure
fragment decoder replaces duplicated parsing. The original fit reproduced the
58-method archive byte for byte after extraction.

## Frozen experiment

The unseen composition is **count(intersection(constrained set A, constrained
set B))**. Both sets share a class and have different metric thresholds.
Private finite worlds include actual shared members, class-only and separate
threshold-only distractors, and an empty intersection. The independent oracle
interprets the actual checked SG graph and rows. Every unchanged request has
at least three distinct expected counts across its five source variants.

| Measurement | Legacy selected projector | Generic atoms only | Generic atoms + learned methods |
| --- | ---: | ---: | ---: |
| Requests verified on all contrasts | 0/40 | 0/40 | 40/40 |
| Verified episodes | 0/200 | 0/200 | 200/200 |
| Projection-open episodes | 200 | 200 | 0 |
| Native calls, total | 0 | 0 | 2,600 |
| Cumulative native expansions | 0 | 0 | 1,815,600 |
| Median projection time | 0.196 ms | 3.327 ms | 3.654 ms |
| Median native time | not submitted | not submitted | 156.46 ms |

Each successful episode consumes all 18 original slots and applies three
learned methods plus the declared intersection. Thirteen real calls produce
source observations, intermediate sets and the final count; the engine replans
between accepted observations. Counts range from zero to four. Terminal values,
not one prescribed call sequence, determine correctness.

All arms retain the same 20-call/cost-20 caps, 2,048 expansions per planning
invocation, 64 solutions and depth 32. Each successful episode costs 13 and
uses 9,078 cumulative expansions; its largest invocation reaches 2,048. The
controls stop during projection, so this is a capability comparison rather
than a speedup or equal consumed aggregate compute. The two earlier frozen
experiments and their scores remain unchanged.

## Evidence and checks

Root independently interpreted all 200 frozen inputs, joined all 600 arm
records and checked 2,600 typed receipt/proof links, actual source scope,
terminal counts, costs and invocation caps. The full suite recorded 1,060
passes, 11 optional skips and no failures. The final scope-only cleanup passes
seven focused controls. Published v3/v4 artifacts are byte-identical.

Inputs and atomic declarations were committed in `7b8d8bf`; the primary replay
used `12bca1f`. Post-run `6911dc9` restricts the projector argument to explicit
source and revision. All 600 resulting projections are byte-identical to the
previous call shape. Private rows remain only with source adapters and the
independent oracle. Primary results and timings were not replaced.

The portable import test denies Node builtins and removes Buffer. New controls
cover set/count/comparison roots, query operand types, cycles, ambiguous
methods, retained unknown clauses, source/provider changes, denied and missing
reads, and projection bounds.

The old decimal-checker dependency is now resolved: upstream commit
`657ef66` publishes support, included in published revision
`017c3e10c6ebb3b1f301b9d5e5162bd216357362`. Cross-repository schema verification
and both root/compression artifact checks pass using checker code extracted
from that immutable published revision. This does not change reader/model pins.

## Reproduce and remaining boundaries

```sh
node skills/learned-obligations/root-projection/run.mjs /tmp/new-root-projection
node skills/learned-obligations/root-projection/export.mjs /tmp/new-root-projection /tmp/new-root-outcomes.sop
node --test skills/learned-obligations/root-projection.test.mjs
node skills/learned-obligations/root-projection/check-core.mjs
```

The [protocol](../../skills/learned-obligations/root-projection/PROTOCOL.md),
[frozen originals](../../skills/learned-obligations/root-projection/frozen.sop)
and [per-case evidence](../../skills/learned-obligations/root-projection/outcomes.sop)
are evaluation artifacts. The [review index](https://github.com/ml-circuits-research/nlu-demo/blob/main/fail-proposal/schema-learning-experiment-review.md)
links mirrored results, failures, schemas and the older studies. Full plan text
and original receipt bytes remain reproducible locally, outside inference data.

This is one new composition family over complete finite sources. The native
interface expects source/revision/job/value facts and derived-value input
links. Scalar-reference source-read chains, arbitrary guards, missing-attribute
semantics and ambiguous active methods remain unsupported. Bounds are 64 input
nodes, depth 32 and 1,024 projection work units. The learner still mines
expression trees rather than arbitrary shared DAGs.

The normal chat session pins its catalog before per-turn projection; it cannot
yet consume these temporary generated rules safely. An explicit session/catalog
bridge remains necessary. No language reader, production conversational catalog,
ReAct protocol, storage backend, browser build or neural model changed.
