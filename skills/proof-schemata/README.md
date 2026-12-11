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

## Ordinary search integration proposal

An optional hint can order the ordinary planner's partial proof candidates
when their existing admissible lower costs tie. A candidate would expose
typed pending and established obligations, anonymous role equivalences,
grounded-input status and declared costs. A bounded deterministic matcher
would score whether an abstract scheme extends that partial proof without
losing a required role. Unsupported shapes get no score.

All branches retain the current applicability, authorization, proof and
budget rules. Alternative branches stay in the queue. An observed miss still
excludes only the exact failed action by the existing replanning protocol.
The experiment does not add that hook. A paired test would first need to
show improved search work or completion at the same cap with many eligible
alternatives and unchanged source verification. Model fitting would follow a
separate corpus-wide diversity and attainable-headroom audit. The existing
six plan-ranking features and the relevance-store scorer serve different
purposes. For a broader curriculum, reuse the deterministic Horn and path
generators, their independent verifiers, and verified episode collection.
An unchosen branch remains unlabeled unless independently refuted. A source
miss alone supplies no negative planning label.

The cross-repository [review handoff](https://github.com/ml-circuits-research/nlu-demo/blob/main/fail-proposal/schema-learning-handoff.md)
records the current limits, the proposed search hook, deterministic learning
environments, experiment status and the upstream checker dependency. The
[diagnosis guide](https://github.com/ml-circuits-research/nlu-demo/blob/main/fail-proposal/planning-diagnosis.md)
separates language reading, obligation compilation, source evidence and search.
