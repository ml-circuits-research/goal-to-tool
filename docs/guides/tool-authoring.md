# How to describe the semantics of a new tool

For v6 integration starting from **existing code and documentation**, begin with the [coding agent procedure](../tools/authoring.md) and the [binding schema](../tools/bindings.md). This guide develops the semantic contract on the workspace domain and remains valid for hand-written or declaratively bound adapters.

To compose a tool, the engine must know **the relationship between the available data, the call conditions and the observable results**. Parameter names explain the interface; patterns explain why the call can help the request. The internal algorithm remains in the adapter.

This guide uses a complete API domain: inspecting and activating a workspace. [The full catalog](../../examples/workspace/catalog.sop) contains all schemas, variables, rules and results, without references to the file catalog. [The simulator](../../lib/workspace-simulation.mjs) implements the API state, and [the five cases](../../examples/workspace/scenarios.sop) use the same catalog. There are no branches on the scenario identifier in the planner or in the adapters.

## 1. Start with the satisfaction condition

The semantic request is:

```sop
@task semantic-goal.task concept="activate" agent=assistant theme="workspace-17"
```

The executable sense of `activate` is declared separately from any tool:

```sop
@activate_intent goal.intent concept="activate" description="Ensure that the specified workspace is active."
@activate_wanted sg.pattern concept="workspace" theme=?theme property="active"
@activate_want goal.want intent=$activate_intent order=1 pattern=$activate_wanted
```

`?theme` binds to `workspace-17`. The goal becomes the existence of actual evidence that this resource is active. Calling a specific operation is not required. If the active state is already confirmed in context, execution can have zero calls.

The modeling decision is important: "ensure the active state" and "execute now an identified activation" have different satisfaction conditions. For the second request, evidence of the requested event and its identity must be modeled, then explicitly required in `goal.want`. A `description` field does not change this semantics.

## 2. Define the common vocabulary

A tool does not invent a private representation for information that other tools must consume. In this domain there are five concepts:

| Concept | Roles and sense | Identity and duration |
|---|---|---|
| `workspace` | `theme`: ID; `property`: `draft` or `active`; `quantity`: version; `possessor`: the owner account ID | Current state, the `theme` key |
| `subscription` | `theme`: account; `property`: the `basic` or `pro` plan; `quantity`: the account version | Current state, the `theme` key |
| `eligible` | `theme`: workspace; `purpose`: the permitted operation, here `activate` | Derived fact, supported by observed states |
| `problem` | `theme`: the resource or operation; `property`: the problem code | Historical evidence |
| `operation` | `theme`: the identity of the original operation; `property`: `confirmed` | Historical confirmation |

The effective schema of the resource is:

```sop
@workspace fact.spec concept="workspace" mode="state" description="Observed workspace snapshot; quantity is its optimistic concurrency version."
@workspace_id fact.slot fact=$workspace role="theme" datatype="string" required=true
@workspace_status fact.slot fact=$workspace role="property" datatype="string" required=true
@workspace_version fact.slot fact=$workspace role="quantity" datatype="integer" required=true
@workspace_owner fact.slot fact=$workspace role="possessor" datatype="string" required=true
@workspace_key fact.key fact=$workspace role="theme" order=1
```

An observed fact `workspace` must contain all of these roles. A selector may request only the ID or the ID and the state. The key states that the new version replaces the current information about the same resource; old versions remain in history.

Types alone do not define semantics: two integer fields can represent a version or a quantity. The meaning of the role is declared for each concept and is preserved across producers and consumers. If a source names the plan `premium`, the adapter can normalize to the agreed canonical concept; for an equivalence dependent on other facts, an explicit rule is declared.

A port can also use a record, a list, a union, or a scalar type restricted by enumeration or range. These types are declared through `type.spec` and the associated fields. Structured values are carried through auxiliary semantic-goal wires, then decoded into the native values received by the adapter. They must not be converted into free text to traverse the engine. [The type reference](../reference/schemas.md) and [the composition tests with structured data](../../tests/structured.test.mjs) show the executable profile; recursive type definitions are not included.

## 3. Separate inputs, outputs, and local variables

The activation contract starts as follows:

```sop
@activate tool.spec name="workspace.activate" handler="workspace.activate" kind="write" cost=1 retries=0 idempotent=true description="Activate a draft workspace using an expected version; only pro owners qualify."
@activate_resource tool.param tool=$activate name="resource" variable=?resource datatype="string" required=true
@activate_version tool.param tool=$activate name="version" variable=?version datatype="integer" required=true
@activate_owner tool.local tool=$activate variable=?owner datatype="string" description="Owner obtained from the confirmed workspace precondition."
@activate_new_version tool.output tool=$activate name="newVersion" variable=?newVersion datatype="integer"
```

This is a fragment of the complete catalog; the other outputs describe data that can occur on conflict or refusal.

`resource` and `version` are arguments passed to the adapter. `owner` is a local variable: it is bound from preconditions and constrains result validation, without being an additional API parameter. `newVersion` is unknown before execution and must be observed after the call.

The distinct declarations prevent a common confusion: a value from a precondition is already available or must be obtained beforehand; an output value is produced by the call. The same variable is not declared in both categories. For a function that receives text and produces other text, `?inputText` and `?outputText` are used, for example.

By default, an output has `scope="call"`: all observations of the fact that uses it must bind the same value. If a search returns multiple rows and each row has a different ID or path, that output is declared `scope="row"`. A typed list can instead represent a single value of an output `call`. The choice between these two representations must reflect how consumers use the result.

All data that affects the choice or execution must be represented in arguments or in verifiable preconditions. If the adapter reads an external resource, the expected version allows detecting changes between plan and execution.

## 4. Declare the preconditions and the possible result

```sop
@activate_draft sg.pattern concept="workspace" theme=?resource property="draft" quantity=?version possessor=?owner
@activate_eligible sg.pattern concept="eligible" theme=?resource purpose="activate"
@activate_active sg.pattern concept="workspace" theme=?resource property="active" quantity=?newVersion possessor=?owner
@activate_need_draft tool.need tool=$activate order=1 pattern=$activate_draft
@activate_need_eligibility tool.need tool=$activate order=2 pattern=$activate_eligible
@activate_provide tool.provide tool=$activate pattern=$activate_active
```

These relations allow a concrete deduction: if `workspace-17` active is required, this tool is a candidate. The call requires an observation of the `draft` state, its version, and eligibility. The request must not enumerate these preparations.

`tool.provide` declares a possible capability. It does not guarantee success, does not produce a fact, and does not confirm eligibility. It allows the planner to regress from the desired result to the necessary conditions. At execution time, all preconditions must be found in confirmed memory.

The `tool.need` order establishes the order of resolving preconditions in the current implementation. Bindings between variables transmit information among them. An unknown ID, produced by an inspection, can later become the argument of another call.

## 5. Put auxiliary knowledge in a rule

The `pro` subscription owner makes the workspace eligible for activation:

```sop
@pro_eligibility rule.spec name="pro-owner-can-activate"
@rule_owner sg.pattern concept="workspace" theme=?resource possessor=?account
@rule_subscription sg.pattern concept="subscription" theme=?account property="pro"
@rule_eligible sg.pattern concept="eligible" theme=?resource purpose="activate"
@eligibility_owner rule.when rule=$pro_eligibility order=1 pattern=$rule_owner
@eligibility_subscription rule.when rule=$pro_eligibility order=2 pattern=$rule_subscription
@eligibility_result rule.then rule=$pro_eligibility pattern=$rule_eligible
```

Applying the rule does not make an API request and does not change the world. It produces a logical consequence from confirmed facts. The conclusion variables come from premises; the rule does not invent an account or workspace ID.

The rule has two complementary uses. In backward search, it explains what information must be obtained for `eligible`. In memory inference, it actually produces the derived fact after the premises are confirmed. That is why `account.inspect` can be discovered even if the initial request does not mention a subscription.

Eligibility proof depends on the resource version and the observed subscription. If the owner changes, the old support is invalidated. A different inspection may be required for the new owner. Simply keeping `eligible` permanently would wrongly authorize an operation.

An auxiliary rule is different from a preference and from a constraint: it asserts a true relation in the model. A preference orders admissible candidates; a constraint forbids certain calls. The cost declared by this catalog is a numeric preference; the eligibility rule is a domain condition. It does not simulate a preference through an invented fact.

For example, the following additional declaration forbids activation for the purpose of executing a task:

```sop
@forbid_activation policy.forbid tool=$activate purpose="task"
```

This is a policy variant, not a line of the five-demonstration catalog. The reference `$activate` is defined in the catalog above. The resource may be eligible in the API sense and yet the call may be inadmissible in that particular session. [The domain tests](../../tests/workspace.test.mjs) verify this situation with zero activations.

`policy.penalty` adds a nonnegative cost to an admitted candidate, and `policy.scope` establishes which categories of tools are permitted for `query` or `task`. A penalty does not cancel a prohibition. In the default profile, resolving a query may use reads and pure computations; a write effect must be justified by the goal of a task. The full reference for these fields is in [scheme](../reference/schemas.md).

## 6. Describe all relevant results of the call

The contract does not end at the favorable case. The full catalog declares:

| Result | Effect in the world | Required observation | Continuation |
|---|---|---|---|
| `ok` | The activation was applied | Workspace active, new version and same owner | Updating and verifying the goal |
| `already` | No new change | Workspace already active | Updating and verifying the goal |
| `conflict` | The activation was not applied | The current state, version and owner | Invalidation and replanning |
| `denied` | No change | The observed binding and the problem | Explicit stop |
| `missing` | No change | The problem for the requested resource | Invalidating the old state and stopping |
| `uncertain` | Effect unknown to the agent | No unconfirmed success claim | Reconciliation |

For success:

```sop
@activate_ok tool.outcome tool=$activate name="ok" action="continue" applied="yes"
@activate_ok_observed tool.observe outcome=$activate_ok pattern=$activate_active required=true
@activate_selector sg.pattern concept="workspace" theme=?resource
@activate_ok_invalidate tool.invalidate outcome=$activate_ok pattern=$activate_selector
```

The invalidation selector is bound exclusively from the `resource` input. The new state is integrated after the entire observation is accepted. It cannot be held simultaneously with the current state `draft` and the current state `active` for the same key.

On conflict, separate outputs are used for the newly observed owner and state. These are not required to coincide with the old owner from the precondition. On success, the owner identity is verified against that precondition. This distinction is part of the semantics of the operation, not a serialization detail.

## 7. Write the adapter at the same semantic boundary

The adapter receives the workspace ID and the expected version. The simulator implementation:

1. Looks up the resource in the simulator's real table.
2. Compares the current version with the one passed in; on a mismatch it returns `conflict`, without activation.
3. Verifies the effective owner's subscription, since the world may have changed after observation.
4. Changes `draft` to `active` and increments the version.
5. Records the result under the operation identity and emits a semantic-goal circuit.

There is no function that takes the scenario name and returns the expected response. Incident files inject changes before a certain call or loss of the response after the effect. The goal, plan, and continuation are computed by the engine.

In a real integration, the same adapter can call an endpoint with version checking. The HTTP method, endpoint, authentication, and response conversion are the adapter's responsibilities. A single generic handler can serve multiple concrete contracts, but each schedulable operation needs its own semantic relations.

For a command, the separation is identical: the executable and the `argv` tokens describe the invocation, while the preconditions and observations describe the meaning. A tool "run any command" that only promises text and an exit code does not, by that, say that it can satisfy a goal such as activating a workspace.

## 8. Correlate uncertain effects with the original operation

```sop
@activate_uncertain tool.outcome tool=$activate name="uncertain" action="reconcile" applied="unknown"
@activate_reconcile tool.reconcile tool=$activate using=$status port="operation" receipt=$status_confirmation
@status_confirmation sg.pattern concept="operation" theme=?operation property="confirmed"
```

The reconciliation tool receives the identity of the original activation, not the identity of its own call. It must return that confirmation and the facts of the original result. The executive verifies both links before integrating the success and its invalidations.

In the simulator, the operation registry prevents reapplying an effect for the same identity. Reusing the identity with different arguments is rejected. An integration with external services must bind the identity to the real deduplication mechanism or the operation registry. The `idempotent` declaration describes the behavior, but does not fabricate a missing confirmation.

## 9. Verify the meaning, not just the catalog shape

The verification commands are:

```sh
node --test tests/workspace.test.mjs
node scripts/workspace-demo.mjs
```

The tests separately check the effective state of the resource, the agent's information, the absence of activation for plan `basic`, the rediscovery of the new owner after a conflict, and the existence of a single effect after reconciliation. [The Walkthrough](../examples/workspace.md) tracks the same results in the generated circuits.

For a new tool, the review questions are concrete: which fact satisfies the request; which arguments must be known; from which observations they come; which relations allow the preconditions to be deduced; which changes invalidate the information; which evidence each result produces; and how an effect is identified if the response is lost. If these questions have compatible declarative answers, the engine can compose the tool with the other producers and consumers of the same vocabulary.

An arbitrary interface and arbitrary logic are two different requirements. A solver, an optimizer, or a computation command can receive structured data and return declared results, without the core implementing its algorithm. The auxiliary rule explains relations in the engine's logical profile; the adapter executes the computation that exceeds that profile. If using a result requires an additional verification, a verifier tool can produce the fact needed for continuation. The generality lies in composing these explicit contracts, not in automatically extracting semantics from a list of parameters.

## 10. Add an effect model if the tool participates in global planning

For a write that must be ordered together with other writes, also declare `tool.transition`/`tool.effect`. The model identifies a contract result and explains the state additions and deletions. It must cover the relevant state effects; otherwise the search could assume that a condition remains true after a tool that invalidates it.

[The deployment domain](../../examples/global/catalog.sop) explicitly declares that starting replaces the stopped state of the service. Migration requires the service stopped. From these relations, the engine finds the order migration → start for the conjunctive goal "migrated database and service started". The request does not provide this order.

Modeled effects must be determined from arguments and premises. The unknown outputs of an algorithm are not fabricated by the planner. A tool without a model remains usable through reactive regression and observation; a request that requires global planning requires the necessary models for the chosen writes. [The global guide](../architecture/global-planning.md) explains the boundary between the optimistic model and the actual results.

## 11. Declare separately what a search proves

A tool that returns a few objects does not prove that the source no longer contains others. If the tool can certify traversal of the source, declare `tool.search` with the logical domain, the source identity, and the pagination ports. [The inventory catalog](../../examples/knowledge/catalog.sop) is an executable example.

The adapter returns the facts found and a wire `search-page`: source, snapshot, selector, received cursor, next cursor, result count, and complete/partial status. The controller checks the link to the call and the ordering of pages. A changed snapshot is not mixed with previous pages to claim exhaustiveness.

Observation time and source are evidence metadata. If the tool reads a stale copy, the moment it responded is not automatically the moment that copy reflected the world. For paginated responses, the adapter can provide the snapshot's stable time; for imported data, the provenance and time of each record are preserved.

Protocol concepts, such as `tool-result`, `search-page`, `evidence`, and the `value-*` carriers, have interpretations reserved at their respective boundaries. They must not be reused for domain facts with a different meaning. Knowledge about application objects uses its own canonical vocabulary declared in `fact.spec`.

## 12. Connects preferences and resumption without changing the tool's semantics

Request preferences can select the planning mode, forbid a tool, add cost, require recent or complete evidence, and set budgets. The catalog describes the capability; the preference restricts its use in the current execution. The [documented registry](preferences.md) enumerates all executed options.

For persistent integration, the handler must preserve the meaning of the operation's identity. After an interruption, it may receive the same operation or a request to reconcile it. If it deduplicates, it must also check argument consistency: the same identity with different arguments is an error. If it cannot confirm an effect, it must return an explicitly unconfirmed result.

The agent's journal preserves control and knowledge; the service registry preserves actual effects. These two responsibilities are illustrated by the [two-process demonstration](../architecture/persistence.md). A `idempotent=true` declaration is a contract of the adapter and must be backed by its implementation.
