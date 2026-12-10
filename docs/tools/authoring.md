# Procedure for a coding agent: from code and documentation to an executable tool

The author's goal is to produce a verifiable declarative package: the common vocabulary of facts, the semantic contract of the tool, the binding to the implementation, and demonstrative requests. The engine must not be modified for a new tool expressed in this profile.

[Contracts guide](../guides/tool-authoring.md) explains all wires`tool.*`. [Bindings guide](bindings.md) defines the projection to code. This document establishes the procedure that unites them.

## 1. Read the behavior that affects execution

Do not infer effects from the function name. Inspect the function/export/CLI and the available documentation. Explicitly write the following decisions in the tool documentation:

| Question | Decision that must appear in the package |
|---|---|
| What arguments does it receive? | Names, order, type, unit, limits, default values, and the meaning of absence versus `null`. |
| What conditions are required? | Facts or arguments that must be confirmed before the call, including versions if there is concurrency. |
| What can result? | Success, empty result, refusal, conflict, error without effect, and uncertain effect. |
| What does it change outside the function? | Classification `pure`, `read`, or `write`, observed effects, and invalidations. |
| What confirms success? | Actually returned values, documented codes, operation receipt, or reconciliation read. |
| How is it repeated? | Idempotent or not; the operation key; what result confirms that a restart is admissible. |
| How does it stop? | The actual support for the cancellation signal; timeout limits and child process limits. |

Document separately the assumptions that cannot be verified in code. An interface description does not confirm the truth of external data. If the API exposes only free text without stable structure, the author must define and test an observation adaptor suited to that text or keep the text as an attachment; do not invent facts from it.

## 2. Reuse canonical semantics

First look for concepts and roles already existing in the catalog. If two tools manipulate the same quantity, use the same concept, the same unit and the same identity rules. For a new state, declare `fact.spec`, `fact.slot` and `fact.key`. For event evidence, use `mode="receipt"`. For a logical conclusion, use `mode="derived"` and a rule that explains the support.

Separate a list as a value from a set of facts: a typed list has an identity and an order; row-level facts can be retrieved independently and must be linked to source/snapshot if exhaustiveness is required. An empty observation does not automatically prove that the entire source was traversed. For coverage, use the mechanisms documented in [freshness and exhaustiveness](../guides/freshness-and-coverage.md).

## 3. Declare the request satisfaction condition first

```sop
@intent goal.intent concept="quote-service"
@wanted kb.pattern concept="quote-report" equipmentId=?theme
@want goal.want intent=$intent order=1 pattern=$wanted
```

This is the meaning of the request `quote-service theme="FAN-63"`. Do not enumerate the steps. The types and roles of `quote-report` must be declared separately. If a new observation is requested in place of an existing piece of evidence, the freshness condition must be expressed in preferences or in the identity of the requested event.

## 4. Link parameters, premises and results

For cost calculation, the equipment ID and numeric parameters become `tool.param`; the numeric result becomes `tool.output`. The equipment model can be a local variable linking the equipment to the procedure.

```sop
@calculate tool.spec name="service.calculate" handler="service.calculate" kind="pure" cost=1 retries=0 idempotent=true
@id tool.param tool=$calculate name="equipmentId" variable=?equipment datatype="string" required=true
@minutes tool.param tool=$calculate name="minutes" variable=?minutes datatype="integer" required=true
@rate tool.param tool=$calculate name="rateCentsPerHour" variable=?rate datatype="integer" required=true
@model tool.local tool=$calculate variable=?model datatype="string"
@cents tool.output tool=$calculate name="cents" variable=?cents datatype="integer"
@eligible kb.pattern concept="service-eligible" equipmentId=?equipment modelId=?model
@procedure kb.pattern concept="procedure" modelId=?model minutes=?minutes rateCentsPerHour=?rate
@estimate kb.pattern concept="service-estimate" equipmentId=?equipment cents=?cents
@need_1 tool.need tool=$calculate order=1 pattern=$eligible
@need_2 tool.need tool=$calculate order=2 pattern=$procedure
@provide tool.provide tool=$calculate pattern=$estimate
@ok tool.outcome tool=$calculate name="ok" action="continue" applied="none"
@observe tool.observe outcome=$ok pattern=$estimate required=true
```

This fragment uses the canonical schemas from the [full catalog](../../examples/tool-bindings/catalog.sop). The planner can link the desired cost to this capability, then look up eligibility and the procedure. After the call, the result must contain the actually computed number. `tool.provide` is a capability promise, not an anticipated observation.

A `tool.local` variable is a witness derived from premises; it is not an argument automatically passed to the function. If the choice of a file, record, provider or owner must control what the tool executes, declare the choice as `tool.param`. If the value is known only after the call, declare it as `tool.output`. Do not use a local variable to hide a choice that changes the function's result.

## 5. Describe the outcomes, not just success

For a tool that modifies state:

| Documented situation | Modeling |
|---|---|
| Effect confirmed by receipt | `applied="yes"`, mandatory observations and invalidation of the old state. |
| Refusal confirmed before effect | `applied="none"`; retry only if justified and bounded. |
| Version conflict | New observation and replanning; the old version does not remain a valid premise. |
| Timeout or lost connection after submission | Uncertain effect, identity preservation and reconciliation. |

An exit code 0 can confirm that a formatter produced text. It does not universally confirm that an upload, a migration or a transaction reached the desired state. The author must read the meaning of that code for the given tool and model the necessary evidence.

## 6. Write the binding and record the code

Use `binding.arg` for parameter order, `binding.outcome` for response selectors, and `binding.fact`/`binding.field` for projection into the common vocabulary. For a command, declare `tool.argv` and register the executable with the host. [Example](../../examples/tool-bindings/register.mjs) contains only target registration, without rewriting algorithms and without post-scenario branches.

If the interface requires a special protocol, class instances, streams, callbacks, authentication, elaborate structural transformations, or control over a process tree, the coding agent writes an adapter at the edge of the system. It registers through `transport="adapter"`, `result="sop"`; the engine remains the same. Do not add application-specific transformations to the planner or the unifier.

Compound values are passed through typed ports and the existing SOP carriers. The current catalog profile does not express a compound/null default directly in the scalar field `tool.param.default`; use an explicit argument or an adapter that has that default documented. The absence of an argument and an explicit `null` value are not interchangeable.

## 7. Demonstrate composition and relevant failures

Validation is performed in four layers:

1. **Contract and binding:** catalog loading, closed schemas, registered targets, and the `inspectToolBindings` report with no gaps for the activated tools.
2. **The real interface:** at least one direct call that verifies parameter order, types, and result observability. Include the documented refusal/error and a malformed result.
3. **Composition:** a `semantic-goal` request that uses the result of one tool as a premise/argument for another. Verify the final facts and the tools actually called.
4. **Loop control:** a situation without premises, an ambiguous one if choices exist, and an external change/error that requires observation or replanning. Do not let a success test mask a request executed with the wrong arguments.

It is not sufficient for the file to parse. Nor does the existence of a plan demonstrate that the API honors the contract. The demonstrative proof must include the request, the context, the generated calls, and the accepted observations. All explanatory materials remain under `docs/`; data and fixtures remain SOP.

## 8. What is generic and what must be authored

The generic engine performs variable binding, regression through capabilities and rules, selection according to policies, compilation of calls, verification of observations, and replanning. Generic binding covers positional/record calls, argv without shell, outcome selectors, and projections into finite structured data. The tool's code may hide a complex algorithm: a solver, a static analysis, a graph computation, or a storage client.

The author supplies the semantics: what success means, what the premises are, in what units the values are, and how effects are confirmed. Names, documentation, or the parameter schema do not replace these bindings. A coding agent can prepare this package from sources and documentation, then the executable examples verify its interpretation. Once the package is accepted, the same engine mechanisms compose it with other tools that use the common vocabulary.
