# What the engine explains when it cannot find a plan

A result includes `status`, `detail`, `failure`, `diagnosis`, `diagnosticText` and `cnlText`. The last two are, respectively, an SOP circuit and a deterministic explanation in English. They are built from checks and branches actually examined. No story is generated about steps that did not take place.

The implementations are in [diagnostics.mjs](../../lib/diagnostics.mjs), [goals.mjs](../../lib/goals.mjs) and [planner.mjs](../../lib/planner.mjs). The generated schema is [diagnostics.sop](../../schemas/diagnostics.sop). [The review tests](../../tests/v6-review.test.mjs) verify, among others, a partial plan, a missing premise, a prohibition and an exhausted budget.

## What information it retains

| Observed situation | Information in the diagnostic | Justified continuation |
|---|---|---|
| Unknown task | `unknown_intent`, concept and wire | Choosing a declared sense or adding a `goal.intent` with an observable condition |
| Absent argument | `missing_role`, wire and role | A value question or a context-supported proposal |
| Multiple distinct answers | `ambiguous_query`, role and values with support | Explicit selection of one among the interpretations |
| Premise without support/producer in the examined branch | `missing_premise`, pattern with the variables already bound | A justified observation, an applicable rule or a tool that can produce that information |
| Required parameter unbound | `unbound_parameter`, tool and parameter | Correcting the contract or providing the input |
| Incompatible link with a constrained type | `parameter_type` or `local_type` | Correcting data or the contract; the call is not executed |
| Tool not registered in the host | `adapter_unavailable`, tool and reason | Registering the binding or using another available provider |
| Tool forbidden/disabled | `forbidden_tool` / `disabled_tool`, provider and policies | Explaining the blocker, without automatically removing the policy |
| Same call without new information | `exhausted_action` | New relevant information or a different declared strategy |
| Search limit | `budget` / `depth_budget` | An explicitly larger budget or narrowing the search space |
| Uncertain effect | `needs_observation` | Retrying the original operation and reconciling |

An invalid catalog produces `invalid_catalog` before calls. An invalid semantic-goal schema preserves the validator findings. Unknown roles are not deleted to fabricate a plan.

## Concrete example: model without procedure

In the [maintenance catalog](../../examples/knowledge-authoring/catalog.sop), a quote requires a procedure for the equipment model. The context may contain:

```sop
@equipment kb.fact concept="equipment" equipmentId="X" modelId="UNKNOWN" condition="service-needed"
```

The request is:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="X"
```

The search links equipment `X` to model `UNKNOWN`, then reaches a requirement `procedure(modelId="UNKNOWN")`. In this example there is neither a fact nor a declared tool that can produce it. The report contains a `diagnostic.issue kind="missing_premise"` linked to a `diagnostic.pattern concept="procedure" modelId="UNKNOWN"`; variables that remain unlinked are kept. No calculator is called with an invented duration.

The CNL text says that a rejected branch requires the given procedure. **It does not say that adding it guarantees the entire quote**: the budget may also be missing later. The report shows the gaps found in branches, it does not compute a minimal and sufficient set of repairs for the entire knowledge base.

## What progress means

`diagnostic.achievement` comes from the latest obligation assessment. `supported` means now supported; `completed` denotes a subtask already closed according to dependency semantics; `bound` represents an already linked reference. The number of calls is named **attempted**, since an invocation may fail or may return a rejected observation.

In a reactive execution that achieved the first condition but cannot achieve the second, the report keeps the first condition as supported and separately describes the remaining requirement. The number of steps is not turned into a percentage of understanding or completion.

## Limits and the meaning of `complete`

The planner keeps at most 64 distinct rejection reasons for a search, plus counters. If the report is truncated or the search exhausts its budget, `complete=false`. CNL displays at most 12 reasons; the SOP circuit keeps the captured reasons. `complete` describes the diagnosis of this search, not the exhaustiveness of the world or the logical impossibility of the request.

The reasons of alternative branches must not be read as a conjunction of conditions that the user must supply all of. A rule with a false comparison, a regressive loop and a fact gap may come from different alternatives. The catalog does not allow inferring nonexistence from the absence of a fact.

For global search, the model's contradictions and gaps preserve states `inconsistent_goal` and `needs_model`; the report does not fabricate a stronger unsatisfiability explanation than the one produced by the algorithm.

## Analysis without execution

`diagnoseRequest({catalogText, requestText, contextText, domainContextText})` can make a limited probe without invoking tools. Apply validation, declared projections, inference, and backward chaining to the provided context. It does not query an external store, does not execute real transitions, and does not replace the executive's global planning. A `planned` result shows the existence of a call front, not the completion of the request.

When the function receives `result` from `runAgent`, it returns the diagnostic of the actual execution. This is the path used by the conversational session. The `execution.report="summary"` preference modifies the displayed details, not the confirmed evidence that determines the session memory.

## Distinguishing an effect gap from an evidence gap

- For a native wanted fact, `diagnostic.coverage` preserves the exact current obligation and counts matching tool or rule declarations in the installed catalog. Matching here checks effect shape and bindings only. The `unavailable` count is the subset for which the supplied catalog records a missing host binding. Policy, disabled actions, unresolved inputs and budget limits have their own planning dispositions.
- `missing-compatible-capability` requires a complete blocked search, a rejection of the root obligation for a missing premise and zero matching declarations in a complete catalog scan. `missing-connecting-prerequisite` refers to the narrower fact in a rejected branch. `missing-grounded-input` can identify the unbound required tool parameter. These are catalog- and branch-relative findings.
- A validated semantic goal without a supported projection gets `unsupported-semantic-projection`. Schema failures keep their own findings. Neither establishes the absence of a tool.
- `scoped-source-miss` records an accepted `not-found` observation from a read and the matching operation and invocation arguments. It says only that the invocation did not establish the requested information.
- `diagnostic.investigation` identifies a demand derived from an installed `investigation.spec`, with the exact unmet obligation, missing role and estimated cost. `selected` records an executive selection. With `diagnoseRequest({ …, probeInvestigation: true })`, `feasible-with-supplied-context` records only a bounded read or pure plan found without invoking any provider. The JavaScript description includes the plan's proof and the analysis keeps the original `requestText`. A probe cannot certify host binding availability from catalog text alone.

An attempted probe that finds no plan reports `bounded-unknown` and sets `complete=false`. Further branches may exist. Diagnostic circuits are reporting artifacts and do not assert facts or change the original request. During ordinary execution the same declared investigation mechanism can supply a new scoped fact and let the existing planner reconsider the outstanding obligation.

An installed `investigation.spec` may declare `mode="evidence-if-unimplemented"` for scoped, attributable evidence when the installed catalog has no provider for the wanted effect. This mode requires a complete blocked search and an exact scoped declaration, and is disabled in strict interpretation mode. It runs only a read or pure plan within the existing budget and retry limits. Its discovery fact is a separate kind from the original effect and cannot by itself close the goal. The diagnostic retains the selected mode and the original unmet obligation.

The host can tighten a dialogue submission with `executionConstraints` for read-only scope, steps, cost or time. These constraints intersect the checked request and existing host policy. They cannot authorize a provider or increase its budget. Read-only scope and the tighter caps survive pending questions and suspended-execution snapshots.
