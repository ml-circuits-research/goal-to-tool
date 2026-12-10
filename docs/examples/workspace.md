# An API request traced through to the confirmed effect

This example uses a catalog separate from the one for files: [workspace/catalog.sop](../../examples/workspace/catalog.sop). The engine receives a task `activate`; it discovers the resource owner, looks up the subscription, infers eligibility and performs an activation conditional on the version. The operations are implemented by [a stateful API adapter](../../lib/workspace-simulation.mjs), with no conditions based on the scenario name.

For reproduction:

```sh
node --test tests/workspace.test.mjs
node scripts/workspace-demo.mjs
```

The generated files are in `runs/workspace/`. The [authoring guide](../guides/tool-authoring.md) explains all modeling decisions; here we follow how those declarations become an execution.

## 1. What the agent receives and what exists only in the world

In the [normal case](../../examples/workspace/01_normal/request.sop), the full request is:

```sop
@task semantic-goal.task concept="activate" agent=assistant theme="workspace-17"
```

[Context](../../examples/workspace/01_normal/context.sop) is empty. The state below is loaded only by the simulator; it is not provided to the planner:

```sop
@resource workspace.resource name="workspace-17" status="draft" version=1 owner="account-7"
@account workspace.account name="account-7" plan="pro" version=1
```

These are wires for configuring the simulated world, distinct from the facts `semantic-goal.info` that the agent will receive from calls. The agent does not yet know whether the resource exists, what state it has, or who holds it.

`goal.want` translates the task's meaning into the `workspace` condition with `theme="workspace-17"` and `property="active"`. This is the result verified at the end. Neither the existence of a plan nor a response labeled `ok` alone satisfies the condition.

## 2. How the obligation is decomposed

The catalog offers two relevant capabilities for the desired state:

| Candidate | What it provides | What it requires beforehand |
|---|---|---|
| `workspace.inspect` | An observation of the current state; the resource might already be active | The resource ID |
| `workspace.activate` | An active state after executing the operation | Observed workspace `draft`, expected version and eligibility |

The first inspection is a cheaper candidate. If it observes `active`, the goal is already satisfied. In this case it observes `draft`; the information helps prepare the activation, but does not confirm the goal.

For activation, the precondition `eligible` is justified by a rule, not by a tool that arbitrarily returns the verdict:

| Obligation | Justification method |
|---|---|
| `workspace-17` must be activated | Candidate `workspace.activate` |
| The current version of state `draft` must be known | Observation `workspace.inspect` |
| `workspace-17` must be eligible | Rule `pro-owner-can-activate` |
| The owner must be known | The same fact `workspace` observed |
| The owner must have subscription `pro` | A fact `subscription`, obtained via `account.inspect` |

This is an obligation tree. Provider alternatives are branches to choose among; a provider's preconditions must be satisfied together. References and variables determine the data passed between branches.

Resource inspection binds the owner to `account-7`. Through the shared variable in the auxiliary rule, the engine learns which account to inspect. The initial request does not contain that account or the name of tool `account.inspect`.

## 3. Where inference appears and where the effect appears

A subscription observation `pro`, together with the owner observation, justifies the fact:

```sop
@eligibility semantic-goal.info concept="eligible" theme="workspace-17" purpose="activate"
```

This fragment shows the form of the derived fact; the internal proof identifier is found in the progress log. There is no additional API call to apply the rule. Memory retains the supports, so eligibility can be retracted if one of the premises loses validity.

Activation can now be compiled with two determined arguments: `resource="workspace-17"` and `version=1`. Before the call, the executive re-checks the confirmed preconditions. The adapter independently verifies the version and the actual subscription, changes the state to `active`, increments the version, and emits the result observation.

The rule produced knowledge; the tool produced an effect. The observation of that effect produces the new known state. The separation can be traced in three files: the plan circuit, the semantic-goal observation, and `world.sop`, the simulator's actual state.

Normal execution produced the following three calls:

| Call | Circuit and observation | Confirmed consequence |
|---|---|---|
| 1. `workspace.inspect` | [Plan](../../runs/workspace/01_normal/iterations/001.plan.sop), [observation](../../runs/workspace/01_normal/iterations/001.observation.sop) | `draft`, version `1`, owner `account-7` |
| 2. `account.inspect` | [Plan](../../runs/workspace/01_normal/iterations/002.plan.sop), [observation](../../runs/workspace/01_normal/iterations/002.observation.sop) | Subscription `pro`; the rule derives eligibility |
| 3. `workspace.activate` | [Plan](../../runs/workspace/01_normal/iterations/003.plan.sop), [observation](../../runs/workspace/01_normal/iterations/003.observation.sop) | `active`, version `2` |

Each call has its own fingerprint of relevant facts. The subscription observation does not change the resource information that `workspace.inspect` depends on, so that read is not repeated. This avoidance of repetition does not constitute a general guarantee of minimizing the number of calls.

The final observation is exactly:

```sop
@observation semantic-goal.info concept="tool-result" name="workspace_01_normal_operation_3" property="ok" agent="workspace.activate" given=$observation_fact_1
@observation_fact_1 semantic-goal.info concept="workspace" property="active" quantity=2 theme="workspace-17" possessor="account-7"
```

The second fact satisfies the condition required by the task. In [the actual log](../../runs/workspace/01_normal/events.sop), the inference appears as a separate event from `observed` and `invoked`.

## 4. What progress means in this execution

[The progress journal for the normal case](../../runs/workspace/01_normal/progress.sop) retains obligation assessments, choice rationale, and support modifications. It enables specific questions: what was missing; why the appeal was relevant; what was found; which obligation became substantiated; and which evidence was invalidated.

This fragment is extracted from the actual log; the references are defined in the full document:

```sop
@inference_60 agent.inference iteration=1 rule="pro_eligibility" conclusion=$known_fact_3
@support_61 agent.support node=$inference_60 fact=$known_fact_1
@support_62 agent.support node=$inference_60 fact=$known_fact_2
```

`known_fact_1` is the observed workspace with owner `account-7`; `known_fact_2` is subscription `pro` of that account; `known_fact_3` is the derived eligibility. Applying the rule thus has two identifiable supports. In the same file, the tree `agent.proof` shows that the rule made the call `account.inspect` relevant, and the final evaluation links obligation `active` to the observation produced by activation.

The numbers `iteration` start from zero, and the file names in `iterations/` start from `001`. The `active` field of a `agent.fact` describes its state at the end of the log; intermediate evaluations refer to the historical facts used at that time. The full semantics of these threads is explained in [the document on progress](../architecture/progress.md).

The number of facts is not a resolution percentage. After inspecting the subscription there may be several facts and a derived eligibility, while goal `active` is still unsatisfied. An inspection call may return the same state and add no information; excluding that attempt in the same state allows exploring another continuation.

Nor does the number of nodes in the plan necessarily decrease. Regression can replace one obligation with several premises. An external change can reopen an already supported obligation. The only success condition is that the task's obligations are satisfied by the memory confirmed at final verification.

## 5. The conflict changes the required information

In [the conflict case](../../examples/workspace/04_conflict/events.sop), the incident is:

```sop
@change workspace.incident handler="workspace.activate" occurrence=1 kind="change" resource="workspace-17" owner="account-8"
```

The incident changes the owner and increments the version before the first activation. It does not tell the engine what to call next. The activation receives the old version and reports `conflict`, without the requested effect. The observation states that the resource now has version `2` and owner `account-8`.

This is [the actual response of call 3](../../runs/workspace/04_conflict/iterations/003.observation.sop):

```sop
@observation semantic-goal.info concept="tool-result" name="workspace_04_conflict_operation_3" property="conflict" agent="workspace.activate" given=$observation_fact_1 given=$observation_fact_2
@observation_fact_1 semantic-goal.info concept="workspace" property="draft" quantity=2 theme="workspace-17" possessor="account-8"
@observation_fact_2 semantic-goal.info concept="problem" property="conflict" theme="workspace-17"
```

The old resource observation is replaced. Eligibility grounded on owner `account-7` loses one support and is withdrawn. The fact that `account-7` has plan `pro` may remain true, but it no longer justifies activating this workspace.

The rule is reapplied for the new owner. `account-8`'s subscription must be obtained, then the activation can be attempted with version `2`. The second activation produces state `active`, version `3`. The test explicitly checks the two versions passed and inspects the new account between attempts.

In [the recorded execution](../../runs/workspace/04_conflict/events.sop), call 5 inspects `account-8`, and call 6 activates using version `2`. Call 4 inspects the resource again: the conflict changed the facts relevant to that read. The result matches the information received at the conflict, so it produces no new facts.

[The conflict's progress journal](../../runs/workspace/04_conflict/progress.sop) explicitly preserves the withdrawal of the old eligibility:

```sop
@change_101 agent.change iteration=2 kind="invalidated" fact=$known_fact_1
@change_102 agent.change iteration=2 kind="invalidated" fact=$known_fact_3
```

The first fact is the old workspace state, and the second is the eligibility that depended on it. The references are defined in the full journal. This is evidence of withdrawing an intermediate premise, even though the main task remains the same.

## 6. The lost response does not justify repeating the effect

In [the uncertain result case](../../examples/workspace/05_uncertain/events.sop), the activation is applied, but the simulator returns `uncertain`. The identity of the original operation remains in the registry.

The contract sends the executor to `operation.status`, with that identity as the argument. The verification tool has its own call identity; the confirmation from the content must refer to the original activation. The executor also checks fact `workspace active` against the original arguments and preconditions.

The world reaches version `2`, with a single activation effect. The observed confirmation allows declaring success; the lack of confirmation could not be replaced with the assumption that the call probably succeeded.

[The verification call observation](../../runs/workspace/05_uncertain/iterations/004.observation.sop) shows both identities:

```sop
@observation semantic-goal.info concept="tool-result" name="workspace_05_uncertain_operation_4" property="ok" agent="operation.status" given=$observation_fact_1 given=$observation_fact_2
@observation_fact_1 semantic-goal.info concept="operation" property="confirmed" theme="workspace_05_uncertain_operation_3"
@observation_fact_2 semantic-goal.info concept="workspace" property="active" quantity=2 theme="workspace-17" possessor="account-7"
```

Operation `4` confirms operation `3`. [The effects journal](../../runs/workspace/05_uncertain/actual-effects/001.sop) contains a single activation.

## 7. How to verify results without confusing the agent with the simulator

For each case, `report.sop` contains the status, `events.sop` the events, `progress.sop` the justifications, and `iterations/` the plan–observation pairs. `beliefs.sop` is what the agent knows; `world.sop` is the actual state of the virtual API. Journal `actual-effects/` verifies the applied changes and is not directly accessible to the planner.

[The tests](../../tests/workspace.test.mjs) verify these two perspectives separately. Case `basic` must remain `draft`, with no activation call. The already-active case must have zero calls. An additional policy that forbids activation must keep zero effects even if the world contains a subscription `pro`.

The results generated for the five fixtures are:

| Case | Observed status | Calls | Activations applied | Final state of the resource |
|---|---|---:|---:|---|
| [Normal](../../runs/workspace/01_normal/report.sop) | `solved` | 3 | 1 | `active`, version `2`, owner `account-7` |
| [Already active](../../runs/workspace/02_already_active/report.sop) | `solved` | 0 | 0 | `active`, version `4`, owner `account-7` |
| [Basic subscription](../../runs/workspace/03_ineligible/report.sop) | `blocked` | 2 | 0 | `draft`, version `1`, owner `account-7` |
| [Owner conflict](../../runs/workspace/04_conflict/report.sop) | `solved` | 6 | 1 | `active`, version `3`, owner `account-8` |
| [Indeterminate result](../../runs/workspace/05_uncertain/report.sop) | `solved` | 4 | 1 | `active`, version `2`, owner `account-7` |

[The SOP summary](../../runs/workspace/summary.sop) is produced by the demonstration script. The `expected` field in the manifest is used only for verification, without being passed to the engine or the adapter.

The same mechanism extends to other APIs through a vocabulary of states and relations, contracts for operations, and adapters that report results at the same semantic boundary. The workspace catalog does not add special concepts to the engine core.
