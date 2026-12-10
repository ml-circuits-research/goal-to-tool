# Indexed knowledge, external storage, and incremental inference

This extension separates the **knowledge store** from the **active execution memory**. The store can hold many facts; the engine brings in only the pages required by the relevant conditions. The knowledge thus brought in passes through the same schemas and update mechanisms as tool observations.

In-memory indexes, a persistent SQLite store, and an HTTP protocol with SOP messages are implemented. The protocol client is an ES module that works in Node and in the browser. The SQLite backend uses the `node:sqlite` module; the v4 verification used Node 22.16.0. The browser accesses the service without loading the entire store and without importing the Node module.

## Current storage contract

Internal facts can also be `kb.fact` with nominal roles, and the `kb.pattern` patterns. See the [guide](../guides/native-domain.md). SQLite serializes new facts compactly and also reads older records. Matching uses the compound identity when available, or a selective role–value index, with the remaining filters verified via `EXISTS`. It does not materialize a full list of IDs for each very common role.

Active records are immutable and returned through read-only references; for an editable copy, the caller clones it explicitly. `active()` remains a linear operation in the size of the active memory. It is no longer called for a global fingerprint on every iteration. Freshness is managed with revisions, a deadline queue, and eligibility deltas; expirations reach the affected facts and their dependent supports. Moving the clock backward requires rebuilding the view.

## 1. What remains semantic-goal knowledge

The imported fact keeps the usual shape:

```sop
@item semantic-goal.info concept="datum" property="group-31" quantity=731 theme="item-731"
```

Meaning and identity are declared in the catalog:

```sop
@datum fact.spec concept="datum" mode="state"
@datum_id fact.slot fact=$datum role="theme" datatype="string" required=true
@datum_group fact.slot fact=$datum role="property" datatype="string" required=true
@datum_value fact.slot fact=$datum role="quantity" datatype="integer" required=true
@datum_key fact.key fact=$datum role="theme" order=1
```

The observation time and origin are metadata of the evidence. They are not added arbitrarily as roles of the `datum` concept. For example, `time` may already have a domain meaning, such as the date of the described meeting; it is not reused for the time at which the agent read the record.

In memory, each record has a stable identity, the fact, the active state, the mode, the supports, the revision, `observedAt`, and `source`. The initial context has an unknown observation time by default. A new observation can have an explicit time; otherwise it uses the injected execution clock.

## 2. Active memory indexes

`createBeliefState` maintains:

| Index | Usage |
|---|---|
| Concept | Selects the relevant class of facts. |
| Exact role and value | Narrows down by an ID, a property, a numeric value, or a structured value. |
| Compound identity | Finds the current state through the declared roles `fact.key`. |
| Exact fact | Avoids duplicating the same active information. |
| Inverse support | Find conclusions dependent on an invalidated fact. |

For a condition with multiple determined roles, the engine starts from the smallest indexed set and intersects the other conditions. The remaining variables are unified afterward. Do not copy all active facts first to find a single ID.

The next preference, bound via `given` to the main task, requires selection by scan:

```sop
@scan semantic-goal.preference concept="knowledge" property="index" theme="scan"
```

Matching then examines all active records. The result semantics remain the same. The indexes needed for identity and invalidation are kept for memory consistency; this option compares selection strategies, it does not eliminate metadata or history.

The update validates the batch and computes replacements before modifying indexes. Two different values for the same identity in the same batch are rejected. Retracting a premise traverses the inverse support index and retracts dependent conclusions, including inference chains.

`metrics()` exposes the number of selection calls, index accesses, materialized candidates, and non-indexed selections. These values describe the work performed by memory selection; they do not represent a total cost of the algorithm or the operating system.

## 3. Reobserving the same value

An inspection can return exactly the same value as before and yet provide a more recent proof. Therefore, such an observation updates the metadata and revision, even if it does not add a semantically different fact.

For conclusions produced by inference, the proof time is the oldest time among their supports. If a support has an unknown time, the conclusion has an unknown time. Refreshing supports propagates these metadata through derived chains. Thus, reobserving a premise does not accidentally leave the conclusion with the old verification time.

An old proof may become invisible to the freshness filter, while a new alternative proof justifies the same conclusion. In this case the support of the existing conclusion is replaced, preserving the fact identity, and the inverse bindings and dependent times are updated. Retracting the old premise no longer retracts the conclusion thus justified; retracting the new premise retracts it. A replacement that would create a support cycle is rejected atomically.

`changesSince(revision)` distinguishes added, retracted, and updated facts. The change cursor is looked up in the journal by revision; the full history is not reanalyzed on each incremental call.

## 4. How incremental inference works

The first call builds the rule closure over the visible knowledge. Subsequent calls use the deltas since the last confirmed closure.

For **additions**, each new evaluation of a rule body is anchored in at least one new or updated fact. The remaining premises are looked up via indexes. New conclusions become the delta for the next round. This is the implemented semi-naive mechanism, not merely avoiding a full call when memory has not changed.

For **retractions**, memory first removes conclusions whose recorded support has disappeared. Inference then attempts to rederive the retracted conclusions using the other still-active premises. A conclusion can return if it has an alternative proof. This rederivation is oriented toward the retracted conclusions; it does not keep a statement merely because it was previously true.

A single deterministic justification is stored as the primary support of a conclusion. Alternatives are relooked up when its support disappears. This is not a system that memorizes all possible proofs.

Each round is atomic: if the match or conclusion budget is exceeded during exploration, no arbitrary prefix of that round is installed. Previous completed rounds remain in memory.

The strategies are `incremental` and `full`. The second rebuilds the closure from the visible knowledge, without reusing the incremental cursor. `invalidateInference(state)` explicitly abandons that cursor. It is useful when the temporal view of facts, rules, or visibility criteria changes. Incremental anchors also pass through view selection, so an expired fact cannot bypass the freshness filter.

[The incremental tests](../../tests/incremental.test.mjs) compare the final set of facts with a full reconstruction, including for recursive rules, insertions, deletions, and alternative paths.

## 5. The external SQLite store

The backend persists facts in SOP form and metadata in separate columns. It has a concept index, a unique identity, and a composite SQL index for role, value, and fact ID. Queries with determined values are pushed to these indexes; unifications among repeated variables are checked after candidate selection.

The available operations are:

| Operation | Behavior |
|---|---|
| `importSop` | Validates semantic-goal wires and imports them into a transaction. |
| `importFacts` | Same integration, for an adapter that already has the facts normalized. |
| `query` | Return a page of records and the traversal metadata. |
| `info` | Return the number of facts, the generation, and the source identity. |
| `explain` | Expose the SQLite plan of the selection, for index verification. |
| `close` | Close the connection; reopening preserves the facts and the generation. |

A validated import changes the database generation. A query reads the generation and the page in the same transaction. The database also has a persistent identity, so a cursor from another database cannot be used accidentally.

`query` receives the pattern, the page limit, the cursor, and optionally the expected snapshot. The result contains the records, the store source, the snapshot, `nextCursor`, `complete`, and the generation publication time. This time is persistent and identical across all pages of the same snapshot; it does not artificially advance on each page request. Each record retains its own origin and its own observation time. The origin of a record may differ from the name of the store holding it; the agent's source filters must be applied at the appropriate level.

## 6. What proves the exhaustiveness of a traversal

`complete=true` on the last page means that no further results exist after that page's position in the given snapshot. **Proof of the entire search also requires that the traversal started without a cursor and that all intermediate pages were consumed in the same snapshot.**

An engine must not receive an arbitrary cursor to the end of the source and interpret the last page as proof that it read everything. The controller maintains the traversal chain for the same pattern and the same source.

If an import modifies the database between pages, the next request with the old cursor produces `stale_cursor`. The partial trace is not declared complete. The agent may start a new traversal, within its budget.

This is an exhaustiveness certificate for **the database and snapshot consulted**. The quality or coverage of an external source with respect to the entire world remains part of that source's semantics.

## 7. Common client for server and browser

[The SQLite backend](../../knowledge/fact-store-sqlite.mjs) and [the HTTP server](../../knowledge/fact-store-server.mjs) are Node modules. [The client and protocol](../../knowledge/fact-store.mjs) use ES Modules and `fetch`, with no Node imports.

Transport messages have a wire `store.packet`, and structured values are represented through the same SOP carriers used by the rest of the implementation. The operations are `query`, `import`, and `info`. There is no parallel JSON protocol. Errors also have an explicit SOP response.

`hydrateFromStore` can load a page into active memory. The integration applies catalog validation and retains the individual metadata. The function does not declare on its own that a multi-page search is exhaustive; this decision belongs to the traversal controller.

The integration test starts a real local HTTP server, imports SOP through the client, selects a single fact from the store, and verifies that only that fact reaches active memory. This is not a graphical check of a browser. The demo service listens by default on the local interface.

For a browser frontend, the host exposes this endpoint on the same origin or explicitly configures cross-origin access in the HTTP layer. The demo server does not add CORS headers; simply running on a different port than the page does not automatically provide browser access.

## 8. Selecting relevant knowledge

[Retrieval frontier analysis](../../knowledge/retrieval-frontiers.mjs) starts from the remaining condition of the goal. It emits the selector for that condition and traces back through `tool.provide`/`tool.need` and through the conclusions/bodies of the rules. Already known facts bind the variables before exploring further premises.

For example, from a workspace known to belong to `account-7`, the eligibility rule leads to the selector for that account's subscription. It is not necessary to load all concepts from the store. When the owner is not yet known, no account is invented: the unbound role is omitted from the selector and the frontier description indicates this projection. After loading a useful page, the engine can redo the analysis and obtain a more precise selector.

The result retains the selection pattern, the condition it originates from, the rules/tools trace, the depth, and the `exact` indicator. The latter is conservative: it is false if unbound roles were omitted. The exhaustiveness proof must be associated with the selector actually consulted and then filtered through the request's condition; a projected selector is not confused with an additional unverified condition.

The analysis is deterministic, does not execute tools, and does not modify memory. It has separate limits for depth, number of selectors, and expansions. The `enumerateRetrievalFrontiers` variant also returns whether the exploration was truncated. [Tests](../../tests/retrieval-frontiers.test.mjs) verify owner binding, absence of unrelated concepts, projections, memory non-modification, and budgets.

## 9. Active memory persistence

`exportSnapshot()` and alias `snapshot()` return a simple data structure: format, identity count, revision, and historical records. Restoration is done via option `snapshot` of `createBeliefState`.

Identities, supports, active and retracted information, timestamps, and origins are preserved. Support references are validated and indexes are rebuilt. A snapshot claiming that an active conclusion depends on a retracted premise is rejected.

The snapshot of this component is the memory, not the entire execution controller. The agent journal separately preserves the goal, calls, operation identities, and reconciliation. The components are reunited by the agent loop.

## 10. Delivered measurement

The [benchmark.sop](../../runs/scaling/benchmark.sop) report is generated by:

```sh
node scripts/storage-benchmark.mjs --facts 50000
```

This run imported 50.000 facts. Selection by identity and selection by a numeric role each materialized a single candidate. After adding one fact, incremental inference made 2 matches and produced 2 conclusions; full reconstruction made 50.002 matches and obtained the same closure.

The report also preserves the observed timings for memory construction, queries, inference, SQLite import, and database reopening. These are local measurements of a single run, with a small catalog and the distribution declared in the script. They are not an estimate of API latency nor a validation of all rule types on millions of facts.

The script also accepts other sizes. The temporary database is closed and removed after verification; the SOP report remains in the package. [Repository tests](../../tests/storage.test.mjs) separately verify indexes, restoration, page consistency, rejection of expired cursors, and actual transport.


## 11. Verified ingestion and candidate windows in v5

`previewImport(entries, {policy, expectedSnapshot})` and `importEntries(entries, {policy, expectedSnapshot})` use the same update decision. An entry contains `fact`, `source`, `observedAt` (possibly `null`). Preview does not modify facts or generation; apply runs the snapshot verification and the entire batch in a transaction. An identical batch is a no-op. For precise policies, consumers, and proof of utility see [the package procedure](../knowledge/README.md).

The legacy APIs `importFacts` and `importSop` remain authoritative replacement operations; they must not be used to bypass a rejection of verified import. `importSop` now nominally preserves the individual metadata `kb.evidence`. `info()` also returns the snapshot identity.

`query` accepts `maxExamined`, default 10.000 (1..1.000.000). SQL builds a bounded candidate window before residual filters; equalities between direct variables are checked in SQL within the window, then the matcher confirms the result. On window exhaustion, `budgetExhausted=true`, `complete=false`, and the cursor advance. A partial page may be empty. An exact boundary may require a final empty page to confirm the end. The limit is not a deadline for the SQLite operation; the synchronous database can occupy the host thread during the query.

Pagination continues to certify only a selector and a snapshot. [The v5 tests](../../tests/v5-store.test.mjs) include graphs with rare cycles and intermediate empty pages, precisely so as not to confuse the result limit with the work limit.
