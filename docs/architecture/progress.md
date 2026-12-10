# How the loop approaches the goal, step by step

**Goal proximity is tracked through obligations and evidence.** The engine identifies what is missing for the goal, which rule or tool could supply that thing, and which premises are still unknown. It performs an operation whose inputs and preconditions are known, then re-checks the situation after the observation.

This explanation uses [normal API execution](../../runs/workspace/01_normal/progress.sop), produced by the current code. The [Walkthrough](../examples/workspace.md) contains the call circuits and the full observations.

## 1. The goal stays fixed; the justification develops

The request calls for `workspace-17` active. The verifiable objective remains the same across all iterations:

```sop
@wanted sg.pattern concept="workspace" theme="workspace-17" property="active"
```

There are two useful possibilities: an inspection can confirm that the workspace is already active; the activation operation can produce the active state if its preconditions are met. The engine explores these possibilities from contracts.

```mermaid
flowchart TD
    G["Active workspace"] --> I["Check whether the workspace is already active"]
    G --> A["Activate workspace"]
    A --> D["Draft status and version"]
    A --> E["Eligibility"]
    E --> O["Known owner"]
    E --> P["Owner has a Pro subscription"]
```

The stubs at the goal indicate alternatives. The preconditions under activation and the premises of the eligibility rule are conjunctive requirements: they must be satisfied together. It is not sufficient for there to be a similar fact about different resources or accounts; unification keeps the same workspace and the same owner.

## 2. The actual execution has three calls

| Moment | What is confirmed | What is missing | Why the next call is chosen |
|---|---|---|---|
| Start | The requested identity: `workspace-17` | State, version, owner | `workspace.inspect` can confirm the goal directly or can supply the data needed for activation. |
| After inspection | `draft`, version `1`, owner `account-7` | `account-7`'s subscription; then eligibility | The regression through the eligibility rule identifies `account.inspect(account-7)`. |
| After the account inspection | Subscription `pro`; the rule derives `eligible` | The activation effect | All preconditions of `workspace.activate` are supported. It is called with version `1`. |
| After activation | `active`, version `2` | Nothing from the primary goal | The observation satisfies `goal.want`; the result is `solved`. |

The first call does not need an owner as an argument. The second call receives the owner obtained from the first observation. The third receives the confirmed version. These values are bound at execution time; the planner does not guess them.

## 3. Where the reasoning is actually visible in the SOP

After the first inspection, the trace contains this link between activation, rule, and account read:

```sop
@proof_22 agent.proof assessment=$assessment_17 kind="tool" pattern=$pattern_23 provider="activate" call="p1_call_2" selected=false cost=1
@proof_27 agent.proof assessment=$assessment_17 kind="rule" pattern=$pattern_28 parent=$proof_22 provider="pro_eligibility"
@proof_32 agent.proof assessment=$assessment_17 kind="tool" pattern=$pattern_33 parent=$proof_27 provider="account_inspect" call="p1_call_1" selected=true cost=0.2
```

This is a fragment of the progress circuit; all references are defined in [the full file](../../runs/workspace/01_normal/progress.sop). `activate` is the candidate operation for the goal. `pro_eligibility` explains one of its preconditions. `account_inspect` is the call chosen now, for the still-missing premise. A `agent.proof kind="tool"` record represents a possible continuation, not an already confirmed result.

After the account observation, the effective inference is recorded separately:

```sop
@inference_65 agent.inference iteration=1 rule="pro_eligibility" conclusion=$known_fact_3
@support_66 agent.support node=$inference_65 fact=$known_fact_1
@support_67 agent.support node=$inference_65 fact=$known_fact_2
```

`known_fact_1` describes the workspace owner; `known_fact_2` describes that account's subscription; `known_fact_3` is eligibility. The identifiers belong to facts actually stored in the history.

The closure has different grounding: the active state observed after the operation, not the eligibility nor the promise from the catalog:

```sop
@obligation_49 agent.obligation assessment=$assessment_47 source="task.want_1" kind="want" concept="workspace" state="supported" parent=$obligation_48 relation="want" pattern=$pattern_51
@support_52 agent.support node=$obligation_49 fact=$known_fact_4
```

In the file, `known_fact_4` is `workspace-17`, `active`, version `2`. This is the concrete reason for `solved`.

## 4. How to read the records

| Type | Meaning |
|---|---|
| `agent.assessment` | Goal evaluation at an iteration and a memory revision |
| `agent.obligation` | Task, query, or condition `want`, with its state and possibly the resolved value |
| `agent.proof` | Fact, rule, tool, conjunction (`conjunction`), or conjunctive condition (`requirement`); descendants preserve the justification |
| `agent.guard` | The value comparison from a rule used in justification |
| `agent.policy-use` | The policy taken into account for the respective candidate |
| `agent.pattern` | The exact condition, with values or variables still unknown |
| `agent.fact` | Fact from history, mode, revision, and its active status at the end of the run |
| `agent.evidence` | The moment and origin of a grounding, preserved at the revision and iteration of the observation or reconfirmation |
| `agent.support` | The link to the facts that support an obligation, an inference, or a derived result |
| `agent.inference` | The application of a rule to confirmed premises |
| `agent.change` | The confirmation, invalidation, or reconfirmation of a fact at a given iteration |
| `agent.completion` | The final status of the execution |

The obligation states are `unexamined`, `unbound`, `bound`, `missing`, `supported`, `completed`, and `ambiguous`. `unbound` means that values are missing to form the condition. `bound` indicates a query whose value was fixed for the task; the supports show the provenance of that binding and may be historical. `missing` means that an already formed condition has no grounding. `supported` indicates the grounding of the condition in that evaluation. `completed` is used for previously closed task dependencies; it does not assert that all their effects persist at the end.

A `agent.fact active=false` can be valid evidence in an earlier evaluation. The field describes the final state. For the evaluation moment, consult the fact revision and the `agent.change` records. This allows tracking both decisions justified at their time and the later withdrawal of evidence.

`agent.fact.observedAt` and `source` describe the final metadata. The `agent.evidence` wires also preserve their historical versions; reconfirming the same value does not rewrite the explanation of a prior decision. `observedAt` is the Unix time in milliseconds and is absent when the moment is unknown. `agent.change kind="reobserved"` indicates an evidence update without changing the semantic value. The `active` state does not automatically mean the evidence is recent enough: temporal eligibility is checked separately, according to the request preferences.

## 5. Progress may require revisiting a conclusion

In the [conflict case](../../runs/workspace/04_conflict/progress.sop), activation discovers a new version and another owner, `account-8`. The old workspace fact and the dependent eligibility are invalidated. `account-7`'s `pro` subscription does not justify eligibility for the new owner. The engine must inspect `account-8` and rebuild the evidence before a new activation.

This revision is progress in model correctness, even if it withdraws a previously satisfied subobligation. That is why the engine does not report a resolution percentage from the number of facts or calls. A single observation can eliminate an alternative, link an argument, or invalidate an entire branch of justification.

Attempted actions are remembered against facts matching their preconditions, capabilities, and policies. An error message with another identifier does not reopen the same attempt. A change in this relevant part of memory can reopen the action. Declared retries have a separate limit per action and per run.

## 6. What approaching the goal means and what can stop it

The loop advances when it obtains a required value, confirms a premise, derives a condition, eliminates an unviable alternative, or confirms a requested effect. The final decision remains a match of all main goal conditions with confirmed facts.

There is no guarantee that any request will reach `solved`. The catalog may have no provider, a policy may exclude the operation, the environment may refuse the effect or may continuously change the information. In these cases, the engine stops explicitly or exhausts the budget. It does not modify the goal definition to artificially produce success.

[The progress tests](../../tests/progress.test.mjs) verify these links: real premises before the conclusion, invalidation after conflict, values linked from queries, and evidence for the final obligation. The browser interface displays the same evaluations and the justification tree, alongside the full SOP circuit.
