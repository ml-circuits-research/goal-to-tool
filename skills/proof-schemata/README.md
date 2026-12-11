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

The generalizer groups compatible ordered obligation graphs. It preserves
fact concepts, datatypes, roles and links. It replaces actual values with
typed holes. Two occurrences of the same role share a hole only when their
values agree across every example. Agreement is a structural hypothesis.
A new example can separate coincidental equalities. It emits no source IDs,
revisions, entities, values, operation IDs, or provider names. Its output
conforms to the closed [proof schema](schema.sop) and cannot invoke a tool
or establish a fact. Recognition rejects unknown fields, malformed or orphan
references, and duplicate ownership before matching.

Equal values in differently named roles do not share a hole. The
characterization test shows that the matcher still recognizes a scheme if a
parent entity and child anchor that previously agreed later diverge. A scheme
used in live search would need contract-backed cross-role dataflow links and
fresh unification checks. Merging all equal observed values would also join
coincidental equalities and is insufficient.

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
separate corpus-wide diversity and attainable-headroom audit.

The cross-repository [review handoff](https://github.com/ml-circuits-research/nlu-demo/blob/main/fail-proposal/schema-learning-handoff.md)
records the current limits, the proposed search hook, deterministic learning
environments, experiment status and the upstream checker dependency. The
[diagnosis guide](https://github.com/ml-circuits-research/nlu-demo/blob/main/fail-proposal/planning-diagnosis.md)
separates language reading, obligation compilation, source evidence and search.
