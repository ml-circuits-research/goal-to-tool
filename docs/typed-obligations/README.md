# Typed temporal collection obligations

A checked semantic-goal query can ask for every record at a temporal minimum or
maximum in a selected finite source snapshot. The projector accounts for each
original slot by wire and position. It binds ten scalar roles that identify the
snapshot, label, oriented relation, class, date field, comparison, boundary and
order. The projector returns the unchanged circuit, consumed and pending slots,
and diagnostics. It emits an executable request only when all original roles
are accounted for. Unsupported conditions such as an extra location or a
second temporal bound stay pending.

The root can use a declared frame to describe the target of its attached
relation. This stage accepts one relation, one named anchor, one class and one
day-precision window. The vocabulary keeps publication dates distinct from
creation and other dates. A source-authorized revision travels through the
internal location port and is separate from geographic semantics in the
original circuit. A native query binding establishes the exact anchor before
the wanted property evaluation. The declared anchor role accepts a checked
single-word scalar label or a reference with name slots. Both use the same
source identity query. Unconsumed modifiers and conflicting role references
leave the request open. A unique query can reuse a checked record in the same
snapshot. Competing active anchor IDs remain ambiguous.

[Closed vocabulary schema](../../skills/typed-obligations/schema.sop),
[example vocabulary](../../skills/typed-obligations/vocabulary.sop),
[transport types](../../skills/typed-obligations/types.sop), and
[provider-independent native goal](../../skills/typed-obligations/goals.sop).

## Source installation and execution

Install source-owned identity, enumeration, class and date providers through
`createObligationSource`. Each read declares a prerequisite for its own pinned
snapshot capability, using scalar source, revision and snapshot bindings. The
capability is usable through the existing catalog knowledge context. New
providers can share a snapshot contract without changing the goal declaration.
The source methods only receive the ports needed to perform their lookup. They
report observed membership or uncertainty, exact or imprecise dates, and
whether enumeration and scope were complete. Exact scope is relative to the
selected source, rather than a claim about all records in the world.

The class and time operators consume evidence for the same ordered collection.
Their outputs drive a separate intersection and recorded extremum. Missing
class/date rows remain unknown, except where the other condition independently
excludes the record. Calendar-invalid and year-only dates cannot become exact
days. The closure operator requires complete enumeration and verified scope,
recomputes the extremum and checks for unresolved members. Ties retain all
winners. A verified empty result requires the same closure evidence. A read
miss or partial observation can be followed by a compatible alternative in
the same executive run. No provider order is prescribed.

The optional Node workspace configuration accepts
`typedObligations: { providers, source, revision, vocabularyText }` or
`{ providers, getScope, vocabularyText }`. The last callback supplies the
trusted source and revision for the current turn. The normal chat session
retains observed identity, enumeration and scope in revision-bound state.
Changing the active revision selects a freshly grounded scope. The old
snapshot's facts remain isolated under their old keys. The request runs under
the native read-only execution constraint. A writer with compatible effects
remains ineligible. The final answer verifies the current root and accepted
scoped receipts. Source grouping or partial evidence can be rendered while
the requested result remains open.

The [source and operator tests](../../skills/typed-obligations/composition.test.mjs)
derive expected answers directly from authored finite records. They exercise
substituted providers, inverse relations, supplied evidence, misses,
incomplete enumeration, malformed records, cancellation and competing identity
values. Node integration uses those contract-defined reads with injected checked
circuits to isolate the planner. An exploratory language test on six authored
questions with the pinned `a83e942` reader in rVSS and brainVSS produced no
exact admissions across 12 readings. A consumer checker mismatch initially
rejected four root-relative circuits. After synchronizing the checker with the
pinned reader, all 12 passed form validation. The typed projector still left all
12 open because it could not establish a supported day constraint, and some had
additional structure or meaning gaps. No text repair was added. This is a
typed-SG and finite-source capability, with no measured natural-language or
public QA gain.

## Ordinary search baseline

Use Node v22 or later with the checkout dependencies installed.

```sh
node --test skills/typed-obligations/*.test.mjs
node scripts/typed-obligations-demo.mjs /path/to/new-evidence-directory
npm test
npm run verify
```

The matrix consists of three sequential repeats with ordinary planner search on
an authored snapshot. The cap is per invocation. The cumulative column sums
main planner expansions per run and excludes auxiliary frontier search.
Times are local end-to-end medians in milliseconds and include projection,
registration, finite reads, validation and serialization.

| Members | Provider families | Cap | Result | Calls | Cumulative expansions | Max in one invocation | Median ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4 | 1 | 4096 | 3 solved | 9 | 575 | 173 | 109.6 |
| 16 | 1 | 4096 | 3 solved | 9 | 575 | 173 | 148.8 |
| 64 | 1 | 4096 | 3 solved | 9 | 575 | 173 | 403.8 |
| 256 | 1 | 4096 | 3 solved | 9 | 575 | 173 | 1519.2 |
| 16 | 2 | 4096 | 3 solved | 9 | 3062 | 1311 | 226.1 |
| 16 | 3 | 4096 | 3 budget | 1 | 4100 | 4096 | 148.2 |
| 16 | 3 | 15000 | 3 solved | 9 | 11809 | 5081 | 460.7 |
| 16 | 4 | 15000 | 3 budget | 1 | 15005 | 15000 | 481.5 |
| 16 | 4 | 4096 | 3 budget | 1 | 4101 | 4096 | 152.2 |

All 18 solved results matched the independent evaluator. All nine budget cases
remained open after one identity lookup. This implementation uses an explicit
anchor query and snapshot prerequisites, so the input search problems differ
from the historical handoff prototype. The four-family control still exhausts
15,000 expansions in one planner invocation. No kernel optimization is part of
this baseline.

The [complete SOP export](evidence/complete/) includes the synthetic source,
original circuit, projection, task, catalog, bindings, initial facts, every plan
and observation, support trace and final facts. The [budget](evidence/budget/)
and [incomplete](evidence/incomplete/) reports retain their actual terminal
dispositions. The runner exports the full traces of both outcomes as well.
[Matrix in SOP](evidence/matrix.sop).

The implementation materializes up to 256 members. It does not cover arbitrary
joins, nested aggregation, larger paged collections or world-level absence.
Browser bundles were not built or tested in this server-first stage.

See [Grounded fact sharing experiment](grounded-fact-sharing.md) for the
optional planner experiment and the paired results under unchanged search caps.

## Calendar component binding

The [calendar-day tool](../../skills/calendar-day/README.md) lets the planner
normalize checked month, day and year values before asking for the same
collection-extremum fact. The original circuit and slot accounting are
retained. The presenter requires matching active normalization evidence and
the bound final fact. An unsupported time representation remains pending.

The original six authored questions were rerun unchanged through both pinned
`a83e942` Node readers. Four of 12 readings produced verified source answers
(previously zero were admitted). The four are the two month-name questions in
both readers. The remaining eight readings include the arithmetic-shaped ISO
representations, an extra-location question without a supported exact day,
and a count question outside this extremum contract.

A separate eight-question authored set exercised four valid month-name dates,
an impossible date, a location constraint, a month-only date and an
arithmetic-shaped ISO reading. Across both readers, ten of 16 readings
reached calendar normalization. Eight completed, with all eight results
matching the independent finite-source evaluation. Two impossible dates kept
the bound open. The remaining six never entered the typed route. Neither
set used public evaluation questions. Run the persistent ordinary Node
regression from the demo with `SOP_NLU_CONFIG` set to the pinned local reader
descriptor and the test file `tests/typed-obligations-node.test.mjs`.
