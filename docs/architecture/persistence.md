# Persistence and resumption after process shutdown

Persistence preserves **the decision already made and the operation identity**, in addition to known facts. If the process dies after a tool has changed the world, resumption must verify that operation. Planning from scratch could repeat the effect.

The implementation is in [checkpoint.mjs](../../lib/checkpoint.mjs), [journal-node.mjs](../../lib/journal-node.mjs) and [journal-browser.mjs](../../lib/journal-browser.mjs). Format and journal tests are in [restart-codec.test.mjs](../../tests/restart-codec.test.mjs), and executable resumption tests are in [restart-engine.test.mjs](../../tests/restart-engine.test.mjs). The complete example is in [examples/restart](../../examples/restart/).

## 1. The journal contract

The core receives an object with two asynchronous operations:

```js
const current = await journal.load(executionId);
// null, sau { generation, text }, unde text este un circuit SOP.

await journal.save(executionId, checkpointText, {
  expectedGeneration: generationPreviouslyLoaded
});
```

The first generation is `1`, and the first save requires `expectedGeneration: 0`. Each update increments the generation by exactly one. If another executive has saved in the meantime, the update is rejected. The external call must not be started if saving the intent has not been confirmed.

The available adapters are:

| Adapter | Persistence | Mechanism |
|---|---|---|
| `createFileJournal(directory)` | Yes, local files | Temporary file, `fsync`, atomic replacement, `fsync` for the directory, and generation check under exclusive lock |
| `createIndexedDBJournal({name})` | Yes, IndexedDB | Reading the generation and writing occur in the same `readwrite` transaction, with durability requested `strict` |
| `createMemoryJournal()` | No | Same protocol, useful for tests and demonstrations within the same process |

Each adapter exposes `kind` and `durable`. An in-memory journal cannot satisfy a durable storage requirement.

The demonstration request expresses selection through semantic-goal preferences:

```sop
@task semantic-goal.task concept="enable" agent=assistant theme="device-17" given=$persist given=$resume
@persist semantic-goal.preference concept="execution" property="persistence" theme="durable"
@resume semantic-goal.preference concept="execution" property="resume" theme="auto"
```

`durable` requires a persistent adapter provided by the host application. `auto` allows startup when no checkpoint exists and resumption when a compatible one exists. The preference does not contain an arbitrary file path and does not by itself create access to a storage system. The same request text is used by both processes of the demonstration.

## 2. What the checkpoint contains

The executive snapshot preserves the state needed to continue: facts and their identities, supports for inferences, memory revision, step and iteration numbers, previous calls and observations, completed tasks, disabled tools, attempted actions, retry limits, and the still-unconfirmed operation. Registers and sets are explicitly converted to lists; tool implementations are not serialized.

An unconfirmed call must preserve the contract ID, arguments, local bindings, supports, the identity of the original operation, and any reconciliation link. On restoration, the contract is recovered from the verified catalog. A tool is not reconstructed from the text of an observation.

The call scope is also preserved, `query` or `task`. Resuming an interrupted read must apply the same policy category; a read permitted for a query does not become a task call through restart.

`fingerprintExecution` computes SHA-256 from the exact texts of the catalog, the request, and the initial context. The checkpoint includes this identity. Resumption with a different catalog or a different request is rejected; it is not assumed that the same tool name implies the same semantics.

## 3. The format is SOP

The public schema has four wire types:

| Wire | Role |
|---|---|
| `checkpoint.snapshot` | The format version, execution, generation, input identity, checksum, and reference to the value root |
| `checkpoint.value` | A scalar, null, undefined, record, or list |
| `checkpoint.field` | A record field, with the name preserved as data |
| `checkpoint.item` | A list element, with an explicit position |

Each field and each element is a wire. The snapshot is not hidden inside a JSON string. Strings containing SOP are kept as text values; they are not reevaluated. Literal keys such as `$ref`, `$data`, `constructor`, and `__proto__` remain keys of the data.

The codec rejects missing references, cycles, aliases, duplicate fields, unused nodes, non-finite numbers, and special native objects. There are explicit limits on size, node count, and depth. The checksum covers the SOP metadata and normalized body. It detects accidental alteration; it does not replace authentication of a journal accessible to third parties.

## 4. Resumption boundaries

| The moment of stopping | What the new process knows | Correct continuation |
|---|---|---|
| Before saving the intent | No new call in the journal | Plan from the last confirmed checkpoint |
| After saving the intent, before the result | The operation was prepared; the effect may be unknown | For a write, verify the original identity through reconciliation |
| After the effect, before saving the observation | Same uncertain situation from the agent's perspective | Read the operation registry; do not automatically resubmit the write |
| After saving the accepted observation | The effect and the new memory are confirmed | Continue with the remaining goals |

An interrupted read or a pure computation can be reexecuted with the same arguments and the same identity, if the executive protocol allows it. An uncertain write requires reconciliation. If the service cannot determine what happened, execution remains explicitly unconfirmed.

The identity of an operation is reserved before submission. `steps` and the call list count these logical operations; resubmitting an interrupted call preserves the same identity. The `replayed` event shows the resubmission. If saving the intent succeeds but its confirmation is lost, the journal may contain the reserved operation even if the transport has not yet been called.

A result with unknown effect remains associated with the operation even if the result requires stopping. The identity cannot be lost between integrating the observation and the next checkpoint. Monitoring callbacks and subsequent inference must not turn a still uncertain effect into an operation available for resubmission.

When resuming an execution previously `solved`, the goal conditions are reevaluated against freshness preferences and the current time. If the facts are still usable, there are no additional calls. If they have expired, the required observation is obtained before reconfirming the goal.

Local persistence cannot turn an API without an idempotency key or operation registry into an API with guaranteed single effect. The example verifies single effect through an external operation registry, distinct from the agent journal.

## 5. The demonstration uses two real processes

```sh
node examples/restart/run.mjs --write
```

The first process saves the intent in the agent journal. The adapter then performs a deliberately non-idempotent operation, saves the effect and the receipt in a separate SOP journal and ends the process via `process.exit(73)`, before the result reaches the agent's memory.

The second process opens the same agent journal. It must recover the operation identity and call `operation.inspect`. The validated result allows goal confirmation. The check requires `solved`, exactly one effect and exactly one operation in the world registry. If the engine were to repeat the write, the effect counter would become two and the demonstration would fail.

The results are written to `examples/restart/results/`: the report, the events, the progress, the summary and the two SOP journals. The world state is not inserted directly into the agent's memory; it reaches there through the reconciliation tool.

[The generated summary](../../examples/restart/results/summary.sop) confirms: the first process ended with code `73`; the resumption produces `solved`; there are two logical operations and a single effect. The write identity is `durable_demo_operation_1` in both processes. [The progress circuit](../../examples/restart/results/progress.sop) and [the events](../../examples/restart/results/events.sop) are validated before saving.

The persistence suite has **19 passing tests**: eight for codec and journals, eleven for the executive. In addition to actual process death, it verifies loss of checkpoint confirmation, conflict between writers before the call, preservation of the query policy on resubmission, expiration of facts after a prior `solved` result, an observer error immediately after an uncertain response, honoring the stop preference before resubmitting a write and preservation of the `max-replays` limit across resumptions.

## 6. Properties and limits of the file adapter

The adapter is designed for a local directory accessed by processes on the same host. The generation check prevents a new checkpoint from being overwritten by an executive that read an old generation. The lock is held only during saving, never during the external call.

If the operating system kills the process right in the save section, the `.lock` file may remain. The next write is explicitly refused. Removing that lock requires a separate check that the owning process is no longer running; the adapter does not remove it via a timeout that could allow two active writers. The published checkpoint file remains either the previous version or the new complete one. The restart demonstration verifies the shutdown after the effect, when no journal lock is held.

These properties depend on the local semantics of atomic replacement and on the `fsync` confirmation; a directory on a distributed file system may require a different adapter. For IndexedDB, atomicity is the browser database transaction boundary. Availability and storage space retention are host environment responsibilities.
