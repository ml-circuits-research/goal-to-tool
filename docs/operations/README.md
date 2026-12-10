# Operations: imports, executions, and recovery

This guide defines the host responsibilities for version 6. The core compiles and executes explicit contracts; the host chooses the database, adapters, execution identity, and resource access. [Knowledge procedure](../knowledge/README.md) describes data preparation and utility evidence.

## 1. Publishing a package

1. Keep the exact source and catalog used. Normalize by identities, units, and canonical values.
2. Validate the package and import it into an isolated staging database. Verify the declared queries and acceptance requests through `runAgent`.
3. Run `preview` against the target database. Examine insertions, updates, reobservations, and rejections. Preview does not modify facts or generation; opening a nonexistent database may create the SQLite file and metadata.
4. Apply using exactly `snapshot` and `digest` from the preview. A change to the database or the package requires a new preview. The authorization already given for the import is sufficient; this comparison is not a new permission request.
5. Verify the results after applying and keep the SOP report. Checks performed after commit do not roll back automatically.

The default policy `reject-conflict` accepts new identities and more recent reobservations of the same fact from the same source; it rejects value changes. `same-source-newer` permits replacing a different state only when the source is the same and both observations have strictly ordered known times. Neither automatically arbitrates between two distinct sources. The repository keeps a single canonical evidence per identity, not a complete history of all sources.

The legacy methods `importFacts`/`importSop` retain authoritative replacement for compatibility. The new procedure uses `importEntries` through the verified package. Do not expose the demonstrative endpoint `/import` as a public service: it is a local adapter for the legacy API, without authentication or ingestion policies of an application.

## 2. Budgets and cancellation

A request can restrict the wait duration of an adapter and the number of candidates in a page:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="pump-17" given=$timeout given=$scan
@timeout semantic-goal.preference concept="execution" property="call-timeout" quantity=2 unit="second"
@scan semantic-goal.preference concept="retrieval" property="max-examined" quantity=1000
```

The example uses [the maintenance catalog](../../examples/knowledge-authoring/catalog.sop). `call-timeout` defaults to 30 seconds and applies separately to each tool call and each external query. The host can impose a lower ceiling via `limits.callTimeoutMs`. `runAgent({signal})` accepts a `AbortSignal`; the adapter receives its own `call.signal`, also propagated to the `fetch` of the external store client.

On timeout/cancellation, the wait is stopped and the adapter is signaled. A read ends with `timeout` or `cancelled`; the delayed response is no longer integrated. An unconfirmed write or reconciliation ends with `needs_observation`, preserving the identity needed for resumption. A timeout does not imply that the effect did not occur, and a replacement write is not started immediately.

This mechanism is cooperative. It does not interrupt a synchronous JavaScript computation, an already started `DatabaseSync` query, or an external process that ignores cancellation. For firm CPU deadlines, the host must run the computation in a worker/process with separate control; stopping it does not automatically cancel external effects. `onEvent` and journal operations are not encapsulated in the same timeout. A universal deadline for the entire request is not implemented.

`max-examined` defaults to 10.000 candidates per page; the host can reduce the value via `limits.maxExamined`. The store accepts 1..1.000.000. When the candidate window is exhausted, a page can be empty and still incomplete. The cursor advances and continuation preserves the snapshot. An exact limit at the end may require one more empty page to confirm the end. The budget limits candidates, not all SQL instructions or disk latency. Page/fact limits remain separate.

## 3. A single execution owner

Configure the host so that a single active instance executes a `executionId`. Journal CAS prevents overwriting on top of a new generation; it does not represent a lease for the entire duration of the external call. Version 6 does not implement distributed coordination or fencing.

Before resuming after a timeout, establish that the old execution no longer controls the resource or that the adapter can correctly reconcile an operation still in progress. On retransmission, keep the same identity and the same arguments. A `idempotent=true` declaration must be backed by the real service; it is not automatically fulfilled by the engine.

## 4. Recovery and migration

| Situation | Procedure |
|---|---|
| `stale_package` | Reload the sources, revalidate, and generate a preview for the new content. |
| `stale_snapshot` | Repeat the preview over the current generation; inspect the differences against the previous report. |
| `import_conflict` | The package was not applied. Fix the source/mapping or perform the explicit arbitration outside the importer. |
| `stale_cursor` | Restart the traversal on the new snapshot; do not mix old pages into an exhaustiveness claim. |
| `needs_observation` after write | Consult the state/registry of the original operation, then resume with exclusive ownership and the reconciliation contract. |
| Journal lock left after a crash | Verify separately that the owning process is no longer running. Keep the checkpoint, then recover the lock according to the host's procedure. Do not delete automatically based on age. |
| Catalog changed during an execution | The checkpoint identity rejects resumption. Migration requires a separate procedure or a new execution; do not modify the hash to force acceptance. |

For a demonstrative backup, stop writes and close SQLite connections before copying the database file and the checkpoints. Do not copy only the main file of an active database assuming WAL does not matter. Test restoration in a separate directory and verify both the facts and the reconciliation of pending operations. The core does not provide an automatic backup service.

Changing a `fact.key` key, the meaning of a unit, or the structure of a concept is a semantic migration. The verified import does not deduce it. Prepare a new store with the new catalog, explicitly convert the facts, run the verifications, and switch the application reference at a controlled point. Imports in many packages do not automatically publish an atomic snapshot of the entire corpus.

## 5. Criteria for a pilot

Run `node --test tests/*.test.mjs`, `node scripts/knowledge-demo.mjs`, and `node scripts/verify-package.mjs` for the delivered distribution. These do not replace your adapter tests.

For the chosen task, check new requests with the same catalog, missing premises, invalidation of supports, conflicts at import, timeout after effect, resumption, and queries with a rare result. Measure loading, retrieval, inference, planning, calls, checkpoints, and reporting separately, with the real persistence and concurrency configuration.

Incremental durable journaling, full compaction/evacuation of active memory, multiworker coordination, atomic publication of a distributed corpus, and generic `map` over collections remain to be implemented. Version 6 does not claim to resolve these points by adding data.

## 6. Identities and sessions in v6

A `runAgent` call without a journal and without `executionId` receives a new identifier, based on UUID. Two independent requests no longer implicitly reuse `run_operation_1`. With a journal, `executionId` must be supplied explicitly: the identity of a checkpoint cannot be guessed. Keep it for resuming the same execution; use a different identifier for a new task.

`createDialogue` assigns distinct identities to turns and to reinterpretation attempts. The session export is a separate SOP document from the executive journal. It preserves the context, preferences, history, the pending question, and the identity of the suspended execution. Resuming an uncertain effect requires both the session and the original journal; a copy of the conversation does not confirm an external effect.

The host stores the session export in its trusted store, at an observation or question boundary. The format is not a distributed journal and does not by itself authenticate who modified the file. On restoration, the schema, identity, catalog, questions, and constraint preservation are verified. CNL is regenerated from the circuit, so that the displayed text cannot remain in disagreement with the executed variant.

The `execution.report="summary"` preference does not eliminate the state required for session correctness. The executive can pass a copy of the snapshot to the host via `onState(snapshot, { initialized })`; this includes the active observations and the invalidated records, regardless of the details of the public report. The callback does not modify internal state. It has the same host-code regime as `onEvent` and is not a preemptable worker.

`initialized=true` shows that the entire context has been validated and loaded. A confirmed snapshot with zero facts remains empty: it does not allow returning to the old context after invalidating the last premise. `initialized=false` denotes the initialization failure; it is not a new truth about the world and is not saved as an executable checkpoint. For a concept or syntax error, reinterpretation can still use the session's initial valid context.

The session working memory is limited separately from the full history and the external store. A result with duration `turn` is not reused as current state in the next request; however, confirmed invalidations and replacements always remove old values. Conversation facts and preferences are not equivalent to loading the entire knowledge base into RAM.

## 7. Tool registration before planning

`createBoundInvoker` publishes the availability list for the entire catalog. The executor excludes a tool without a binding or without a registered target and may choose another available provider. Check the [binding report](../tools/bindings.md) before running the application. Rebinding is required after a catalog change; an accidental association with a different catalog is rejected before the call.

The host limits `limits.maxSteps` and `limits.maxCost` constrain the request budgets. The session accounts for cost and calls across reinterpretations of the same turn. Selecting a variant must not open a new budget for the same requested operation.
