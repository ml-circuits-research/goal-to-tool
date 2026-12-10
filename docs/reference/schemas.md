# Normative implementation schemas of v8

V8 keeps the upstream schema and the 28 generated profiles. `dialogue.pending` optionally adds `inputPath` to clarify an argument field; details and restoration are in the [dialog protocol](../dialogue/protocol.md). The duration registry includes the exact aliases published in `control.unit`.

## Cognitive and learning profiles introduced in v7

| Profile | Content |
|---|---|
| [default-tools.sop](../../schemas/default-tools.sop) | Manifest of the 100 capabilities, dependencies, and checks |
| [conversation-workspace.sop](../../schemas/conversation-workspace.sop) | Workspace snapshot with facts, tasks, questions, and operations |
| [thinking-session.sop](../../schemas/thinking-session.sop) | Session, resumable jobs, external response, and progress |
| [intuition-model.sop](../../schemas/intuition-model.sop) | Model, characteristics, layers, and weights |
| [intuition-data.sop](../../schemas/intuition-data.sop) | Sources, issues, candidates, labels |
| [intuition-collection.sop](../../schemas/intuition-collection.sop) | Collections, group splits, promotions, and activations |
| [intuition-feedback.sop](../../schemas/intuition-feedback.sop) | Idempotent log of feedback commands |
| [intuition-evaluation.sop](../../schemas/intuition-evaluation.sop) | Fit, metrics, latencies, demonstrations, and negative checks |

The fields are defined by the source modules and regenerated automatically. The validators separately enforce invariants such as issue identity, the weight matrix, distinct groups, and evidence support. The accepted transport schema alone is not a semantic certification.

## Conversational and binding profiles from v6

| SOP Profile | Role | Documentation |
|---|---|---|
| [bindings.sop](../../schemas/bindings.sop) | Description of the concrete interface and the design of ordinary results into facts | [Bindings](../tools/bindings.md) |
| [interpretation.sop](../../schemas/interpretation.sop) | Declared aliases, argument sources, CNL labels, and memory duration | [Dialog](../dialogue/README.md) |
| [interpretation-reports.sop](../../schemas/interpretation-reports.sop) | Candidate circuits, edits, probes, and reasons | [Dialog](../dialogue/README.md) |
| [dialogue.sop](../../schemas/dialogue.sop) | Session, turns, context, observations, questions, and resumption | [Dialog](../dialogue/README.md) |
| [diagnostics.sop](../../schemas/diagnostics.sop) | Confirmed results, planning gaps, and explanatory CNL | [Diagnostics](../dialogue/diagnostics.md) |

`query.role` now consistently projects the semantic-goal roles of queries **and context information** into the nominal fields of the same concept. Two roles that would project into the same field with different values produce an error. The `kb.fact` facts are already nominal and are not projected a second time.

Annotations carry lexical meaning: `location=asked` requires a value, while `name="asked"` looks up the corresponding literal name. The upstream `property` slot does not accept a `asked` atom; to extract such a field, use a `query.binding` or a projection from a role that accepts the atom. The rewrite serializer receives the original text to preserve the distinction.

The canonical port names `__proto__`, `prototype`, and `constructor` are explicitly rejected. An external API may have such data fields; the binding can map them to an ordinary canonical port via own-property access. This identifier restriction does not limit nominal types to the original API keys.

This document describes the format actually accepted by the implementation. [The structured-value example](../guides/structured-values.md) follows it from request through two executed calls. [The tool authoring guide](../guides/tool-authoring.md) explains the choice of semantics.

## 1. Distinct versions and levels

| File | Version | Normative source |
|---|---|---|
| [tools.sop](../../schemas/tools.sop) | v6 profile | `catalogSchemas`, `loadCatalog`, `types.mjs`, `knowledge.mjs`, `policy.mjs`, `transitions.mjs`, `search.mjs` |
| [runtime.sop](../../schemas/runtime.sop) | v6 profile | `runtimeSchemas` and `decodeSelectedCall` from `calls.mjs` |
| [simulation.sop](../../schemas/simulation.sop) | v6 profile | `fixtureSchemas`, `caseSchemas`, `createSimulation` |
| [workspace-simulation.sop](../../schemas/workspace-simulation.sop) | v6 profile | API domain schemes and simulator |
| [runs.sop](../../schemas/runs.sop) | v6 profile | `runSchemas` from `reporting.mjs` |
| [progress.sop](../../schemas/progress.sop) | v6 profile | `progressSchemas`, `makeProgressText`, `validateProgress` |
| [checkpoint.sop](../../schemas/checkpoint.sop) | v6 profile | `checkpointSchemas`, `encodeCheckpoint`, `decodeCheckpoint` |
| [store.sop](../../schemas/store.sop) | v6 profile | `storeSchemas`, `encodeStorePacket`, `decodeStorePacket` |
| [deployment-simulation.sop](../../schemas/deployment-simulation.sop) | v6 profile | Fixture and global planning case models |
| [knowledge-simulation.sop](../../schemas/knowledge-simulation.sop) | v6 profile | Paginated source incidents and cases |
| [controls.sop](../../schemas/controls.sop) | v6 profile | `controlSchemas` and the registry generated from `controlDefinitions` |
| [native.sop](../../schemas/native.sop) | v6 profile | Nominal facts and observation protocol |
| [knowledge-package.sop](../../schemas/knowledge-package.sop) | v6 profile | `packageSchemas`, CSV/SOP mappings, and declarative checks |
| [knowledge-reports.sop](../../schemas/knowledge-reports.sop) | v6 profile | `knowledgeReportSchemas`, validation/import/query reports |
| [knowledge-demo.sop](../../schemas/knowledge-demo.sop) | v6 profile | `knowledgeDemoSchemas`, demonstration cases and invariants |
| [semantic-goal.sop](../../schemas/semantic-goal.sop) | Upstream module 1, 20 types | Commit `acff08dbf502dc627c8f81548b8baea0ec113c7b`, pinned in `SEMANTIC_GOAL_UPSTREAM` |

The upstream schema is not modified. Version 2 introduced structured literals, local variables, and port checking. Version 3 adds effect models, exhaustive search capabilities, operational preferences, checkpoints, and external store transport. There is no automatic negotiation between versions.

`node scripts/build-schemas.mjs` regenerates 27 own profiles. `node scripts/build-control-options.mjs` generates the twenty-eighth profile, `controls.sop`, and the [control-options.sop](../../catalog/control-options.sop) registry. The upstream schema remains unchanged. The semantics of progress records and references to evidence are described in the [progress guide](../architecture/progress.md).

| Level | What it contains |
|---|---|
| Schema | Wires `schema` and `slot` that declare the fields of a type |
| Catalog | Instances `tool.spec`, `tool.param`, `fact.spec`, `sg.pattern`, rules and policies |
| Semantic circuit | User request, context, and tool observations |
| Executable circuit | Calls `agent.call`, arguments, future ports, and dependencies |

For example, this is a fragment from a type schema, not a tool:

```sop
@tools_schema_tool_spec schema name="tool.spec" closed=true
@tools_schema_tool_spec_name slot schema=$tools_schema_tool_spec name="name" kind="string" required=true order=1
```

Generated schemas reproduce the exported structure exactly. Enumerations, valid references, uniqueness, typing, and variable binding are additionally verified by the loader. The `description` text assists the reader; the engine does not infer effects from it.

## 2. Data types

The primitive types are `string`, `text`, `path`, `integer`, `number`, `boolean`, and `null`. The first three accept strings; `path` identifies the port intent, and the adapter verifies access and path shape. `integer` accepts exactly representable integers; `number` accepts finite numbers. There are no implicit conversions between text and number.

| Wire | Required fields | Optional fields |
|---|---|---|
| `type.spec` | `name`, `kind` | `base`, `item`, `closed`, `minimum`, `maximum`, `description`, according to kind |
| `type.enum` | `of`, `value` | — |
| `type.field` | `of`, `name`, `datatype`, `required` | `description` |
| `type.option` | `of`, `datatype` | — |

`kind="scalar"` requires `base`; it can restrict a scalar type by enumeration or numeric range. `kind="list"` requires `item`; the limits represent the list length. `kind="record"` declares fields; `closed` defaults to true. `kind="union"` requires distinct alternatives. Names cannot redefine primitives. Unknown or recursive definitions are rejected.

```sop
@limit type.spec name="LineLimit" kind="scalar" base="integer" minimum=1 maximum=1000
@mode type.spec name="WriteMode" kind="scalar" base="string"
@replace type.enum of=$mode value="replace"
@append type.enum of=$mode value="append"
@paths type.spec name="Paths" kind="list" item="path" minimum=0 maximum=100
@options type.spec name="ReadOptions" kind="record" closed=true
@options_paths type.field of=$options name="paths" datatype="Paths" required=true
@options_limit type.field of=$options name="limit" datatype="LineLimit" required=true
@maybe type.spec name="OptionalOptions" kind="union"
@maybe_record type.option of=$maybe datatype="ReadOptions"
@maybe_null type.option of=$maybe datatype="null"
```

These names are used identically in `tool.param`, `tool.output`, `tool.local`, and `fact.slot`. Types check an integer value. They do not automatically extract fields from a record and do not execute the predicate of an external program.

## 3. Facts and patterns

```sop
@content fact.spec concept="content" mode="state"
@content_path fact.slot fact=$content role="theme" datatype="path" required=true
@content_text fact.slot fact=$content role="property" datatype="text" required=true
@content_version fact.slot fact=$content role="quantity" datatype="integer" required=true
@content_key fact.key fact=$content role="theme" order=1
@content_selector sg.pattern concept="content" theme=?path
```

`fact.spec` requires `concept` and `mode`; the description is optional. `fact.slot` requires `fact`, `role`, `datatype`, `required`; it may have a description. `fact.key` requires `fact`, `role`, `order`. The fact schema is closed. Keys and required fields must be present in actual facts. A `state` fact must declare at least one key.

| Mode | Behavior |
|---|---|
| `state` | Replace the active value with the same identity. |
| `derived` | Retain justification support; invalidating the premises retracts the dependent conclusion. |
| `receipt` | Retain historical record without automatic replacement by key. |

A `sg.pattern` is partial: the selector above must not invent text or file version. Literal roles are verified against the fact schema. Variables are written `?nume`. The default polarity is positive; explicit negation does not satisfy a positive pattern.

In the current profile, a slot has one value. A list is represented through a referenced value wire. Direct repetition of the same role in a state fact is rejected. `given` and `depends` repetitions retain their meaning as links between wires; they are not data containers.

## 4. Tool contract

| Wire | Required fields | Optional fields |
|---|---|---|
| `tool.spec` | `name`, `handler`, `kind`, `cost`, `retries`, `idempotent` | `executable`, `description` |
| `tool.param` | `tool`, `name`, `variable`, `datatype`, `required` | `default`, `description` |
| `tool.output` | `tool`, `name`, `variable`, `datatype` | `scope`, `description` |
| `tool.local` | `tool`, `variable`, `datatype` | `description` |
| `tool.need` | `tool`, `order`, `pattern` | — |
| `tool.provide` | `tool`, `pattern` | — |
| `tool.argv` | `tool`, `order`, `value` | — |

`kind` is `pure`, `read`, or `write`. `handler` names a registered adapter. Cost is finite and non-negative. The retry limit is a non-negative integer.

Parameters are values the caller must determine. Outputs are values obtained by observation. Locals are variables bound from confirmed preconditions. The following example shows only the interface and precondition binding:

```sop
@copy tool.spec name="fs.copy" handler="fs.copy" kind="write" cost=1 retries=0 idempotent=true
@source tool.param tool=$copy name="source" variable=?source datatype="path" required=true
@body tool.local tool=$copy variable=?body datatype="text"
@version tool.local tool=$copy variable=?version datatype="integer"
@source_content sg.pattern concept="content" property=?body quantity=?version theme=?source
@copy_need tool.need tool=$copy order=1 pattern=$source_content
```

A complete tool declares both its results and its observations; [the concrete catalog](../../catalog/tools.sop) contains the executed contracts.

Every variable in preconditions must be declared as a parameter or local. An output variable cannot appear in preconditions. An optional parameter used in tool semantics or in `argv` must have an explicit default value. Thus, omitting an argument does not turn an invalidation into a free selector. Outputs must have a declared binding in an observation.

Variable types are checked at use. The check accounts for result alternatives and the binding scope of outputs:

- `scope="call"`, by default: the same output variable has a single coherent value in the observation of a call.
- `scope="row"`: the value may differ between observed facts. `fs.find` can return multiple paths, each in its own fact.

`tool.provide` is a promise used in tool selection. Memory does not consider it true before observation.

## 5. Results, invalidations, and reconciliation

| Wire | Fields |
|---|---|
| `tool.outcome` | `tool`, `name`, `action`, `applied`; optional `description` |
| `tool.observe` | `outcome`, `pattern`, `required` |
| `tool.invalidate` | `outcome`, `pattern` |
| `tool.reconcile` | `tool`, `using`, `port`; optionally `receipt` |

Actions are `continue`, `retry`, `disable`, `reconcile`, `stop`. The effect state is `none`, `yes`, or `unknown`. Automatic retry requires `none`; an unknown effect requires reconciliation or halt. `idempotent=true` does not constitute proof of a result.

Every received fact must conform to its schema and to a permitted result selector. Every mandatory selector must be satisfied. Bindings with scope `call` must be simultaneously coherent. The observation is validated before modifying memory. Invalidation selectors must be determined before invocation; in this profile their variables come from the call parameters.

```sop
@confirmed sg.pattern concept="operation" theme=?operation property="confirmed"
@write_reconcile tool.reconcile tool=$fs_write using=$operation_status port="operation" receipt=$confirmed
```

This is a fragment with the concrete catalog identifiers. The `receipt` selector uses only the reconciler's inputs. The identity of the original operation must be confirmed. The remaining recovered facts must conform to the original success result; original invalidations also apply. Without `receipt`, all recovered facts belong to the original result.

An observation selector can have variable concept and polarity, for a reconciler that reads effects of multiple kinds. Facts remain limited to registered schemas. Variable concepts are not allowed in preconditions or promises.

## 6. Goals, queries, rules, and policies

`goal.intent` requires `concept`; the description is optional. Wires `goal.want` require `intent`, `order`, `pattern`. Goal variables name the task roles: `?theme` receives the value of role `theme`. `query.binding` requires `concept` and `role`, declaring the extracted value when the query does not have a single explicit role `asked`.

| Rule wire | Fields |
|---|---|
| `rule.spec` | `name`; optional `description` |
| `rule.when` | `rule`, `order`, `pattern` |
| `rule.then` | `rule`, `pattern` |
| `rule.guard` | `rule`, `order`, `operator`, `left`, `right` |

Rules have a non-empty body and a single complete conclusion of type `derived`. All conclusion and condition variables must be bound from the body. Condition operators are `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `member`. Conditions check values; they do not introduce new variables. Numeric comparisons do not coerce text. An `member` operator can check a list bound from a structured fact.

| Policy wire | Fields |
|---|---|
| `policy.scope` | `purpose`, `kind`, `allowed`; optionally `description` |
| `policy.forbid` | `tool`; optional `when`, `purpose`, `description` |
| `policy.penalty` | `tool`, `amount`; optional `when`, `purpose`, `description` |

`purpose` is `query` or `task`; for rules over a tool it can also be `any`. `when` refers to a pattern applied to confirmed facts. Its variables come from mandatory or defaulted inputs. The penalty is finite and non-negative. The default policy does not allow tools `write` for merely resolving a query; a catalog can explicitly declare a different policy.

## 7. Values and the semantic-goal boundary

The observation has root `semantic-goal.info concept="tool-result"`, with `name` equal to the operation identity, `agent` equal to the tool name, and `property` equal to the declared result. Facts are bound through `given`.

Long strings use attachments. The empty string, numbers, Boolean, null, lists, and records have explicit forms described in [structured-values.md](../guides/structured-values.md). All are valid wires per the upstream schema. A record has `value-field` fields; a list has `value-item` elements with explicit positions. The number of elements, uniqueness, and references are checked.

Normalized facts preserve lists and records as whole values, opaque to the unifier. Keys such as `$var` remain data. There is no reinterpretation of attachment text as program. Auxiliary value wires do not become knowledge facts.

Concept names reserved by the protocol are `tool-result`, `evidence`, `search-page`, `value-record`, `value-list`, `value-field`, `value-item`, `value-null`, `number`, `boolean`, and `text`. A catalog cannot declare them as domain concepts via `fact.spec`; the loader rejects this overlap.

A declared type does not extend the semantic-goal role syntax. `quantity`, for example, remains whole; a decimal result can use `property` referring to a numeric wire. Observations accept `info` and `attachment`; they do not accept injected tasks or queries.

## 8. The executable circuit and the simulator

| Runtime type | Content |
|---|---|
| `agent.plan` | `execution`, `revision`, `beliefRevision`, `complete`, `cost`, `reason` |
| `agent.call` | `plan`, `tool`, `contract`, `ready`, `selected`; optional `operation`, `executable` |
| `agent.argument` | `call`, `name`, `value` |
| `agent.output` | `call`, `name`, `datatype` |
| `agent.dependency` | `before`, `after` |
| `agent.argv` | `call`, `order`, `value` |
| `agent.event` | `order`, `kind`, `iteration`, plus optional details |
| `agent.report` | `execution`, `status`, `steps`, `plans`, `observations`, `beliefRevision`, `detail` |

`decodeSelectedCall` reads the effective circuit, verifies contract identity, ports, types, references and dependencies, then reconstructs the selected call. There is exactly one selected, prepared call with determined arguments. Structured values may refer to semantic-goal wires; future outputs refer to `agent.output`. Such an output requires a producer dependency and cannot yet be consumed by the selected call. Cycles are rejected.

Commands use `executable` and separate `argv` tokens. Effective tokens must match the template instantiated from the contract. A list or a record is not implicitly converted into a shell argument. The adapter receives native values; precondition checking remains the responsibility of the `runAgent` loop.

`agent.plan.complete` reports the planner indicator: in regression, the absence of exploration truncation; in global planning, the existence of a finite plan for the modeled conjunction. A global plan found does not assert that all alternatives have been enumerated. This field does not prove the exhaustiveness of a source nor the completion of the task. Completion is expressed through `agent.report status="solved"`, after confirming the goal through observations.

The simulator declares `simulation.directory(path)`, `simulation.file(path,text,version)`, `simulation.event(handler,occurrence,kind)` and `simulation.case(title,folder,maxSteps,expected)`. Events may add `path`, `text`, `outcome`. `fail`, `change`, `uncertain`, `lost`, `invalid` are implemented. Files require an existing parent directory and a positive integer version. Simulator data is not automatically planner knowledge.

## 9. Effect models for global planning

| Wire | Required fields | Optional fields |
|---|---|---|
| `tool.transition` | `tool`, `outcome`, `complete` | `description` |
| `tool.effect` | `transition`, `action`, `pattern` | — |

`complete` must be true. A model names a result declared with `action="continue"` and a known effect. In the current profile there is at most one model per tool; it describes the optimistic branch used by search. Execution alternatives are handled through observation and replanning.

The effect's `action` is `add` or `delete`. An addition contains a complete fact of type `state`; a deletion may be a selector. Variables come from parameters and preconditions, not from future outputs. Effects must cover state observations and invalidations of the modeled result. [Global planning guide](../architecture/global-planning.md) describes the semantics and tests.

## 10. Search capabilities and coverage proofs

| Wire | Required fields | Optional fields |
|---|---|---|
| `tool.search` | `tool`, `pattern`, `source` | `cursor`, `pageSize`, `description` |

The tool must be `read` or `pure`. `pattern` fixes the logical domain of the search using the tool's inputs. `source` is a stable identity of the source. `cursor` and `pageSize` name optional ports with default values; the cursor is a string, and the size is a positive integer. These ports cannot change the logical domain of the search.

A search response uses a `semantic-goal.info concept="search-page"` wire, bound to the `tool-result` root. The roles are: `source` for source, `name` for snapshot, `theme` for the selector encoded as a record value, `topic` for the searched concept, `location` for the received cursor, `destination` for the next cursor, `property="partial"` or `"complete"`, `quantity` for the number of results and optionally `time` for the proof time. A complete page has no next cursor.

The page is verified against the call: the source, selector, cursor and number of facts must match. The controller validates the traversal from the beginning and the common snapshot. These protocol carriers are excluded from domain facts; they do not automatically become objects for user rules to interpret.

## 11. Preferences and proof metadata

Preferences preserve the upstream type `semantic-goal.preference`. `concept` identifies the mechanism, `property` identifies the option, and `quantity` or `theme` preserve the value. `topic` can scope a preference to a concept, a query or a tool. [Complete guide](../guides/preferences.md) enumerates each executed option, type, default value and precedence. The normative list is `controlDefinitions` in `controls.mjs`; an unknown concept/property is rejected.

The SOP registry uses `control.option(concept, property, kind, scope, default?, minimum?)`, `control.choice(option, value)` and `control.unit(option, name, factor)`. It describes the 46 implemented options; it is not a new request syntax. The request continues to use `semantic-goal.preference`.

A context fact may have an auxiliary wire `semantic-goal.info concept="evidence"`, with `theme` referring to the fact, `time` expressing the moment of observation and `source` naming the origin. The time must be ISO with timezone. Metadata does not modify the domain fact schema and is not confused with its temporal role.

In the progress circuit, `agent.evidence(fact, revision, iteration, source, observedAt?)` preserves the historical confirmation metadata. Internal time is expressed in Unix milliseconds. `agent.fact` includes the final metadata, and `agent.change` distinguishes `confirmed`, `invalidated` and `reobserved`.

## 12. Checkpoints and external repository transport

`checkpoint.snapshot`, `checkpoint.value`, `checkpoint.field` and `checkpoint.item` describe the executor snapshot as an SOP value graph. Root metadata identifies the execution, generation, input and checksum. The codec validates the shape and references before restoration; the journal verifies the expected generation before replacement. [Persistence documentation](../architecture/persistence.md) describes exactly the save and resume boundaries.

The store protocol uses `store.packet`, together with SOP values. The operations are `query`, `import` and `info`. Parameters and responses include the selector, pagination, snapshot and evidence metadata. [Storage documentation](../architecture/storage.md) describes the indexes, SQLite and the shared Node/browser client. There is no parallel JSON representation of these messages.

## 13. Exact profile limits

Types are finite and non-recursive. Record and list unification compares the whole value; projecting a field requires a declared tool or separate facts. A catalog pattern can bind the structured value through a variable; structured constants and structured default values do not yet have catalog syntax. Scalar parameters can have default values.

These restrictions are verifiable and localized in contracts. Extending a catalog with a new concept or adapter does not require a new branch in the engine for that concept or tool name.

## Nominal profile v4

[Schema native.sop](../../schemas/native.sop) declares `kb.fact`, `kb.observation`, `kb.evidence`, `kb.page`. `kb.pattern` and `query.role` appear in [tools.sop](../../schemas/tools.sop). Nominal fields are verified against `fact.spec`, `fact.slot`, `fact.key` from the catalog, not accepted arbitrarily. See the [domain guide](../guides/native-domain.md).

## Authoring extensions in v5

[Package schemas](../knowledge/package-schema.md) explain all fields, `knowledge.*` types, mappings and additional semantic conditions. [The procedure](../knowledge/workflow.md) shows when facts, rules, goal interpretations or tool contracts must be added. The data package does not become an executable circuit: only the catalog and the engine interpret the declared operational relations. Schema comments identify the v6 distribution; the internal checkpoint format remains 3, and the upstream semantic-goal schema is unchanged.
