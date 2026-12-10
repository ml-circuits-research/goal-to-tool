# Review and consolidation v7

## Delivered result

V7 adds a default library of **100 implementations**, composition through the existing contracts, conversational workspace, reliable search, an effectively trained relevance model, and infrastructure for feedback and offline retraining. **100/100 integration cases pass**, through 131 of real calls. The algorithms are not canned answers for the test identifier.

The code, schemas, catalog, models, and data are in the package. Human documentation is only in `docs/`. Requests, observations, reporting, the model, the dataset, and public checkpoints use SOP. The upstream semantic-goal schema remains the one fixed by hash in the project.

## Defects found and remediated

| Defect | Change | Verification |
|---|---|---|
| AC-3 did not reschedule arcs correctly when there were multiple constraints on the same pair | Correct propagation for all affected relations | Comparison against enumeration of finite assignments |
| A bounded result could use overly firm negative phrasing | `partial`, `unknown` properties, limits, and distinct certificates | Horn, CSP, graphs, abduction |
| The renderer's response could be confused with problem solving | Outer state `progress` and SOP `thinking.response` | Multi-turn search, including restart |
| A conversational correction could leave a reusable read | Revision in preconditions and invalidation of read receipts | read → write → read → trace, with the new value |
| A retrieval mapping lost the polarity of a premise | `sign` canonical, explicit mapping, verification against the original premises | The negation of the target does not prove it; `known` clues do not become facts |
| The information gain accepted duplicates within the same partition | Validation of coverage, disjointness, uniqueness, and finite arithmetic | Invalid partitions rejected |
| Parallel edges could produce an invalid frontier on resumption | Same minimum-cost convention in search and verifier | Small frontier, parallel edges, restart |
| Restart changed the active task for `Continue` | Persistence of the active identifier | Two jobs, continuing the selected one |
| The job sequence could allow overwriting an ID | Validation of counters and uniqueness before commit | Inconsistent snapshot rejected atomically |
| Checkpoint/callbacks could consume time before dispatch | Recheck before call and withdrawal of the unshipped reservation | Zero calls after expiration; uncertain effect retained and reconciled |
| Validation counted conversation episodes as independent groups | Distinct groups in metadata, evaluation, and gate | Two episodes from one group do not satisfy the threshold of two groups |
| Catalog loading repeated traversals and validations on each turn | Ownership index and catalog prepared, with isolated instances | A policy or transition modified in one run does not contaminate another run |

The engine review and skill testing were done separately from the implementation of the respective components. The exact results of the final suite are in the [verification report](verification.md) and in the [test output](test-output.txt).

## How general is the verified mechanism

The same executive resolves goals about logic, computation, graphs, constraints, decisions, and discussion. It links declared premises and results, selects the next call, validates the observation, and reevaluates obligations. Proven compositions include three-step Horn, three-step CSP, probabilistic update followed by action selection, and conversational reads after state mutation.

The generality of the composition algorithm is distinct from the semantic coverage of the catalog. The new function must have a contract, binding, and knowledge about inputs/effects. A coding agent can produce these artifacts from code and documentation and test them before registration. The default catalog does not claim automatic understanding of any new concept.

For chat, the history can be queried and the workspace reviewed. An archived task does not become an instruction merely by being read. Corrections, hypotheses, and accepted facts have different states. The delivered resumable continuation is for pathfinding; other solvers can expose their own continuations through the same observation boundary.

## What the trained model demonstrates

The model has 817 parameters and runs in JavaScript on CPU. The data contains 570 synthetic problems, across three verification families. The MLP and the linear baseline have the same test results at budget 24: recall 96,53%, verified goals 79,17%. The strong symbolic corridor has a different tradeoff and wins on shallower validation. The gate rejects promoting the MLP over the current linear baseline.

The useful result is the demonstration of the complete infrastructure and the fact that premise selection changes the proportion of problems solved under the same budget. This is not a demonstration of universal network superiority. The [training report](../intuition/training.md) preserves baselines, splits, negative cases, and the boundary of symbolically constructed features.

## Observed scaling

The test with **1.000.000 facts** uses real SQLite, the catalog of 100 tools, an explicit problem selector, the neural model, and three Horn proof demonstrations. It retrieved 56 candidates, selected 24, and independently verified the proof. The median full-trace time was 105,673 ms, with six probes after two warmups, on the documented environment.

This probe verifies a selective workload with an appropriate index. It does not measure a billion-fact source, thousands of concurrent users, or queries without anchors. The [performance report](performance-v7.md) separates the costs, and the [retrieval architecture](../architecture/relevance-at-scale.md) explains what remains the responsibility of the external backend.

## Extensions prepared for development

The existing skill `sop-add-knowledge` is extended for diagnosing missing capabilities, cognitive tools, continuations, and proofs. `sop-train-intuition` guides source selection, adapters, verified labeling, per-conversation separation, and offline evaluation/promotion. The procedure is exercised on a new weighted-mean function and on a real demonstration feedback log; the report is in [independent integration](../knowledge/weighted-mean-integration.md).

Subsequent extensions are validated with their own contracts and cases. For external corpora, preserve provenance, schema version, license, and source hashes. For conversation data, preserve only application-authorized material and separate groups before training. For a new formalism, add the verifier first and only then the learning labels.
