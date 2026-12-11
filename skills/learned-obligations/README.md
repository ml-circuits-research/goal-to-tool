# Semantic-goal fragment transfer experiment

The complete fitted library verified **0 of 40 held-out requests** across their
five source variants. Both arms verified **0 of 200 world episodes**. The
unguided arm had unexpanded group and count obligations. The fitted arm
represented them with native rules but exhausted the fixed search budget before
every invocation. There were no false-verified answers or exceptions.

| Measured outcome | No fragments | All fitted fragments |
|---|---:|---:|
| World episodes | 200 | 200 |
| Open at projection | 200 | 0 |
| Native planning budget reached | 0 | 200 |
| Verified across all five variants | 0/40 | 0/40 |
| Total native planner expansions | 400 | 409,600 |
| Invocations | 0 | 0 |
| Median native execution | 3.59 ms | 37.80 ms |

Each fitted request matched 116 fragments and emitted 794 native rules with
3,973 extension wires. All attempts stopped at 2,048 native expansions before
reading a source. The existing compositional reader produced unresolved IR for
each of the 40 requests and emitted no native request. The existing
typed-extremum projector also emitted no native request. Both experiment arms
receive the same root comparison declaration and atomic catalog.

## Scope and fit

The committed [freeze](frozen.sop) fixes 40 distinct semantic-goal circuits,
five contrast snapshots per circuit, seeds, atomic catalog digests and caps.
Fit uses disjoint source seeds in two families, constrained set selection and
counting a raw relation set. The comparison of independently constrained counts
is absent from fit. A separate row-loop oracle computes the answer privately.
The 200 expected outcomes include 66 left, 83 right and 51 equal.

The learner enumerates connected typed expression trees in declared cost order.
It reads each atomic effect, parameter and prerequisite from compiled provider
SOP, and captures typed scalar values or a referenced set subquery from checked
semantic-goal slots. Each candidate runs through the native engine on fit
contrasts. An accepted template must use every captured role.

| Fit family | Candidates | Native executions | Verified expressions |
|---|---:|---:|---:|
| Set | 129 | 597 | 12 |
| Count | 47 | 1,841 | 46 |

The 58 retained expressions are distinct by port-ordered syntax. The 12 set
trees have five operations each and include alternative intersection orders.
The 46 count trees have two, three, four or five operations, with 1, 3, 9 and
33 trees respectively. Several perform equivalent set operations or redundant
normalization. The shortest count fragment canonicalizes its observed set
input and then counts its unique members. Canonicalization and intersection
reuse the stock exact-entity set algebra. The bounded QOEntities list is a
transport for this declared set computation.

The closed [library](library.sop) stores structural literals, typed roles,
connected operations and typed query frontiers. The [evidence](outcomes.sop)
connects fragment IDs to fit verification and frozen case IDs to terminal
outcomes. Both arms include recorded native status, observed value, compile
and native runtime in integer microseconds, expansions, calls, and plan
proofs. The requested native goal remains visible when no plan proof exists.
Fragment-application records describe compiler activity before search. An
unanswered episode has a null observed value and an empty plan-proof list. The expansion emits ordinary rule prerequisites before search.
Provider IDs, snapshots and results are absent from fragment patterns.
The native planner selects compatible providers and validates their observations.
Every original slot is accounted for or kept as a pending obligation. Separate
authored controls demonstrate composition with one selected fragment per family,
including renamed providers, changed observations and missing data. They are
outside the frozen measurement.

This experiment covers two explicit query forms, scalar thresholds and finite
scoped sets. It mines expression trees. Shared DAGs, temporal comparisons,
extrema and arbitrary records were outside scope. The fragment format adds
original semantic roles and executable typed frontiers to the representation.
The experiment was isolated from the production planner, reader and catalog.

## Reproduce

Run from the toolkit root with a new output directory.

```sh
node skills/learned-obligations/run.mjs /tmp/reproduce-sg-fragments
node skills/learned-obligations/export-evidence.mjs /tmp/reproduce-sg-fragments /tmp/sg-outcomes.sop
node --test skills/learned-obligations/experiment.test.mjs
node skills/learned-obligations/check-core.mjs
```

The last command checks the [fragment](fragment-core.sop) and
[evaluation](benchmark-core.sop) schemas and their artifacts using the upstream
checker. Its interchange conversion normalizes field spelling and encodes
embedded circuits and failure records as reversible UTF-8 base64. The original
artifacts retain native spelling. Each replay emits full original, extension,
plan and receipt traces locally.

The first prefit draft had ten distinct requests and was replaced before fitting.
Commit 0c6d63c froze the final circuits and catalogs. The first fit attempt
compared boxed native set observations with oracle arrays and incorrectly
rejected all 129 set candidates. An independently checked five-operation case
exposed the transport mismatch before held-out execution. Corrected fit
unboxed the accepted value, and the compiler checked matched output types.
The catalogs, source cases, budgets and grammar stayed fixed. The held-out
result was recorded with all fitted alternatives and the original budgets.
