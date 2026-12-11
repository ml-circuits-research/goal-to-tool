# Typed semantic-goal root projection

The generic projector with the existing learned set and count methods verified
**40 of 40 held-out requests across five source variants each**. Both controls
verified **0 of 40**. There were no false-verified outcomes or exceptions.
The controls left the root meaning unexpanded and submitted no native requests.

| Result | Legacy selected projector | Generic atoms only | Generic atoms and learned methods |
|---|---:|---:|---:|
| Verified episodes | 0/200 | 0/200 | 200/200 |
| Verified on every contrast | 0/40 | 0/40 | 40/40 |
| Open during projection | 200 | 200 | 0 |
| Native calls | 0 | 0 | 2,600 |
| Cumulative native expansions | 0 | 0 | 1,815,600 |
| Median projection time | 0.196 ms | 3.327 ms | 3.654 ms |
| Median native time | — | — | 156.46 ms |

The selected arm consumed all 18 original slots per episode. It applied a
learned set method to each group, one declared intersection operation, and a
learned canonicalization-and-count method at the previously unsupported root.
Each proof used 13 actual calls at total cost 13, with 9,078 cumulative planner
expansions. The maximum for an individual planning invocation was 2,048, the
preregistered cap. Counts ranged from zero to four. Every unchanged original
had at least three distinct independently evaluated counts across revisions.

[Per-case evidence](outcomes.sop) retains all terminal values and statuses,
timings, costs, projection diagnostics, native work, chosen-call proof
subtrees, final support and scoped observations with original receipt hashes.
The [protocol](PROTOCOL.md), [frozen circuits](frozen.sop),
[declared atoms](atomic.sop), and [unchanged selected methods](../compression/selected.sop)
authenticate the evaluated inputs. The original fit reproduced its full
58-method library byte for byte after extracting the shared portable decoder.
The published v3 and v4 artifacts remain unchanged.

## Boundaries

The portable projector matches the checked original node and its slots.
Declared operation signatures come from installed tool handles and typed
variable links in effect and prerequisite patterns. Compatible providers bind
afresh in native search. The generic atoms-only arm cannot establish set
cardinality. The existing native count takes a canonical list, so a method must
establish canonicalization over the arbitrary set frontier. That prerequisite
also applies when an individual source intersection happens to be sorted.

The adapter expects scoped native facts with source, revision, job and value
fields, and derived input facts for query operands. It leaves scalar-to-scalar
source-read chains, guards and ambiguous applicable methods unresolved.
Unconsumed clauses or incompatible query types produce pending records and no
native request. The experiment covers one new composition family with a finite
source with complete entity relation, class and numeric records for every
scope evaluated. Missing-attribute semantics and real-world completeness
remain outside the measurement. There were no natural-language or public
questions. The normal chat session pins
its catalog before per-turn projection, so it cannot directly accept the
temporary per-request rules. This experiment uses ordinary Node execution with
a checked catalog extension. It leaves session, planner and production
catalog unchanged. The scoped value interface uses bounded declared datatypes,
source and revision strings at most 2,048 characters, and explicit query
dependencies. The projection bounds are 64 input nodes, depth 32 and 1,024
projection work units. The primary replay ran at commit `12bca1f`. The harness
now passes only source and revision to both projectors. Regression tests
compare all 600 resulting projections to the earlier call shape, preserving
the primary outcomes and timings.

## Reproduce

From the toolkit root, with a new output directory:

```sh
node skills/learned-obligations/root-projection/run.mjs /tmp/reproduce-root-projection
node skills/learned-obligations/root-projection/export.mjs /tmp/reproduce-root-projection /tmp/root-outcomes.sop
node skills/learned-obligations/root-projection/check-core.mjs
node --test skills/learned-obligations/root-projection.test.mjs
```

The complete local replay includes raw native receipt circuits and full plan
texts. The focused tests cover the original comparison, set and count roots,
source and provider changes, missing and denied observations, exact slot
retention, ambiguity, cycles and standalone portability under a Node loader
that rejects builtin imports.
