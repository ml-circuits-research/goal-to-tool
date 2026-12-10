# Structured values: a fully executed example

The [examples/structured](../../examples/structured) example receives a configuration with a nested record, list, enumerations and a decimal number. The engine composes `settings.validate` with `settings.apply`. The first tool removes duplicate modules and sorts them; the second applies the resulting configuration in a simulated application.

The complete files are [the catalog](../../examples/structured/catalog.sop), [the valid request](../../examples/structured/request.sop), [the invalid request](../../examples/structured/request-invalid.sop) and [the executable adapters](../../examples/structured/run.mjs). The integration test is in [structured.test.mjs](../../tests/structured.test.mjs).

## 1. The effective semantic-goal request

```sop
@configure semantic-goal.task concept="configure" agent=assistant theme=$settings_1
@settings_1 semantic-goal.info concept="value-record" quantity=4 theme=$settings_2 theme=$settings_3 theme=$settings_4 theme=$settings_9
@settings_2 semantic-goal.info concept="value-field" property="workspace" theme="/work/project"
@settings_3 semantic-goal.info concept="value-field" property="mode" theme="safe"
@settings_4 semantic-goal.info concept="value-field" property="modules" theme=$settings_5
@settings_5 semantic-goal.info concept="value-list" quantity=3 theme=$settings_6 theme=$settings_7 theme=$settings_8
@settings_6 semantic-goal.info concept="value-item" quantity=1 theme="audit"
@settings_7 semantic-goal.info concept="value-item" quantity=2 theme="cache"
@settings_8 semantic-goal.info concept="value-item" quantity=3 theme="audit"
@settings_9 semantic-goal.info concept="value-field" property="limits" theme=$settings_10
@settings_10 semantic-goal.info concept="value-record" quantity=2 theme=$settings_11 theme=$settings_12
@settings_11 semantic-goal.info concept="value-field" property="retries" theme=2
@settings_12 semantic-goal.info concept="value-field" property="timeout" theme=$settings_13
@settings_13 semantic-goal.info concept="number" property="1.25"

```

The root requires a `configure` task, with a single semantic argument `theme`. The argument refers to a record. The record has four fields: the application path, the execution mode, the list of modules and the execution limits. The `1.25` value uses a numeric wire because the `theme` role does not directly accept a decimal number.

No new types are introduced in the upstream schema. `value-record`, `value-field`, `value-list` and `value-item` are concepts of ordinary wires `semantic-goal.info`, with a precise protocol interpretation.

## 2. The exact meaning of the forms

| Form | Specific fields | Value |
|---|---|---|
| `value-record` | `quantity`, zero or more `theme` references | Record with that many fields |
| `value-field` | `property`, `theme` | The textual key and the value of a field |
| `value-list` | `quantity`, zero or more `theme` references | List with that many elements |
| `value-item` | `quantity`, `theme` | Position starting at 1 and the element value |
| `value-null` | No other role | Null |
| `boolean` | `property="true"` or `property="false"` | Boolean |
| `number` | `property` with finite numeric representation | Number |
| `text` with `quantity=0` | No other role | Empty string |
| `semantic-goal.attachment` | `text` | Non-empty literal text |

For a record, each `theme` must reference a `value-field`. Keys must be distinct strings. A key with spaces or the empty string is represented by a reference from `property` to an attachment or to the wire for empty text. The wire position in the document does not change the key.

For a list, each `theme` must reference a `value-item`; positions must be distinct and cover exactly the range from 1 to `quantity`. The empty list has `quantity=0` and has no `theme`. A single-element list remains a list. The empty record remains a record. Direct repetition of a state role is not used for these cases.

```sop
@empty_list semantic-goal.info concept="value-list" quantity=0
@empty_record semantic-goal.info concept="value-record" quantity=0
@nothing semantic-goal.info concept="value-null"
@empty_text semantic-goal.info concept="text" quantity=0
```

These are individual forms; in a request or observation they must be referenced from the value they describe. The decoder rejects incorrect counts, duplicate keys, duplicate positions, missing references, cycles, and unused auxiliary wires. Value traces cannot lead to tasks or queries. There are limits for depth, traversal, and the size of the expanded value.

## 3. The configuration schema validates the data

The catalog declares the `Settings` type as a closed record. Its required fields are:

| Field | Type | Constraint |
|---|---|---|
| `workspace` | `path` | The string provided to the adapter |
| `mode` | `ExecutionMode` | `safe` or `fast` |
| `modules` | `Modules` | Between 1 and 6 values among `search`, `cache`, `audit` |
| `limits` | `ExecutionLimits` | Closed record with `retries` and `timeout` |
| `limits.retries` | `RetryCount` | Integer between 0 and 3 |
| `limits.timeout` | `TimeoutSeconds` | Number between 0.1 and 10 |

The corresponding fragments are:

```sop
@retries type.spec name="RetryCount" kind="scalar" base="integer" minimum=0 maximum=3
@timeout type.spec name="TimeoutSeconds" kind="scalar" base="number" minimum=0.1 maximum=10
@limits type.spec name="ExecutionLimits" kind="record" closed=true
@limits_retries type.field of=$limits name="retries" datatype="RetryCount" required=true
@limits_timeout type.field of=$limits name="timeout" datatype="TimeoutSeconds" required=true
```

Validation works recursively within the declared type. An extra field in a closed record, an unknown module, text in place of an integer, or an exceeded limit is rejected. There is no automatic conversion of numeric text.

## 4. Where the two calls come from

The task's goal is declared by:

```sop
@configure goal.intent concept="configure"
@configured sg.pattern concept="settings-applied" theme=?theme
@configure_want goal.want intent=$configure order=1 pattern=$configured
```

The goal is therefore a `settings-applied` fact about the received configuration. The catalog contains the following bindings:

```sop
@validated sg.pattern concept="settings-validated" theme=?original property=?canonical
@validate_provide tool.provide tool=$validate pattern=$validated
@apply_need tool.need tool=$apply order=1 pattern=$validated
@applied sg.pattern concept="settings-applied" theme=?original property=?canonical
@apply_provide tool.provide tool=$apply pattern=$applied
```

`settings.apply` produces the desired fact and requires a prior validation. `settings.validate` can produce that validation. The validator's `input` parameter is the original configuration. Its output port `settings` is the canonical configuration not yet known. The `settings` parameter of the second tool depends on this port.

[The first compiled circuit](../../examples/structured/results/plan-1.sop) contains both calls, the future port, and the producer–consumer dependency. Only the validation is selected. The adapter receives the native record and lists, produces the modules `audit`, `cache`, then returns [the first observation](../../examples/structured/results/observation-1.sop), with two records: the original and the canonical result.

After the observation is validated, the `settings-validated` fact enters memory. [The second circuit](../../examples/structured/results/plan-2.sop) has the concrete arguments for application. The adapter writes the configuration into the simulated state and returns [the confirmation observation](../../examples/structured/results/observation-2.sop). The `settings-applied` fact satisfies the goal.

Each circuit is deserialized through `decodeSelectedCall` before invocation. Therefore, the executed arguments come from the emitted SOP circuit. The preconditions and confirmed knowledge remain verified by the agentic loop.

## 5. Verifiable results

Running:

```sh
node examples/structured/run.mjs --write
node examples/structured/run.mjs --invalid --write
node --test tests/typed-values.test.mjs tests/structured.test.mjs
```

The valid case report is:

```sop
@report agent.report execution="structured_valid" status="solved" steps=2 plans=2 observations=2 beliefRevision=2 detail=""
```

The simulated application receives exactly one application. The module list has two values, `audit` and `cache`; the initial repetition of `audit` was removed. The mode remains `safe`, the path remains `/work/project`, and the limits are 2 and 1.25.

The invalid request changes only `limits.retries` to 9. The task is rejected with `invalid_input` before any call; there is no application effect. The test explicitly verifies the invocation count and the effects list.

[The valid report](../../examples/structured/results/report.sop) and its [progress traces](../../examples/structured/results/progress.sop) are separate from [the incorrect input report](../../examples/structured/results-invalid/report.sop). Regenerating one case does not overwrite the other's results.

## 6. Why data does not become instructions

Inside the engine, a structured value is marked as opaque data. A field named `$var`, `$ref` or `$data` in a record does not become a logic variable, circuit reference or control. The tests also verify the empty key, the key with spaces, `__proto__`, null, empty lists and records, single-element lists and nested structures.

The unifier can bind a variable to an entire record and can compare two structured values. It does not interpret the record content as a logic pattern. If a subsequent tool requires an inner field, the catalog must declare a projection adapter or produce that field also as a distinct fact. Thus, data structure, actual operations and the knowledge used at planning time have explicit semantics.
