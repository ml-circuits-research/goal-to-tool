# Relevance from an external store: indexed selection, budgets, and ranking

The [relevance-store.mjs](../../knowledge/relevance-store.mjs) implementation links the external store to the trained `intuition-relevance` model. It searches by selectors on concepts and roles, forms a bounded collection of distinct facts, and applies the model to this collection. The total number of facts in the store is not an argument of the model.

There are three distinct results: **the retrieved facts**, **the order proposed by the model**, and **the evidence later obtained by the solver**. This adapter produces the first two. A high score is not evidence, a calibrated probability of truth, or a certificate that no other relevant premise exists.

## 1. Its place in the architecture

```mermaid
flowchart TD
    G["Obligation and missing premises"] --> S["Select by concept and role"]
    S --> D["Indexed store, one snapshot"]
    D --> P["Bounded collection of unique premises"]
    P --> M["Features and trained model"]
    M --> V["Symbolic verifier or planner"]
    V -->|"Missing premise"| S
    V -->|"Verified proof"| R["Supported result"]
```

The `enumerateRetrievalFrontiers` in [retrieval-frontiers.mjs](../../knowledge/retrieval-frontiers.mjs) can produce patterns from the objective and the preconditions of tools/rules. The host selects the useful patterns and passes them to the adapter. The model can prioritize the facts actually found; it cannot recover by scoring a premise that the selectors did not bring.

This is a standalone adapter. The chat wrapper decides when to call it, which results to verify, and which facts to accept into the executive state. The adapter does not change history, does not implicitly integrate the retrieved facts, and does not declare the goal resolved.

## 2. The fact schema and explicit conversion into candidates

For the graph example, the canonical schema can be:

```sop
@edge fact.spec concept="edge" mode="state"
@edge_id fact.slot fact=$edge role="edgeId" datatype="string" required=true
@edge_from fact.slot fact=$edge role="fromNode" datatype="string" required=true
@edge_to fact.slot fact=$edge role="toNode" datatype="string" required=true
@edge_cost fact.slot fact=$edge role="cost" datatype="integer" required=true
@edge_key fact.key fact=$edge role="edgeId" order=1

@ab kb.fact concept="edge" edgeId="ab" fromNode="a" toNode="b" cost=1
@bz kb.fact concept="edge" edgeId="bz" fromNode="b" toNode="z" cost=1
@ab_source kb.evidence fact=$ab observedAt=100 source="fixture"
@bz_source kb.evidence fact=$bz observedAt=100 source="fixture"
```

The schema is loaded separately as a catalog, and facts are imported into the store through the import API. The store returns its record ID, the canonical fact, the source, and the observation moment. The `toCandidate(record, {goal})` callback performs the next conversion, documented by the application:

| Canonical element | Ranking element | Meaning |
|---|---|---|
| The record ID | `candidate.id` | Stable identity in this store. |
| `concept="edge"` | `candidate.concept="edge"` | The structural family known to features. |
| `fromNode` | `candidate.roles.from` | Departure node. |
| `toNode` | `candidate.roles.to` | Arrival node. |
| `cost` | `candidate.roles.cost` | Non-negative local cost, if the domain defines it that way. |
| Registration source. | `candidate.source` | Provenance, also preserved in the original record. |

The callback is synchronous and deterministic, has a versioned `mapperId` and may return `null` for a fact type it does not represent. The number of such exclusions remains in the report. Two distinct facts cannot receive the same `candidate.id`.

This conversion is not an assumption that every relation in every domain means `from/to`. For Horn rules, the domain adapter can build `concept="rule"`, `roles.head` and `roles.body`; for assertions, `concept="assertion"` and `roles.atom`. The roles used by the extractor are defined in [features.mjs](../../lib/intuition/features.mjs). A concept unknown to training remains a new case for the model, and the results must be verified symbolically.

## 3. Full SOP request

`retrieveText` uses the `store.packet` schema and the structural carriers `semantic-goal.info` already present in [fact-store.mjs](../../knowledge/fact-store.mjs). `operation="relevance-query"` identifies the request. This is the adapter's internal message; `goal` is the feature projection of the obligation in progress, obtained after analyzing the user's semantic-goal circuit.

The example looks for edges leaving `a` and edges arriving at `z`, with at most four pages and 1024 records examined in the index windows:

```sop
@packet store.packet operation="relevance-query" status="request" payload=$store_value_1
@store_value_1 semantic-goal.info concept="value-record" quantity=4 theme=$store_value_2 theme=$store_value_7 theme=$store_value_23 theme=$store_value_29
@store_value_2 semantic-goal.info concept="value-field" property="goal" theme=$store_value_3
@store_value_3 semantic-goal.info concept="value-record" quantity=3 theme=$store_value_4 theme=$store_value_5 theme=$store_value_6
@store_value_4 semantic-goal.info concept="value-field" property="concept" theme="path"
@store_value_5 semantic-goal.info concept="value-field" property="start" theme="a"
@store_value_6 semantic-goal.info concept="value-field" property="target" theme="z"
@store_value_7 semantic-goal.info concept="value-field" property="selectors" theme=$store_value_8
@store_value_8 semantic-goal.info concept="value-list" quantity=2 theme=$store_value_9 theme=$store_value_16
@store_value_9 semantic-goal.info concept="value-item" quantity=1 theme=$store_value_10
@store_value_10 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_11 theme=$store_value_12
@store_value_11 semantic-goal.info concept="value-field" property="id" theme="outgoing-a"
@store_value_12 semantic-goal.info concept="value-field" property="pattern" theme=$store_value_13
@store_value_13 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_14 theme=$store_value_15
@store_value_14 semantic-goal.info concept="value-field" property="concept" theme="edge"
@store_value_15 semantic-goal.info concept="value-field" property="fromNode" theme="a"
@store_value_16 semantic-goal.info concept="value-item" quantity=2 theme=$store_value_17
@store_value_17 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_18 theme=$store_value_19
@store_value_18 semantic-goal.info concept="value-field" property="id" theme="incoming-z"
@store_value_19 semantic-goal.info concept="value-field" property="pattern" theme=$store_value_20
@store_value_20 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_21 theme=$store_value_22
@store_value_21 semantic-goal.info concept="value-field" property="concept" theme="edge"
@store_value_22 semantic-goal.info concept="value-field" property="toNode" theme="z"
@store_value_23 semantic-goal.info concept="value-field" property="budgets" theme=$store_value_24
@store_value_24 semantic-goal.info concept="value-record" quantity=4 theme=$store_value_25 theme=$store_value_26 theme=$store_value_27 theme=$store_value_28
@store_value_25 semantic-goal.info concept="value-field" property="maxPages" theme=4
@store_value_26 semantic-goal.info concept="value-field" property="maxExamined" theme=1024
@store_value_27 semantic-goal.info concept="value-field" property="maxCandidates" theme=128
@store_value_28 semantic-goal.info concept="value-field" property="maxMillis" theme=200
@store_value_29 semantic-goal.info concept="value-field" property="rankLimit" theme=8
```

The response keeps the same envelope with `status="ok"` for the successful message exchange. The payload separately contains `status`, which may be `partial` if the budget did not allow completing the selection or ranking. The payload, the continuation and all public values are represented through SOP wires; the format does not require data files in a second notation.

## 4. API and precise budgets

Factory: `createStoreRelevanceRetriever({store, model, toCandidate, mapperId, catalog, clock})`. `store` provides the `query(pattern, options)` contract of the existing store. `model` is loaded from SOP via `loadModel`; the adapter copies its weights from the source. `catalog` enables schema validation and deduplication by the declared keys of state facts. In the absence of a catalog, identity is the full content of the normalized fact. `clock` is optional and must be monotonic; by default it uses `performance.now()`.

The methods are `retrieve(request)` for code integration and `retrieveText(requestSop, {signal})` for SOP messages. The request contains `goal`, `selectors`, optionally `budgets`, `rankLimit`, `continuationText` and the cancellation signal in the native API. Between 1 and 128 different selectors are accepted, each with a bound concept and ground values for the present roles.

| Budget | Default | Unit and effect |
|---|---:|---|
| `maxPages` | 8 | `query` attempted calls in this invocation. |
| `maxExamined` | 4096 | Total rows in the candidate windows of the index in this invocation. |
| `maxReturned` | 1024 | Records returned by pages in this invocation, including duplicates. |
| `maxRecords` | 1024 | Distinct facts retained cumulatively, including those excluded by the mapper. |
| `maxCandidates` | 512 | Candidates retained cumulatively; at most 10000 and at most `maxRecords`. |
| `pageSize` | 128 | Records requested in a page; reduced to the remaining budget. |
| `pageExamined` | 512 | Maximum window for examining a page; reduced to the remaining budget. |
| `maxMillis` | 200 | Cooperative deadline of the invocation. |
| `maxRecordBytes` | 65536 | Maximum canonical size of a received record, checked before conversion. |
| `maxPoolBytes` | 4194304 | Maximum canonical size of the retained facts, candidates and their bindings. |
| `maxCheckpointBytes` | 16777216 | Maximum SOP size of a continuation read or emitted. |
| `rankLimit` | 32 | How many ordered candidates are returned; it does not reduce the collection retained downstream. |

The first three budgets renew on each invocation. Collection limits also apply to data restored from continuation. Thus, a continuation does not allow hidden accumulation of millions of facts in the model's memory.

The deadline cancels via `AbortSignal` cooperative I/O. A synchronous SQLite call, a synchronous mapper, or features/ranking computation cannot be interrupted by the timer mid-JavaScript-instruction. If any of these sections or serialization exceeds the deadline, the report records the observed time and `stopReason="time_budget"`. A strict latency ceiling requirement calls for isolating these sections in a killable worker/process. The finite page and collection sizes remain mandatory in that case as well.

## 5. Executed steps and continuation integrity.

1. The adapter validates the request and binds the continuation via SHA-256 to the goal, selectors, mapper version, identity schema, and the exact model source.
2. Pick the next incomplete selector by rotation. A general request does not consume all pages before more precise selectors get a chance.
3. The first page fixes the snapshot. Subsequent pages send the snapshot and the selector-specific cursor. A different snapshot, an unmoved/cyclic cursor within the same window, or a cursor that does not match the query is rejected.
4. Check the reported limits, the schema, and the match of each fact with the selector. Deduplicate by canonical identity, keep the source and the selectors that retrieved the fact, and reject incompatible values for the same identity within the same snapshot.
5. Convert only the new facts and check the collection limits. A page is committed atomically: if it does not fit in the memory budget or time expires during conversion, the cursor is not advanced past an eliminated portion. A restart with a sufficient budget re-reads the page.
6. Build features over the entire retained collection and call `rankCandidates` with the trained model. The local graph for features is the collection's graph, not the global database graph.
7. Emit a report and a SOP `operation="relevance-continuation"` continuation. The restart revalidates and reconverts the candidates to verify their agreement with the facts and the current mapper.

The SQLite store binds each cursor opaquely to the store ID, generation, and query signature; see [fact-store-sqlite.mjs](../../knowledge/fact-store-sqlite.mjs). A change of store between pages produces `stale_cursor`. The adapter does not then automatically mix old facts with the new generation; the host restarts acquisition.

The continuation is an application checkpoint, intended for trusted storage. The digest binds the parameters, but it is not a MAC and does not authenticate the author of the entire payload. For continuations returned by untrusted clients, the host keeps the checkpoint server-side or adds authentication before accepting it. A manually edited claim that a selector is complete must not be accepted.

An already fully retrieved pool can be reordered with a larger `rankLimit` without I/O. In that case `coverage.snapshotValidated=false`: the report describes the retained snapshot, without claiming that it is still the current generation. The freshness of the external source is not inferred from this generation; it is evaluated separately from `record.observedAt` and the source contract.

## 6. How to read the report.

| Field | What it certifies |
|---|---|
| `complete=false`, `coverage.globalComplete=false` | The adapter does not certify the exhaustiveness of global knowledge. These values are intentionally false even when all queries have completed. |
| `coverage.selectorsComplete` | All explicit selectors reached the end in the indicated snapshot. It does not mean that the selectors include all necessary premises. |
| `coverage.rankingComplete` | Features and scoring were computed for the entire retained collection. |
| `coverage.returnedAllCandidates` | The result contains all retained candidates, without truncation via `rankLimit`. |
| `coverage.excludedRecords` | Retrieved facts that the mapper explicitly refused to represent. |
| `candidates` | Candidate, score, rank, original record, canonical identity, and provenance selectors. |
| `records` | The original records corresponding to the returned candidates. |
| `accounting` | Pages attempted/reported, rows examined/returned, duplicates, and per-stage times. |
| `stopReason` | The budget that stopped the work; it is not translated into "no solution exists". |
| `continuationText`, `resumable` | The state required for a resume that preserves the snapshot and cursors. |

On timeout, the exact cost of an unanswered page is unknown. `unreportedExaminedUpperBound` and `unreportedReturnedUpperBound` retain the limits requested for that page; zero values in the reported counters do not mean the server did no work. If the backend ignores its own budget contract, the client cannot prove how much internal I/O it performed.

`maxCheckpointBytes` may block the export. In this case `resumable=false`, continuation is absent and the recommendation is to resume acquisition with an adequate budget. No cursor is provided from which previously retained facts would disappear.

## 7. Actual cost: index, transfer, features, model

The SQLite implementation chooses exact identity when all keys of a state fact are bound. Otherwise it uses a concept index or a role anchor. Before residual filters, it materializes a window limited to `maxExamined`. For anchor selection, it checks at most 33 entries for each bound role; these probes, index navigation, and residual checks are not counted as rows of the window. The `examined` counter is not a count of all SQL operations or disk pages.

A very common role may cause the concept index to be used. This produces empty, but finite, pages before the relevant results. The test with 60 initial mismatching edges and 40 matching edges verifies this behavior and resumption without losing matches. An incomplete empty page does not justify the absence of a fact.

Each page also incurs the cost of reading, SOP decoding, validation, copying, and deduplication of data. `maxRecordBytes` verifies a record after receipt/decoding; it does not replace an HTTP response size limit at the server or transport level. The server contract must enforce the same limits before producing a large response.

The demonstration model has 32 features, 24 hidden units, and 817 parameters. For each candidate, the network performs 768 products in the hidden layer and 24 in the output layer, plus activations and additions. This is only the scoring cost. Extraction builds local graphs, proximities of up to four steps, role and term overlaps; then ranking costs according to the number of candidates. The reference implementation copies and recomputes the collection size when committing pages, so many small pages can increase the overhead cost. This cost remains bounded by pages and by the collection size, but must be measured in the application.

Therefore, a useful benchmark reports query time, conversion, ranking, and checkpoint time separately, along with database size, selector selectivity, and warm/cold cache. Neural network latency alone does not represent the latency of retrieval from a database with millions of facts. The adapter does not call `store.info()` on the query path; it does not count the entire database to select a few facts.

## 8. Controlled widening and intermediate responses

For the `a → z` goal, the initial selection may return `a → b` and `y → z`. The verifier determines that a link between frontiers is still missing. The host can correctly state: "I found an edge from a to b and an edge from y to z. I have not verified a path from b to y." It then adds selectors for `fromNode="b"` and `toNode="y"`, within a new budget. This is a step guided by the structure of the problem, with premises retained and an explicit gap.

There are three distinct operations:

- Increasing `rankLimit` retrieves more candidates from the same collection. It helps if the proof exists in the pool but was cut off by the initial selection.
- Pagination continuation enlarges the collection for the same selectors and the same snapshot. It helps if the premise lies beyond a pagination frontier.
- Adding selectors changes the search area. A new acquisition is started, since the previous continuation is bound to the original selectors. The host can compare the results, but does not assume the same generation without verification.

The `widening` list proposes these operations; it does not execute them without the host's budget. Neither budget exhaustion nor poor ranking becomes proof of impossibility.

## 9. Millions and billions of facts

The implemented architectural limit is real: the model sees a finite collection retrieved through an index, and the selection of a request does not require scanning the entire global database. The tests of this module use real SQLite and verify a case with 1003 facts, three distinct results, and four records examined across the two overlapping queries. This verifies the protocol and the selectivity of the case; it does not demonstrate performance at one billion facts.

On a large distributed store, the application must provide a backend that preserves the contract: routing to partitions by tenant/concept/key, suitable indexes, bounded pages, canonical identities, and a coherent snapshot. The current adapter assumes a single logical store and a single snapshot token. It does not implement routing across shards, distributed snapshots, or a global vector index. An external service can hide these behind the same contract, with its own guarantees and measurements.

In the browser, the same adapter uses `createRemoteFactStore` and the SOP transport; SQLite runs on the server. The module does not copy the store into the browser. In Node it can call `openSqliteFactStore` directly. The separation allows changing the backend without changing the ranking algorithm or the public circuits, as long as the new backend respects the contract and the budgets.

## 10. Verification

```sh
node --test tests/v7-relevance-store.test.mjs
```

The tests verify SQLite queries and trained model scores, deduplication, rotation, empty pages, distinct limits, request/model/mapper-bound continuations, changed snapshots, locked cursor, identity conflicts, atomic rollback of pages, timeout, SOP transport, and invalid entries. Score comparison applies `rankCandidates` directly to the collection actually retrieved; it does not replace the model with a predetermined ranking.
