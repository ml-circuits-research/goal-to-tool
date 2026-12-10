# Operational preferences expressed in semantic-goal

## Reinterpretation of a request in the v8 session

The following preferences are interpreted by `createDialogue`, above the executive. `runAgent` remains the strict interface of a single execution. All variants preserve the original and its preferences.

| Concept / property | Values | Default |
|---|---|---|
| `interpretation.mode` | `strict`, `ask`, `auto-equivalent` | `ask` |
| `interpretation.max-candidates` | positive integer | 8 |
| `interpretation.max-edits` | positive integer | 2 |
| `interpretation.max-probes` | positive integer | 16 |

`strict` explains the error without proposing a modified request. `ask` proposes variants and asks to choose one. `auto-equivalent` permits automatic application only of a unique reinterpretation, composed of declared equivalences, for which the proof finds an executable front or a supported goal. A similarity of wording and choosing between two entities do not automatically become equivalences.

In the [documents domain](../../examples/dialogue/interpretation.sop), the author declares `word-count` equivalent to `count-words`:

```sop
@task semantic-goal.task concept="word-count" agent=assistant theme="/docs/note.txt" given=$repair
@repair semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"
```

Host ceilings can restrict variant search. Confirming a variant does not refresh the call or cost budget of the same request. Changing context after a question is displayed requires a recomputed question; a stale choice is not silently applied to new data. See the [session guide](../dialogue/README.md).

Preferences are wires `semantic-goal.preference`. The core keeps the upstream semantic-goal schema and declares the operational interpretation of the pairs `concept`–`property` separately. The executable normative list is `controlDefinitions` in [controls.mjs](../../lib/controls.mjs).

The same 46 options are available as SOP data in [control-options.sop](../../catalog/control-options.sop), per the [registry schema](../../schemas/controls.sop). The registry is generated directly from code and declares types, default values, ranges, enumerations, and units.

A request preference binds to the main task via `given`. The following example uses the [deploy domain](../../examples/global/catalog.sop):

```sop
@task semantic-goal.task concept="deploy" agent=assistant theme="api" instrument="db" given=$global given=$steps given=$uncertain
@global semantic-goal.preference concept="planning" property="mode" theme="global"
@steps semantic-goal.preference concept="execution" property="max-steps" quantity=10
@uncertain semantic-goal.preference concept="execution" property="on-uncertain" theme="reconcile"
```

No translation of the preference into another manually configured document is required. `compileControls` validates the wires, establishes the effective values, and applies them to the loop mechanisms. For an unknown preference, a wrong type, or an uninterpreted role, the request is explicitly rejected. Preferences are not silently ignored.

## 1. Value representation

| Value | Representation |
|---|---|
| Integer | `quantity=10` |
| Enumeration or text | `theme="global"` |
| Boolean | `theme="false"` or `theme="true"` |
| Duration | `quantity=5 unit="minute"` |
| Absolute instant | `theme="2026-12-09T06:00:00Z"` |
| Fractional number | `theme=$number`, where the reference is a numeric semantic-goal literal |

A fractional number preserves the type through a literal, for example:

```sop
@task semantic-goal.task concept="deploy" agent=assistant theme="api" instrument="db" given=$penalty
@penalty semantic-goal.preference concept="tool" property="penalty" theme=$number topic="service.start"
@number semantic-goal.info concept="number" property="0.75"
```

A wire has exactly one of `quantity` and `theme`. Durations accept `millisecond`, `second`, `minute`, `hour`, `day`, their plural forms, and the declared aliases `ms`, `s`, `sec`, `min`, `h`, `hr`, `d`; a missing unit means milliseconds. `m` is not interpreted by default. Absolute instants require an ISO date with a time zone. For boolean values, `polarity=negative` inverts the declared value; the form with `theme="false"` is usually clearer.

`modality=necessity` is accepted to make the mandatory character explicit. The profile implements exact operational values. A gradual preference across tools is expressed through non-negative penalties, not by ignoring a limit when it becomes inconvenient.

## 2. Scope and precedence

Without `topic`, the setting is general for the run. For properties marked as scoping in the tables below, `topic="workspace"` applies it to a grounding fact, and `topic=$q` applies it to an identified query. Tool preferences require `topic="tool.name"`.

The request takes precedence over context, even if the preference from context has a more precise scope. Within each of the two layers, the order is: the query setting, then the fact setting, then the general setting. If no layer establishes the value, the default value is used. Two different values in the same document and the same scope are a contradiction and are rejected.

Therefore, a general setting from the request can override the more precise setting from context for that property. A `topic` reference must point to a query from the same circuit; context cannot guess local identifiers of a future request.

Example: for a file query we want recent information and proof that the source was traversed:

```sop
@task semantic-goal.task concept="read" agent=assistant theme=$file given=$age given=$coverage given=$selection
@file semantic-goal.query concept="file" name="notes.txt" location=asked
@age semantic-goal.preference concept="knowledge" property="max-age" quantity=5 unit="minute" topic=$file
@coverage semantic-goal.preference concept="knowledge" property="coverage" theme="complete" topic=$file
@selection semantic-goal.preference concept="query" property="selection" theme="unique" topic=$file
```

This circuit is syntactically semantic-goal. Execution with `coverage="complete"` requires a provider that declares and produces coverage certificates for the searched source. A simple tool that returns a found file does not thereby prove that that file is the only one.

## 3. Execution

| `concept="execution"`, `property` | Values / default | Effect |
|---|---|---|
| `max-steps` | Integer ≥ 0; default 40 | Maximum number of logical operations, reserved before invocation |
| `max-cost` | Number ≥ 0; no additional cap by default | Cap for the declared cost of calls |
| `max-retries` | Integer ≥ 0; contract limits by default | Restricts the number of retries allowed by tools |
| `max-replays` | Integer ≥ 0; default 3 | Limits retransmissions of an interrupted operation, with the same identity |
| `yield-after` | Integer ≥ 1; no voluntary waiver by default | Requires controlled interruption after a number of calls, with resumable state if a journal exists |
| `persistence` | `memory` / `durable`; default `memory` | Requires a durable journal for execution |
| `resume` | `auto` / `require` / `never`; default `auto` | Resume if state exists; require existing state; respectively refuse resumption |
| `on-uncertain` | `reconcile` / `stop`; default `reconcile` | Decides whether the identity of an operation whose effect is uncertain is verified |
| `allow-write` | Boolean; default true | Can forbid all tools declared `kind="write"` |
| `report` | `full` / `summary`; default `full` | `summary` avoids full export of memory, history, and SOP evidence; retains calls, observations, plans, evaluations, and the final state of the execution |
| `call-timeout` | Positive duration; default 30 seconds | Limits the wait for each external tool/query; cooperative cancellation, without assuming cancellation of the effect |
| `task-binding` | `stable` / `live`; default `stable` | Fixes task arguments after resolving inputs or reevaluates them on each iteration |

Counter `max-steps` counts logical operations, not all physical transmissions: replay preserves the identity of the already reserved operation. Each retransmission, however, consumes from `max-replays` and is charged again at the declared cost, within the limit of `max-cost`. A retry preference does not increase the right to repeat beyond the tool's contract. An operation with uncertain effect is not turned into an ordinary retry. Reconciliation uses the identity of the original operation.

A durable backend is provided by the host application. Wire `persistence="durable"` selects the behavior and requires the capability; it does not create from text a connection to a storage system.

### The identity of an argument for the duration of the task

With `task-binding="stable"`, after dependencies are resolved and all inputs are resolved, the task values are fixed. If the task changes exactly the information used by the query, that change does not retroactively redefine the argument. For example, "replace the current value" binds the value `alpha`, obtains the evidence of replacing `alpha`, and can close the subtask even if the current value has become `beta`.

```sop
@root semantic-goal.task concept="finish" agent=assistant theme="workflow" given=$binding depends=$child
@child semantic-goal.task concept="swap" agent=assistant theme=$before
@before semantic-goal.query concept="current" theme=asked topic="slot"
@binding semantic-goal.preference concept="execution" property="task-binding" theme="stable"
```

The catalog and the adapter of this example are in the [task binding test](../../tests/task-bindings.test.mjs). The first call changes `alpha` to `beta`; the second finalizes the flow. With `theme="live"`, the same query is reevaluated before checking the subtask goal: the goal moves to `beta`, then to the next value, until the declared budget. This behavior is explicitly selected for requests that must track a changing value.

Fixing the argument does not fix the truth of the preconditions or of the result. These are verified against the current memory before each call and at goal satisfaction. The provenance of the old binding remains in the trail with state `bound`; it is not used as a current premise after invalidation. A reference to the same query from a closed subtask retains the bound value. Bindings and dependency history are part of the checkpoint. Resuming an already `solved` checkpoint restarts input evaluation, preserving the history of confirmed operations.

## 4. Planning

| `concept="planning"`, `property` | Values / default | Effect |
|---|---|---|
| `mode` | `auto` / `global` / `reactive`; default `auto` | Select the planning discipline |
| `max-depth` | Integer ≥ 1; default 18 | Reactive regression depth |
| `max-expansions` | Integer ≥ 1; default 15000 | Regression expansion attempts |
| `max-solutions` | Integer ≥ 1; default 256 | Number of candidate solutions examined by regression |
| `max-states` | Integer ≥ 1; default 2000 | States expanded in global search |
| `global-depth` | Integer ≥ 1; default 30 | Number of actions on a global path |
| `max-groundings` | Integer ≥ 1; default 50000 | Global instantiation attempts examined |

Global planning preserves the conjunction of goals. Reactive planning can help when a step has an unknown outcome, but it can alternate between objectives that invalidate one another. The [global planning demo](../architecture/global-planning.md) illustrates this behavior. Reaching a limit produces `budget`. The goal may still be achievable.

## 5. Inference

| `concept="inference"`, `property` | Values / default | Effect |
|---|---|---|
| `strategy` | `incremental` / `full`; default `incremental` | Refold state changes or recompute full saturation |
| `max-rounds` | Integer ≥ 1; default 64 | Maximum number of inference rounds |
| `max-matches` | Integer ≥ 1; default 50000 | Maximum number of matches examined |
| `max-derived` | Integer ≥ 1; default 10000 | Maximum number of derivable conclusions in one application |

Strategies must preserve the same logical semantics. The complete variant is useful as a verification reference; strategy selection does not authorize conclusions without premises.

## 6. Knowledge, freshness and exhaustiveness

| `concept="knowledge"`, `property` | Values / default | Domain | Effect |
|---|---|---|---|
| `max-age` | Positive duration; no additional limit by default | General / concept / query | Maximum allowed age of the evidence |
| `observed-after` | ISO timestamp; no additional limit by default | General / concept / query | The evidence must be observed no later than the given time |
| `freshness` | `known` / `current-run`; default `known` | General / concept / query | Accept known evidence or request evidence from the current run |
| `coverage` | `known` / `complete`; default `known` | General / concept / query | Accept known results or request closure of the search in the declared source and domain |
| `source` | Non-empty text; any source allowed by the catalog by default | General / concept / query | Restrict the provenance of the selected evidence/source |
| `store` | `memory` / `external`; default `memory` | General | Use the external store provided to the host |
| `index` | `role` / `scan`; default `role` | General | Select the indexed match or reference scan |

Freshness is evidence metadata. It is not obtained by inserting an unverified "recent-date" fact. A value with no known moment can satisfy a request `known`, but not an age limit. Reconfirming the same value updates the evidence moment without inventing a change to the object.

Exhaustiveness concerns a precise search domain, in an identified source and snapshot. `complete` does not mean "I searched the entire internet". Page traversal must close without a next cursor and without a snapshot change. Empty coverage allows distinguishing between "no result yet" and "the verified source contains no matching results".

## 7. Selecting query results

| `concept="query"`, `property="selection"` | Meaning |
|---|---|
| `unique` — default | Request a single distinct value; multiple values require disambiguation |
| `first` | Select the first value in canonical structural representation order among admissible results |
| `all` | Bind the list of admissible distinct values |

The order for `first` is deterministic; it does not mean numeric minimum, first chronological result, or semantic ranking. The setting can be global, per concept, or per query. The consumer role must accept the result type: a list returned by `all` is not automatically converted to text for a tool that requires a single string.

`selection` and `coverage` are independent. `all` with `known` means all known values; `all` with `complete` requires all values within the closed search domain. `unique` with `known` notes uniqueness in available memory; `unique` with `complete` verifies it against the bounded source.

## 8. Retrieval budgets

| `concept="retrieval"`, `property` | Values / default | Effect |
|---|---|---|
| `page-size` | Integer ≥ 1; default 100 | Page size requested from the provider |
| `max-pages` | Integer ≥ 1; default 100 | Maximum number of pages retrieved |
| `max-facts` | Integer ≥ 1; default 10000 | Maximum number of facts retrieved |
| `max-examined` | Entire 1..1000000; default 10000 | Budget of candidates examined per store page, including rejected candidates |
| `max-depth` | Integer ≥ 1; default 18 | Regression depth that identifies premises to retrieve |
| `max-patterns` | Integer ≥ 1; default 128 | Maximum number of distinct retrieval frontiers |
| `max-expansions` | Integer ≥ 1; default 5000 | Maximum number of expansions at frontier discovery |

A pagination limit does not turn a partial result into a complete one. The requested page size can be constrained by source capacity and host limits.

## 9. Tool selection

| `concept="tool"`, `property` | Values / default | Effect |
|---|---|---|
| `enabled` | Boolean; default true | Allow/disallow the tool named in `topic` |
| `penalty` | Number ≥ 0; default 0 | Add a tool preference cost |
| `max-retries` | Entire ≥ 0; default contract | Restrict a single tool's retries |

Example of an additional policy for the API domain:

```sop
@no_activate semantic-goal.preference concept="tool" property="enabled" theme="false" topic="workspace.activate"
@prefer_local semantic-goal.preference concept="tool" property="penalty" quantity=5 topic="account.inspect"
@one_retry semantic-goal.preference concept="tool" property="max-retries" quantity=1 topic="workspace.inspect"
```

These wires must be added to `given` if they are part of the request. An unknown tool name is an error. A penalty does not override a prohibition. A request cannot permit an operation that the catalog or the host application forbids.

## 10. What remains with the host application

The catalog, adapters, source registry, storage connections, clock and hard limits are provided by the host. Preferences select behaviors within these capabilities. Thus, request wires can control the implemented mechanisms without becoming executable code or arbitrarily introducing new handlers.

To add a new option, declare the type, values, default value and its domain in `controlDefinitions`, then connect it to the component that executes it and add a behavior test. The mere fact that a wire is semantically valid does not give it an operational interpretation: a setting without an implementation is rejected.

### Selective reporting (v4)

```sop
@report semantic-goal.preference concept="execution" property="report" theme="summary"
```

Bind the wire in the request's `given`. `reportMode` and `reportOmissions` explicitly mark the projection. Empty `facts` and `history` in `summary` mode do not assert that memory is empty; `stateText` is omitted, and `progressText` contains only the completion. It does not change resolution semantics, does not reduce the cost of durable checkpoints and is not a substitute for the full audit report.

## 10. Candidate deadline and budget in v5

`execution.call-timeout` accepts duration units; the effective value in milliseconds must be within 1..2147483647. The host may impose smaller `limits.callTimeoutMs` and `limits.maxExamined`. `runAgent({signal})` propagates cancellation to adapters. A write timeout keeps the effect as unconfirmed; it does not produce success or certainty of the absence of the effect. A page with no results may remain partial if the candidate budget was reached. [The operations guide](../operations/README.md) describes resumption and the limits of synchronous computation.

## Execution time budget

`execution.time-budget` accepts a positive duration and cooperatively limits the run. The host may impose a lower ceiling via `limits.timeBudgetMs`. The budget is checked before planning, retrieval and dispatch and after checkpoint callbacks. It does not forcibly interrupt synchronous JavaScript code. Reinterpretation search has separate limits; see the [chat guide](chat-demo.md).
