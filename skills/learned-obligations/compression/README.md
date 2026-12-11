# Structural fragment selection results

Selecting one verified expression per typed interface verified **40 of 40**
fresh requests across all five source variants. The no-library and full-library
arms each verified **0 of 40**. The selected arm verified all **200 episodes**,
with zero false-verified outcomes or exceptions in any arm. The independent
oracle produced 62 left, 87 right and 51 equal answers. Every request had at least
two different expected answers across its five unchanged-circuit variants.

| Result | No library | All 58 methods | Two selected methods |
|---|---:|---:|---:|
| Verified world episodes | 0/200 | 0/200 | 200/200 |
| Verified on every contrast | 0/40 | 0/40 | 40/40 |
| Open during projection | 200 | 0 | 0 |
| Planning budget stops | 0 | 200 | 0 |
| Applied fragments per episode | 0 | 116 | 4 |
| Generated native rules per episode | 2 | 794 | 14 |
| Native calls | 0 | 0 | 3,000 |
| Cumulative planner expansions | 400 | 409,600 | 1,977,200 |
| Median native time | 3.99 ms | 39.39 ms | 195.16 ms |

The complete archive stopped at 2,048 expansions before its first call in
each episode. The selected library completed 15 calls per episode and replanned
between accepted observations. Each selected episode spent 9,886 cumulative
expansions across planning invocations. A separate [budget audit](budget-audit.sop)
confirmed 15 planning invocations and 15 calls at total cost 15 in every
selected episode. The largest individual search reached 2,048 expansions. The planner found
executable plans under that cap, which does not establish search completeness
or optimality.
The audit preserves its own work measurements and leaves primary timings intact.
The selected arm completed a task that
the full archive could not finish under the same per-invocation budget, with
more cumulative work and wall time.

The [per-case evidence](outcomes.sop) preserves native terminal values and
statuses, compiler applications, timings, expansions, chosen-call proof
subtrees, final goal support and scoped receipt facts. Both operands use
relation, class and threshold reads, intersections, canonicalization and
counting. The ordinary planner consumes the two observed counts in a final
numeric comparison. Actual values change across source snapshots. Compiler
applications and native calls are recorded separately.

The [prefit protocol](PROTOCOL.md), [frozen cases](frozen.sop),
[active library](selected.sop) and [complete archive](../library.sop) identify
the inputs. Commit `3858b12` freezes inputs and selection, and `6bc2aff`
pins the runner before evaluation. The archive hash and its fit evidence
establish the common verified cohort. The selector's check-count consistency
test alone carries no proof of common provenance. Callers must supply a
validated archive with documented fit provenance.

This is one held-out composition family over 40 request parameterizations,
using a finite verified evaluator, an unchanged atomic catalog and the same
ordinary planner. It does not establish equivalent semantics for archived
methods. If the selected method cannot complete, the compression arm still
admits compatible provider alternatives but does not restore omitted methods.
The authored countercontrols exercise provider renaming and reordered catalog
declaration, policy denial, missing or changed source reads, altered thresholds and operand order on unchanged source rows,
and an unconsumed
original temporal role. No public QA, language reader, kernel or production
configuration changed.

## Reproduce

Run from the toolkit root with a new output directory. Add `--retrain` to the
first command to repeat the original fit and require byte-identical archive
output before evaluation.

```sh
node skills/learned-obligations/compression/run.mjs /tmp/reproduce-fragment-selection
node skills/learned-obligations/compression/export.mjs /tmp/reproduce-fragment-selection /tmp/compression-outcomes.sop
node skills/learned-obligations/compression/audit-budget.mjs /tmp/compression-budget-audit.sop
node --test skills/learned-obligations/compression.test.mjs
node skills/learned-obligations/compression/check-core.mjs
```

The full local replay contains native plan texts, complete observation circuits
and the report with source hashes. The committed proof records retain the
chosen-call portions, scoped receipt facts and hashes of the complete original receipts. The remaining plan text
and generic tool receipt envelopes are reproducible from the pinned assemblies.
