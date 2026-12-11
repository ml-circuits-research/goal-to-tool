# Learning schematic decompositions from native proofs

This offline feasibility experiment uses independently evaluated finite source
records and accepted native receipts. It is outside the runtime tool registry.

The extractor starts at one supported terminal obligation in a full solved
run. It requires a separately supplied final-value verifier. It follows active
fact IDs back through the actual operation, selected call, accepted observation
and selected proof premises. It uses only read and pure operations with
scalar, typed fact slots. It keeps shared premises as shared nodes. A prior
context fact becomes a premise that would have to be supported again.

The first fragment abstains from derived guards, policy-modified calls,
non-positive facts, unresolved receipts, opaque record values and proof
structures it cannot reconstruct. It does not generalize those structures
by omitting their constraints. A verifier rejection also excludes an
engine-labelled solution. Unsupported or missing data emits no training
example.

The extractor checks each selected call against its installed contract. It
replays the declared prerequisite bindings over records present at the
invocation revision and requires the checked historical proof to name the
unique matching records. It also validates the observed effect and output
ports. Ambiguous historical support, unresolved ports, contract constants
inside fact roles, row-scoped ports, and opaque input values cause
abstention. This fragment requires the same nominal datatype throughout a
binding group and abstains on missing or extra contract fields.

The generalizer groups compatible ordered obligation graphs and replaces
concrete values with typed holes. A contract variable can link differently
named fact roles, several occurrences of an input, and anonymous typed
input or output ports. Equivalent substitute providers can rename ports.
This experiment preserves declared port order. Holes share a binding only when that link appears in
every checked example. The miner never uses value equality to discover links.
Recognition checks both contract-backed binding groups and their actual
values. Independent roles stay separate even if all their values coincide in
the training data.

The template contains no concrete source IDs, revisions, entities, values,
operation IDs, or provider names. It conforms to the closed
[proof schema](schema.sop) and cannot invoke a tool or establish a fact.
Recognition rejects unknown fields, malformed or orphan references, and
duplicate ownership before matching.

## Feasibility results

The [SOP assessment](assessment.sop) is checked against actual finite runs.
Six training runs cover two distinct chain shapes, four declared operator
signatures and three source/provider pairs. Eight held-out runs use four
disjoint pairs with renamed entities across the same two shapes. All eight
independently verified and matched their scheme. Three held-out runs use an
unseen fork with a shared prerequisite. All three verified through ordinary
planning, and neither learned scheme matched them. There were six distinct
operator signatures across all three extracted shapes.

The changed-intermediate control verifies against the current source value.
A mismatched revision breaks the shared-hole match. Missing data and a small
search budget are censored controls. A source that returned a wrong value
through otherwise valid contracts yielded an engine solution that the
independent evaluator rejected. A valid guarded run also abstained because
the experiment cannot preserve that guard yet. No public cases enter mining
or evaluation. Repeated examples within the same shapes provide little
evidence about the diversity needed to train a ranker.

A separate cross-role fixture trains on two source/provider pairs of one
schema. The two replay runs use a third pair with renamed providers and
ports, and one replay changes the source observation. Both independently
verified and matched. The scheme preserves five cross-role links spanning
entity, repeated owner, revision, source, and a separate shadow input. The
measurement and shadow coincide in both training examples but remain
independent in the held-out run. A missing source record and a foreign
revision are separate censored controls. The cross-role results do not add
evidence of generalization to a different proof family.

Run the experiment with `node --test skills/proof-schemata/proof-schemata.test.mjs`.

## Optional ordinary reactive search hint

Construct a deterministic prefix scorer with
`compileProofSchemeHint([templateSop])` and pass it as `branchHint` to
`planNext` or `runAgent`. This option is separate from the existing
six-feature `planIntuition` scorer and the relevance-store ranker.
`runAgent` forwards it only to primary reactive planning. Global planning,
source coverage, investigation and partial-frontier paths keep their
ordinary search.

The planner's existing admissible lower cost sorts first. The hint breaks
ties before the existing pending-count and insertion-sequence keys. Every
branch still goes through ordinary applicability, authorization, budget and
proof checks. A miss excludes an attempted action through ordinary
replanning and can leave other providers available.

The branch projection contains immutable anonymous nodes, typed roles and
ports, grounded flags, lower and declared costs, and equality links derived
from fresh contract variables. Ground values, source and revision IDs,
operation IDs and provider IDs do not enter the projection. Rules, guards,
writes, opaque terms, incompatible types, and unsupported contract
constants or port declarations receive no hint. The planner attempts at
most 512 projections per search and each covers at most 32 obligations
and 256 role or port entries. The bundled matcher accepts at most eight
schemes under a combined size limit. It scores a branch once when queued
and returns zero if matching needs more than 512 visits across all schemes,
including repeated visits through shared dependencies.
Unsupported, unmatched, invalid and throwing scorers yield zero for that
branch. Integrators supplying their own synchronous scorer are responsible
for bounding its computation. Search assessments report attempted,
positive, unsupported, invalid and capped hint counts.

### Paired zero-cost decoy search test

The 30-decoy fixture uses the same independently checked finite source,
goal, zero-cost main chain and search cap in both arms of each comparison. A prefix match
supplies search order only. Verified completion requires fresh live
observations. The test checks ordinary equality with neutral and throwing
hints, cycle and guard behavior, different provider costs, renamed ports,
changed and missing evidence, policy-forbidden alternatives and unchanged
fallback for an unseen proof family. It also checks that the planner still
solves after reaching the scoring cap.

| Per-invocation cap | Hint | Outcome | Cumulative expansions | Maximum per invocation | Median wall time |
|---:|---|---|---:|---:|---:|
| 38 | Off | Budget | 38 | 38 | 6.6 ms |
| 38 | On | Independently verified | 65 | 33 | 8.5 ms |
| 1,024 | Off | Independently verified | 129 | 65 | 8.9 ms |
| 1,024 | On | Independently verified | 69 | 35 | 8.6 ms |

Each median is from seven warm standalone Node runs, alternating order.
These timings include catalog, planner, and observation handling. The
low-cap off arm is censored and its wall time describes a different
outcome. A deliberately unhelpful score still reached the same optimal
high-cap result with 129 cumulative expansions. The high-cap guided run
reduced expansion work, but standalone repeats varied in which arm
had the lower wall time.

### Nonzero-cost controls

Two distinct compatible readers cost one each. The final operation costs
one, and the mixed case also includes a compatible closing operation
costing nine. A separate enumeration of the eligible finite provider
combinations established optimal cost two in both cases. Both arms solved
with the same independently verified value and optimal cost in every run.

| Available alternatives | Off → on cumulative expansions | Off → on median wall time |
|---|---:|---:|
| Equal nonzero costs | 9 → 9 | 2.5 → 2.6 ms |
| Mixed nonzero costs | 11 → 11 | 2.6 → 2.8 ms |

These seven warm alternated repeats show no search-work gain. The added hint was slightly slower here. A deliberately high score for the nine-cost
operation still selected cost two. The hint does not cover typed collection
obligations with lists or records, including the YAGO collection examples.
These finite controls establish no general speedup or natural-language gain.

For a broader curriculum, reuse the deterministic Horn and path
generators, their independent verifiers, and verified episode collection.
A source miss alone supplies no negative planning label. An unchosen
branch remains unlabeled unless independently refuted. Model fitting
would follow a separate diversity and attainable-headroom audit.

## Selected effect provenance

Set `captureContractProof: true` on `runAgent` to include declaration
provenance in the primary reactive plan and accepted observation records.
The report marks the opt-in with `contractProofCapture: true`.
Direct callers may also request the plan portion from `planNext`. The option
is off by default. It adds report metadata without affecting which tools are
eligible, how branches are ranked, or how receipts are validated.

A tool proof node records the selected zero-based provide ordinal, ordered need
patterns, and typed input, output and local ports. Integer variable labels
describe occurrences in the original declaration before grounding. They are
local to that declaration. The accepted observation records the actual ordered
need supports and the successful validation DFS assignments. Required
assignments and receipt coverage are separate: a single receipt fact can
satisfy more than one declared required observation.

The scalar miner checks this metadata against the catalog and revalidates the
accepted receipt. It binds the selected provide only when its original pattern
matches a unique declared observation and the corresponding accepted witness
supports the mined fact. Independent variables remain distinct when their
grounded values coincide. Ordinals identify declarations within a catalog and
do not become cross-provider scheme features. Reports without capture still
use the conservative historical single-fact check. Incomplete or ambiguous
captured provenance causes abstention. Capture does not cover global,
auxiliary, recovery or replayed execution, and the miner still excludes guards, mutations,
row-scoped outputs and non-scalar bindings.

A later experiment can admit explicitly registered, bounded nominal
collections without flattening order, deduplication or source scope. It also
needs to represent exact literal prerequisites such as
`enumerationComplete=true` and `scopeVerified=true` before it can claim coverage
of complete typed-obligation proof families.
