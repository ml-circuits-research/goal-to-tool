# The 20 file scenarios

The `node scripts/demo.mjs` command generates this document by running the engine and simulator. The simulator applies file changes to its virtual filesystem in memory. The trace records the semantic-goal circuit produced by each call.

The [scenario manifest](../../examples/scenarios.sop) declares the expected result for verification. The demo runner uses the `expected` field to check the result after execution. The simulator holds the world state and incidents. The engine receives the request, context, and call results.

| Case | Observed status | Calls | Applied changes |
|---|---|---:|---:|
| 01 — Goal already satisfied by the context | `solved` | 0 | 0 |
| 02 — Check that a file exists, then read it | `solved` | 2 | 0 |
| 03 — Create the missing directory before writing | `solved` | 4 | 2 |
| 04 — Copy file contents | `solved` | 4 | 1 |
| 05 — Copy the file and confirm deletion of the original | `solved` | 5 | 2 |
| 06 — Find the path, then read the file | `solved` | 3 | 0 |
| 07 — Read, transform and save the result | `solved` | 7 | 2 |
| 08 — Sort the input and write the result | `solved` | 5 | 1 |
| 09 — Describe the wc -l command arguments | `solved` | 3 | 0 |
| 10 — Fall back to a local tool when the service is unavailable | `solved` | 4 | 0 |
| 11 — Sum the column and write the report | `solved` | 8 | 2 |
| 12 — Confirm a refusal with no side effects | `tool_stopped` | 2 | 0 |
| 13 — Resolve a version conflict using a new observation | `solved` | 3 | 1 |
| 14 — Retry after a busy response with no side effects | `solved` | 3 | 0 |
| 15 — Reconcile the operation without repeating the write | `solved` | 3 | 1 |
| 16 — Write outcome remains unconfirmed | `needs_observation` | 3 | 1 |
| 17 — Reject a task returned as an observation | `invalid_observation` | 2 | 0 |
| 18 — Observe that a file is missing | `blocked` | 1 | 0 |
| 19 — Exhaust the execution budget | `budget` | 1 | 0 |
| 20 — Query returns two results | `needs_input` | 1 | 0 |

All 20/20 observed statuses match their expected results. The [20 scenario tests](../../tests/scenarios.test.mjs) also check file contents and versions, calculation results, the order and uniqueness of changes, and the agent’s knowledge state.

In the [SOP summary](../../runs/summary.sop), `milliseconds` measures one local engine run with in-memory adapters. The timing interval starts after fixture loading and ends before report writing.

## Inspect a scenario

The `request.sop` file contains the semantic input, and `context.sop` contains the information initially available to the agent. The `state.sop` file defines the initial virtual world, and `events.sop` injects incidents at specific calls. In the generated results, `beliefs.sop` records what the agent could confirm, and `world.sop` records the simulator state. In case 16 the simulator applies the write and loses the receipt, leaving the agent unable to confirm it.

Each `iterations/NNN.plan.sop` file contains the circuit compiled for that iteration. The engine executes only the call marked `selected=true`. The matching `NNN.observation.sop` file preserves the response as received. In case 17, the observation protocol rejects the response because it contains a semantic-goal task where it expects a tool result. The `actual-effects` directory contains the simulator’s verification log, which is private to the simulator.

## 01. Goal already satisfied by the context

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Result** `solved` with 0 calls.

**Calls made** no calls.

[Initial context](../../examples/01_already_known/context.sop) · [Initial world](../../examples/01_already_known/state.sop) · [Incidents](../../examples/01_already_known/events.sop) · [Report](../../runs/01_already_known/report.sop) · [Log](../../runs/01_already_known/events.sop) · [Obligations and evidence](../../runs/01_already_known/progress.sop) · [Final knowledge](../../runs/01_already_known/beliefs.sop) · [Final world](../../runs/01_already_known/world.sop)

## 02. Check that a file exists, then read it

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Result** `solved` with 2 calls.

**Calls made** `fs.stat` → `fs.read`.

[Initial context](../../examples/02_read_file/context.sop) · [Initial world](../../examples/02_read_file/state.sop) · [Incidents](../../examples/02_read_file/events.sop) · [Report](../../runs/02_read_file/report.sop) · [Log](../../runs/02_read_file/events.sop) · [Obligations and evidence](../../runs/02_read_file/progress.sop) · [Final knowledge](../../runs/02_read_file/beliefs.sop) · [Final world](../../runs/02_read_file/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/02_read_file/iterations/001.plan.sop) | [semantic-goal](../../runs/02_read_file/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/02_read_file/iterations/002.plan.sop) | [semantic-goal](../../runs/02_read_file/iterations/002.observation.sop) |

## 03. Create the missing directory before writing

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/nested/out/result.txt"
@text semantic-goal.attachment concept="text" text="Salut din circuit.\n"
```

**Result** `solved` with 4 calls.

**Calls made** `path.parent` → `fs.stat` → `fs.mkdir` → `fs.write`.

[Initial context](../../examples/03_write_missing_directory/context.sop) · [Initial world](../../examples/03_write_missing_directory/state.sop) · [Incidents](../../examples/03_write_missing_directory/events.sop) · [Report](../../runs/03_write_missing_directory/report.sop) · [Log](../../runs/03_write_missing_directory/events.sop) · [Obligations and evidence](../../runs/03_write_missing_directory/progress.sop) · [Final knowledge](../../runs/03_write_missing_directory/beliefs.sop) · [Final world](../../runs/03_write_missing_directory/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/03_write_missing_directory/iterations/001.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/001.observation.sop) |
| 2 | `fs.stat` | [SOP](../../runs/03_write_missing_directory/iterations/002.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/002.observation.sop) |
| 3 | `fs.mkdir` | [SOP](../../runs/03_write_missing_directory/iterations/003.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/003.observation.sop) |
| 4 | `fs.write` | [SOP](../../runs/03_write_missing_directory/iterations/004.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/004.observation.sop) |

## 04. Copy file contents

```sop
@task semantic-goal.task concept="copy" agent=assistant theme="/docs/source.txt" destination="/docs/copy.txt"
```

**Result** `solved` with 4 calls.

**Calls made** `fs.stat` → `fs.read` → `path.parent` → `fs.copy`.

[Initial context](../../examples/04_copy_file/context.sop) · [Initial world](../../examples/04_copy_file/state.sop) · [Incidents](../../examples/04_copy_file/events.sop) · [Report](../../runs/04_copy_file/report.sop) · [Log](../../runs/04_copy_file/events.sop) · [Obligations and evidence](../../runs/04_copy_file/progress.sop) · [Final knowledge](../../runs/04_copy_file/beliefs.sop) · [Final world](../../runs/04_copy_file/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/04_copy_file/iterations/001.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/04_copy_file/iterations/002.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/002.observation.sop) |
| 3 | `path.parent` | [SOP](../../runs/04_copy_file/iterations/003.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/003.observation.sop) |
| 4 | `fs.copy` | [SOP](../../runs/04_copy_file/iterations/004.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/004.observation.sop) |

## 05. Copy the file and confirm deletion of the original

```sop
@task semantic-goal.task concept="move" agent=assistant theme="/docs/source.txt" destination="/docs/moved.txt"
```

**Result** `solved` with 5 calls.

**Calls made** `fs.stat` → `fs.read` → `path.parent` → `fs.copy` → `fs.delete`.

[Initial context](../../examples/05_move_file/context.sop) · [Initial world](../../examples/05_move_file/state.sop) · [Incidents](../../examples/05_move_file/events.sop) · [Report](../../runs/05_move_file/report.sop) · [Log](../../runs/05_move_file/events.sop) · [Obligations and evidence](../../runs/05_move_file/progress.sop) · [Final knowledge](../../runs/05_move_file/beliefs.sop) · [Final world](../../runs/05_move_file/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/05_move_file/iterations/001.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/05_move_file/iterations/002.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/002.observation.sop) |
| 3 | `path.parent` | [SOP](../../runs/05_move_file/iterations/003.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/003.observation.sop) |
| 4 | `fs.copy` | [SOP](../../runs/05_move_file/iterations/004.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/004.observation.sop) |
| 5 | `fs.delete` | [SOP](../../runs/05_move_file/iterations/005.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/005.observation.sop) |

## 06. Find the path, then read the file

```sop
@task semantic-goal.task concept="read" agent=assistant theme=$located
@located semantic-goal.query concept="file" name="report.txt"
```

**Result** `solved` with 3 calls.

**Calls made** `fs.find` → `fs.stat` → `fs.read`.

[Initial context](../../examples/06_find_then_read/context.sop) · [Initial world](../../examples/06_find_then_read/state.sop) · [Incidents](../../examples/06_find_then_read/events.sop) · [Report](../../runs/06_find_then_read/report.sop) · [Log](../../runs/06_find_then_read/events.sop) · [Obligations and evidence](../../runs/06_find_then_read/progress.sop) · [Final knowledge](../../runs/06_find_then_read/beliefs.sop) · [Final world](../../runs/06_find_then_read/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.find` | [SOP](../../runs/06_find_then_read/iterations/001.plan.sop) | [semantic-goal](../../runs/06_find_then_read/iterations/001.observation.sop) |
| 2 | `fs.stat` | [SOP](../../runs/06_find_then_read/iterations/002.plan.sop) | [semantic-goal](../../runs/06_find_then_read/iterations/002.observation.sop) |
| 3 | `fs.read` | [SOP](../../runs/06_find_then_read/iterations/003.plan.sop) | [semantic-goal](../../runs/06_find_then_read/iterations/003.observation.sop) |

## 07. Read, transform and save the result

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$upper destination="/out/upper.txt"
@upper semantic-goal.query concept="upper" theme=$source_text
@source_text semantic-goal.query concept="content" theme="/docs/input.txt"
```

**Result** `solved` with 7 calls.

**Calls made** `fs.stat` → `fs.read` → `text.upper` → `path.parent` → `fs.stat` → `fs.mkdir` → `fs.write`.

[Initial context](../../examples/07_read_upper_write/context.sop) · [Initial world](../../examples/07_read_upper_write/state.sop) · [Incidents](../../examples/07_read_upper_write/events.sop) · [Report](../../runs/07_read_upper_write/report.sop) · [Log](../../runs/07_read_upper_write/events.sop) · [Obligations and evidence](../../runs/07_read_upper_write/progress.sop) · [Final knowledge](../../runs/07_read_upper_write/beliefs.sop) · [Final world](../../runs/07_read_upper_write/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/07_read_upper_write/iterations/001.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/07_read_upper_write/iterations/002.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/002.observation.sop) |
| 3 | `text.upper` | [SOP](../../runs/07_read_upper_write/iterations/003.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/003.observation.sop) |
| 4 | `path.parent` | [SOP](../../runs/07_read_upper_write/iterations/004.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/004.observation.sop) |
| 5 | `fs.stat` | [SOP](../../runs/07_read_upper_write/iterations/005.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/005.observation.sop) |
| 6 | `fs.mkdir` | [SOP](../../runs/07_read_upper_write/iterations/006.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/006.observation.sop) |
| 7 | `fs.write` | [SOP](../../runs/07_read_upper_write/iterations/007.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/007.observation.sop) |

## 08. Sort the input and write the result

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$sorted destination="/docs/sorted.txt"
@sorted semantic-goal.query concept="sorted" theme="/docs/lines.txt"
```

**Result** `solved` with 5 calls.

**Calls made** `fs.stat` → `fs.read` → `cmd.sort` → `path.parent` → `fs.write`.

[Initial context](../../examples/08_sort_and_write/context.sop) · [Initial world](../../examples/08_sort_and_write/state.sop) · [Incidents](../../examples/08_sort_and_write/events.sop) · [Report](../../runs/08_sort_and_write/report.sop) · [Log](../../runs/08_sort_and_write/events.sop) · [Obligations and evidence](../../runs/08_sort_and_write/progress.sop) · [Final knowledge](../../runs/08_sort_and_write/beliefs.sop) · [Final world](../../runs/08_sort_and_write/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/08_sort_and_write/iterations/001.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/08_sort_and_write/iterations/002.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/002.observation.sop) |
| 3 | `cmd.sort` | [SOP](../../runs/08_sort_and_write/iterations/003.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/003.observation.sop) |
| 4 | `path.parent` | [SOP](../../runs/08_sort_and_write/iterations/004.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/004.observation.sop) |
| 5 | `fs.write` | [SOP](../../runs/08_sort_and_write/iterations/005.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/005.observation.sop) |

## 09. Describe the wc -l command arguments

```sop
@task semantic-goal.task concept="count" agent=assistant theme="/docs/lines.txt"
```

**Result** `solved` with 3 calls.

**Calls made** `fs.stat` → `fs.read` → `cmd.count`.

[Initial context](../../examples/09_count_lines/context.sop) · [Initial world](../../examples/09_count_lines/state.sop) · [Incidents](../../examples/09_count_lines/events.sop) · [Report](../../runs/09_count_lines/report.sop) · [Log](../../runs/09_count_lines/events.sop) · [Obligations and evidence](../../runs/09_count_lines/progress.sop) · [Final knowledge](../../runs/09_count_lines/beliefs.sop) · [Final world](../../runs/09_count_lines/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/09_count_lines/iterations/001.plan.sop) | [semantic-goal](../../runs/09_count_lines/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/09_count_lines/iterations/002.plan.sop) | [semantic-goal](../../runs/09_count_lines/iterations/002.observation.sop) |
| 3 | `cmd.count` | [SOP](../../runs/09_count_lines/iterations/003.plan.sop) | [semantic-goal](../../runs/09_count_lines/iterations/003.observation.sop) |

## 10. Fall back to a local tool when the service is unavailable

```sop
@task semantic-goal.task concept="checksum" agent=assistant theme="/docs/input.txt"
```

**Result** `solved` with 4 calls.

**Calls made** `fs.stat` → `fs.read` → `cmd.hash.remote` → `cmd.hash.local`.

[Initial context](../../examples/10_hash_fallback/context.sop) · [Initial world](../../examples/10_hash_fallback/state.sop) · [Incidents](../../examples/10_hash_fallback/events.sop) · [Report](../../runs/10_hash_fallback/report.sop) · [Log](../../runs/10_hash_fallback/events.sop) · [Obligations and evidence](../../runs/10_hash_fallback/progress.sop) · [Final knowledge](../../runs/10_hash_fallback/beliefs.sop) · [Final world](../../runs/10_hash_fallback/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/10_hash_fallback/iterations/001.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/10_hash_fallback/iterations/002.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/002.observation.sop) |
| 3 | `cmd.hash.remote` | [SOP](../../runs/10_hash_fallback/iterations/003.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/003.observation.sop) |
| 4 | `cmd.hash.local` | [SOP](../../runs/10_hash_fallback/iterations/004.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/004.observation.sop) |

## 11. Sum the column and write the report

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$formatted destination="/reports/total.txt"
@formatted semantic-goal.query concept="formatted" theme=$total
@total semantic-goal.query concept="total" quantity=asked theme="/docs/sales.csv" topic="amount"
```

**Result** `solved` with 8 calls.

**Calls made** `fs.stat` → `fs.read` → `cmd.sum` → `text.number` → `path.parent` → `fs.stat` → `fs.mkdir` → `fs.write`.

[Initial context](../../examples/11_csv_total_report/context.sop) · [Initial world](../../examples/11_csv_total_report/state.sop) · [Incidents](../../examples/11_csv_total_report/events.sop) · [Report](../../runs/11_csv_total_report/report.sop) · [Log](../../runs/11_csv_total_report/events.sop) · [Obligations and evidence](../../runs/11_csv_total_report/progress.sop) · [Final knowledge](../../runs/11_csv_total_report/beliefs.sop) · [Final world](../../runs/11_csv_total_report/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/11_csv_total_report/iterations/001.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/11_csv_total_report/iterations/002.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/002.observation.sop) |
| 3 | `cmd.sum` | [SOP](../../runs/11_csv_total_report/iterations/003.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/003.observation.sop) |
| 4 | `text.number` | [SOP](../../runs/11_csv_total_report/iterations/004.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/004.observation.sop) |
| 5 | `path.parent` | [SOP](../../runs/11_csv_total_report/iterations/005.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/005.observation.sop) |
| 6 | `fs.stat` | [SOP](../../runs/11_csv_total_report/iterations/006.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/006.observation.sop) |
| 7 | `fs.mkdir` | [SOP](../../runs/11_csv_total_report/iterations/007.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/007.observation.sop) |
| 8 | `fs.write` | [SOP](../../runs/11_csv_total_report/iterations/008.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/008.observation.sop) |

## 12. Confirm a refusal with no side effects

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/docs/blocked.txt"
@text semantic-goal.attachment concept="text" text="must not be written"
```

**Result** `tool_stopped` with 2 calls. Reported detail — fs.write: denied.

**Calls made** `path.parent` → `fs.write`.

[Initial context](../../examples/12_write_denied/context.sop) · [Initial world](../../examples/12_write_denied/state.sop) · [Incidents](../../examples/12_write_denied/events.sop) · [Report](../../runs/12_write_denied/report.sop) · [Log](../../runs/12_write_denied/events.sop) · [Obligations and evidence](../../runs/12_write_denied/progress.sop) · [Final knowledge](../../runs/12_write_denied/beliefs.sop) · [Final world](../../runs/12_write_denied/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/12_write_denied/iterations/001.plan.sop) | [semantic-goal](../../runs/12_write_denied/iterations/001.observation.sop) |
| 2 | `fs.write` | [SOP](../../runs/12_write_denied/iterations/002.plan.sop) | [semantic-goal](../../runs/12_write_denied/iterations/002.observation.sop) |

## 13. Resolve a version conflict using a new observation

```sop
@task semantic-goal.task concept="copy" agent=assistant theme="/docs/source.txt" destination="/docs/copy.txt"
```

**Result** `solved` with 3 calls.

**Calls made** `path.parent` → `fs.copy` → `fs.copy`.

[Initial context](../../examples/13_copy_version_conflict/context.sop) · [Initial world](../../examples/13_copy_version_conflict/state.sop) · [Incidents](../../examples/13_copy_version_conflict/events.sop) · [Report](../../runs/13_copy_version_conflict/report.sop) · [Log](../../runs/13_copy_version_conflict/events.sop) · [Obligations and evidence](../../runs/13_copy_version_conflict/progress.sop) · [Final knowledge](../../runs/13_copy_version_conflict/beliefs.sop) · [Final world](../../runs/13_copy_version_conflict/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/13_copy_version_conflict/iterations/001.plan.sop) | [semantic-goal](../../runs/13_copy_version_conflict/iterations/001.observation.sop) |
| 2 | `fs.copy` | [SOP](../../runs/13_copy_version_conflict/iterations/002.plan.sop) | [semantic-goal](../../runs/13_copy_version_conflict/iterations/002.observation.sop) |
| 3 | `fs.copy` | [SOP](../../runs/13_copy_version_conflict/iterations/003.plan.sop) | [semantic-goal](../../runs/13_copy_version_conflict/iterations/003.observation.sop) |

## 14. Retry after a busy response with no side effects

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Result** `solved` with 3 calls.

**Calls made** `fs.stat` → `fs.read` → `fs.read`.

[Initial context](../../examples/14_retry_busy_read/context.sop) · [Initial world](../../examples/14_retry_busy_read/state.sop) · [Incidents](../../examples/14_retry_busy_read/events.sop) · [Report](../../runs/14_retry_busy_read/report.sop) · [Log](../../runs/14_retry_busy_read/events.sop) · [Obligations and evidence](../../runs/14_retry_busy_read/progress.sop) · [Final knowledge](../../runs/14_retry_busy_read/beliefs.sop) · [Final world](../../runs/14_retry_busy_read/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/14_retry_busy_read/iterations/001.plan.sop) | [semantic-goal](../../runs/14_retry_busy_read/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/14_retry_busy_read/iterations/002.plan.sop) | [semantic-goal](../../runs/14_retry_busy_read/iterations/002.observation.sop) |
| 3 | `fs.read` | [SOP](../../runs/14_retry_busy_read/iterations/003.plan.sop) | [semantic-goal](../../runs/14_retry_busy_read/iterations/003.observation.sop) |

## 15. Reconcile the operation without repeating the write

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/docs/result.txt"
@text semantic-goal.attachment concept="text" text="committed exactly once\n"
```

**Result** `solved` with 3 calls.

**Calls made** `path.parent` → `fs.write` → `operation.status`.

[Initial context](../../examples/15_reconcile_committed_write/context.sop) · [Initial world](../../examples/15_reconcile_committed_write/state.sop) · [Incidents](../../examples/15_reconcile_committed_write/events.sop) · [Report](../../runs/15_reconcile_committed_write/report.sop) · [Log](../../runs/15_reconcile_committed_write/events.sop) · [Obligations and evidence](../../runs/15_reconcile_committed_write/progress.sop) · [Final knowledge](../../runs/15_reconcile_committed_write/beliefs.sop) · [Final world](../../runs/15_reconcile_committed_write/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/15_reconcile_committed_write/iterations/001.plan.sop) | [semantic-goal](../../runs/15_reconcile_committed_write/iterations/001.observation.sop) |
| 2 | `fs.write` | [SOP](../../runs/15_reconcile_committed_write/iterations/002.plan.sop) | [semantic-goal](../../runs/15_reconcile_committed_write/iterations/002.observation.sop) |
| 3 | `operation.status` | [SOP](../../runs/15_reconcile_committed_write/iterations/003.plan.sop) | [semantic-goal](../../runs/15_reconcile_committed_write/iterations/003.observation.sop) |

## 16. Write outcome remains unconfirmed

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/docs/result.txt"
@text semantic-goal.attachment concept="text" text="effect exists but receipt is lost\n"
```

**Result** `needs_observation` with 3 calls. Reported detail — Reconciliation did not confirm the original operation and result.

**Calls made** `path.parent` → `fs.write` → `operation.status`.

[Initial context](../../examples/16_unresolved_write_outcome/context.sop) · [Initial world](../../examples/16_unresolved_write_outcome/state.sop) · [Incidents](../../examples/16_unresolved_write_outcome/events.sop) · [Report](../../runs/16_unresolved_write_outcome/report.sop) · [Log](../../runs/16_unresolved_write_outcome/events.sop) · [Obligations and evidence](../../runs/16_unresolved_write_outcome/progress.sop) · [Final knowledge](../../runs/16_unresolved_write_outcome/beliefs.sop) · [Final world](../../runs/16_unresolved_write_outcome/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/16_unresolved_write_outcome/iterations/001.plan.sop) | [semantic-goal](../../runs/16_unresolved_write_outcome/iterations/001.observation.sop) |
| 2 | `fs.write` | [SOP](../../runs/16_unresolved_write_outcome/iterations/002.plan.sop) | [semantic-goal](../../runs/16_unresolved_write_outcome/iterations/002.observation.sop) |
| 3 | `operation.status` | [SOP](../../runs/16_unresolved_write_outcome/iterations/003.plan.sop) | [semantic-goal](../../runs/16_unresolved_write_outcome/iterations/003.observation.sop) |

## 17. Reject a task returned as an observation

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Result** `invalid_observation` with 2 calls. Reported detail — Expected a tool-result semantic observation root.

**Calls made** `fs.stat` → `fs.read`.

[Initial context](../../examples/17_reject_task_observation/context.sop) · [Initial world](../../examples/17_reject_task_observation/state.sop) · [Incidents](../../examples/17_reject_task_observation/events.sop) · [Report](../../runs/17_reject_task_observation/report.sop) · [Log](../../runs/17_reject_task_observation/events.sop) · [Obligations and evidence](../../runs/17_reject_task_observation/progress.sop) · [Final knowledge](../../runs/17_reject_task_observation/beliefs.sop) · [Final world](../../runs/17_reject_task_observation/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/17_reject_task_observation/iterations/001.plan.sop) | [semantic-goal](../../runs/17_reject_task_observation/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/17_reject_task_observation/iterations/002.plan.sop) | [semantic-goal](../../runs/17_reject_task_observation/iterations/002.observation.sop) |

## 18. Observe that a file is missing

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/absent.txt"
```

**Result** `blocked` with 1 call. Reported detail — No eligible continuation under current observations.

**Calls made** `fs.stat`.

[Initial context](../../examples/18_missing_file/context.sop) · [Initial world](../../examples/18_missing_file/state.sop) · [Incidents](../../examples/18_missing_file/events.sop) · [Report](../../runs/18_missing_file/report.sop) · [Log](../../runs/18_missing_file/events.sop) · [Obligations and evidence](../../runs/18_missing_file/progress.sop) · [Final knowledge](../../runs/18_missing_file/beliefs.sop) · [Final world](../../runs/18_missing_file/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/18_missing_file/iterations/001.plan.sop) | [semantic-goal](../../runs/18_missing_file/iterations/001.observation.sop) |

## 19. Exhaust the execution budget

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Result** `budget` with 1 call. Reported detail — Invocation budget exhausted.

**Calls made** `fs.stat`.

[Initial context](../../examples/19_execution_budget/context.sop) · [Initial world](../../examples/19_execution_budget/state.sop) · [Incidents](../../examples/19_execution_budget/events.sop) · [Report](../../runs/19_execution_budget/report.sop) · [Log](../../runs/19_execution_budget/events.sop) · [Obligations and evidence](../../runs/19_execution_budget/progress.sop) · [Final knowledge](../../runs/19_execution_budget/beliefs.sop) · [Final world](../../runs/19_execution_budget/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/19_execution_budget/iterations/001.plan.sop) | [semantic-goal](../../runs/19_execution_budget/iterations/001.observation.sop) |

## 20. Query returns two results

```sop
@task semantic-goal.task concept="read" agent=assistant theme=$located
@located semantic-goal.query concept="file" name="report.txt"
```

**Result** `needs_input` with 1 call. Reported detail — Query @located has 2 different values.

**Calls made** `fs.find`.

[Initial context](../../examples/20_ambiguous_file_query/context.sop) · [Initial world](../../examples/20_ambiguous_file_query/state.sop) · [Incidents](../../examples/20_ambiguous_file_query/events.sop) · [Report](../../runs/20_ambiguous_file_query/report.sop) · [Log](../../runs/20_ambiguous_file_query/events.sop) · [Obligations and evidence](../../runs/20_ambiguous_file_query/progress.sop) · [Final knowledge](../../runs/20_ambiguous_file_query/beliefs.sop) · [Final world](../../runs/20_ambiguous_file_query/world.sop)

| Iteration | Selected call | Circuit | Observation |
|---:|---|---|---|
| 1 | `fs.find` | [SOP](../../runs/20_ambiguous_file_query/iterations/001.plan.sop) | [semantic-goal](../../runs/20_ambiguous_file_query/iterations/001.observation.sop) |

