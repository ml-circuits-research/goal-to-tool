# Relevance selection architecture

## 1. The model's place in the loop

A billion-fact base is not passed to the model on every request. An index first selects a finite batch, by concepts, identities, roles, sources and the current obligation frontier. The model ranks that batch. The executor verifies premises and results, and a proof failure may require widening the batch or another query.

`createCandidateIndex` is a reference implementation for local batches. It builds inverted lists of identities and performs an exploration with neighbor, hop and examined-candidate limits. The test adds 10.000 facts unlinked to the goal and verifies that retrieval does not scan them. The index is built entirely in memory; it is not the backend for a billion facts. In the application, the same boundary can be fed by `knowledgeStore` and the existing nominal indexes.

Mandatory filters — permitted source, freshness, access, polarity and type compatibility — are applied by the symbolic components. Ranking must not relax them. Likewise, a top-k selection cannot be used to prove a universal claim or the absence of a result from the entire source.

## 2. What v1 computes

`features.mjs` builds 32 bounded features, identical in training and inference: lexical overlap, common identities, roles, head-to-target matching, apparent availability of premises, candidate type, cost, polarity and proximity in the batch graph. Forward/backward distances are limited to four edges. For a rule with multiple premises, the relaxed graph ignores the conjunction during distance computation; the Horn verifier applies it afterwards.

The model therefore already receives structurally produced symbolic features. It does not learn language analysis, graph discovery or predicate semantics from scratch. It learns a numeric ranking function over this profile. The candidate identifier, split, generator family, label and proof list are not features. Tests change these fields and rename entities, verifying representation preservation.

The network is an MLP with 32 inputs, 24 `tanh` units and a sigmoid output: `32×24 + 24 + 24 + 1 = 817` parameters. The score is used for ranking; it is not a calibrated probability of truth. The SOP loader checks the matrix shape, feature version, row uniqueness and finite values. The model has an explicit version and remains fixed for the duration of a run.

Computation is portable in Node and browser, without inference libraries. The data of a batch is traversed to build local neighborhood indexes, then each candidate receives its vector and MLP score. Cost is tied to the supplied batch, not the entire base. Final sorting is stable; candidates with the same score keep their initial order.

## 3. Why a strong symbolic selector also exists

The `symbolic-corridor` baseline uses the same four-hop distances. A rule/edge has priority when all its sources are accessible forward and its destination can reach the target backward; a claim has priority if it enters the reverse frontier. Negative polarity is separated, and cost refines the order.

This baseline avoids an artificially favorable comparison for the network. It wins on short validation and loses badly as depth increases; the learned model has a different trade-off. Both can miss an essential premise. The criterion for the application is the rate of goals actually proven under budget and preservation of the required proofs, not just the average candidate score.

## 4. Recommended extension for large corpora

A next stage could have a fact encoder and a goal encoder, trained contrastively. Facts are encoded offline or on change; the goal is encoded online. A 64-component binding vector can combine concept, role, and value, instead of a simple word string. A hash vocabulary of 16.384 items with 32-component embeddings would have approximately 524.288 coefficients before projection. This is a proposed design, not the model trained in this delivery.

Vector retrieval would produce additional candidates, merged with the mandatory symbolic candidates, then a structural reranker would order the batch. Identifiers, versions, and sources must remain attached to the vectors. Deletions and semantic changes invalidate embeddings and cached results. An ANN may miss relevant neighbors; the widening mechanism and exhaustiveness control remain necessary. [The Faiss documentation](https://faiss.ai/) and [index types](https://github.com/facebookresearch/faiss/wiki/Faiss-indexes) describe the trade-offs between memory, speed, and accuracy for such backends.

As a simple capacity calculation, one billion vectors of 64 float32 numbers would occupy 256 GB for raw values alone, before identifiers and the index. Reducing to one byte per component would mean 64 GB raw. These numbers are not measurements of the project. The backend, compression, and distribution must be chosen according to the workload; the browser can keep a local cache and use an SOP service for the global corpus.

## 5. Link to solving heuristics

Premise selection and action selection are different tasks. The former estimates what information can contribute to the goal. The latter can estimate progress, remaining cost, or the value of a question. A future policy network should learn from verified transitions and real costs, with distinct evaluation. The current score is not an admissible heuristic for A* and does not justify an optimality guarantee.

The network can guide the exploration order, and the verifier establishes what was obtained. When the batch is insufficient, the correct answer is "not established from the current selection", followed by widening or clarification. Recording this outcome provides data about the utility of the selection without turning the failure of a limited search into a falsity label.
