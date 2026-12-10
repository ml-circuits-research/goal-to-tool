# The semantic model: what the engine must know

**The engine searches for an executable justification for a declared success condition.** This is the link between the semantic-goal request and tools. A parameter description does not by itself define the success condition or the operation's contribution to it.

The document describes the implemented profile. [The integration guide](../guides/tool-authoring.md) applies it to a complete catalog, and the [walkthrough](../examples/workspace.md) traces the execution of that catalog.

## 1. Components and their responsibilities

| Component | The precise question | Representation |
|---|---|---|
| Purpose | What fact must we be able to confirm at the end? | `goal.intent`, `goal.want` |
| Common vocabulary | What does each fact mean and when do two observations describe the same state? | `fact.spec`, `fact.slot`, `fact.key` |
| Interface | What arguments does the operation receive and what values can it return? | `tool.param`, `tool.local`, `tool.output`, declared types |
| Capability | What possible result justifies exploring this operation and what does it require beforehand? | `tool.provide`, `tool.need` |
| Result protocol | What happened, what can we accept and what must be invalidated? | `tool.outcome`, `tool.observe`, `tool.invalidate`, `tool.reconcile` |
| Logical knowledge | What conclusion follows from already confirmed premises? | `rule.spec`, `rule.when`, `rule.then`, `rule.guard` |
| Policy | Which candidate is admissible and how do we order admissible candidates? | `policy.scope`, `policy.forbid`, `policy.penalty` |
| Effects model | How would an operation modify the hypothetical state used in global search? | `tool.transition`, `tool.effect` |
| Source coverage | Which domain was fully traversed, in which snapshot? | `tool.search`, observations `search-page` |
| Request control | What behavior and what budgets does the user request? | `semantic-goal.preference`, interpreted through the options register |
| Execution continuity | Which operation has already been sent and what can be resumed after restart? | Checkpoint SOP and generation log |


The name of a concept and the names of roles form the common vocabulary. Two tools compose when the results of one match the preconditions of the other, including values, types, and polarity. The tools do not need to know each other.

## 2. The real goal must be expressed as a verifiable obligation

In the API domain, the request is:

```sop
@task semantic-goal.task concept="activate" agent=assistant theme="workspace-17"
```

The semantic contract of the task is:

```sop
@activate_intent goal.intent concept="activate"
@activate_wanted sg.pattern concept="workspace" theme=?theme property="active"
@activate_want goal.want intent=$activate_intent order=1 pattern=$activate_wanted
```

By substitution, the obligation is `workspace theme="workspace-17" property="active"`. The meaning of this declaration is "ensure this state". If a trusted observation in the context already confirms the state, the task is satisfied without a new operation.

"Execute a new activation" has a different criterion: it should require a fact of the type operation evidence, with a new identity provided in the request. "Re-check" can require `knowledge.freshness="current-run"` through a semantic-goal preference; if a distinct verification event is required, its evidence is also declared in the contract. The engine does not deduce these differences from the verb. The author of the semantics declares them.

This choice is decisive for proximity to the real goal. If the objective is delivery of a correct report, the existence of a file with the desired name is an insufficient criterion. The goal must bind the destination to the requested content or to evidence of its validation. A sequence of calls can be perfectly valid for a criterion that is too weak.

## 3. Facts, keys, evidence, and time

A `workspace` has the key `theme`, and `quantity` is the API version. A new observation about the same ID replaces the previous active state. Two contradictory versions in the same batch are rejected; the order of the wires does not decide the truth.

The three modes of memory have different effects:

- `state`: describes the current known state; replacement is done by the declared key.
- `derived`: describes a conclusion supported by other facts; retracting a support invalidates it transitively.
- `receipt`: preserves historical evidence. An old operation result does not automatically become the current state of the resource.

"Current" means current in the confirmed memory of the execution, within the freshness requirements. A fact can exist in the history and still not be eligible due to age or provenance. The observation time is metadata of the evidence, separate from the time of the described event. The world can evolve between two calls. The adapter must compare the expected version with the actual version or provide another verification appropriate to the operation. In the API simulator, this comparison is actually executed before activation.

A `task.depends` dependency is work to be completed before the parent task. After satisfaction, it remains completed in that run. A condition that must remain true before a call is declared in `tool.need`. This distinction allows "create the temporary file, then delete it" without recreating it after deletion.

## 4. The logical rule and the operation have different effects

The eligibility rule is:

```sop
@pro_eligibility rule.spec name="pro-owner-can-activate"
@rule_owner sg.pattern concept="workspace" theme=?resource possessor=?account
@rule_subscription sg.pattern concept="subscription" theme=?account property="pro"
@rule_eligible sg.pattern concept="eligible" theme=?resource purpose="activate"
@eligibility_owner rule.when rule=$pro_eligibility order=1 pattern=$rule_owner
@eligibility_subscription rule.when rule=$pro_eligibility order=2 pattern=$rule_subscription
@eligibility_result rule.then rule=$pro_eligibility pattern=$rule_eligible
```

Applying the rule adds a conclusion to memory. It does not modify the API. Actual activation remains a `workspace.activate` call that requires both the `draft` state and the `eligible` fact.

The same rule serves two mechanisms:

1. **At query time**, it allows reducing the need for `eligible` to owner and subscription. This makes workspace and account inspection tools discoverable.
2. **After observations**, it allows effectively deriving eligibility from confirmed facts. The conclusion preserves the identifiers of the premises.

A rule cannot create unknown values in the conclusion. All conclusion and guard variables must be bound from the body. Guards compare values without inventing new ones. Explicit negation can be a premise; the absence of a fact is not interpreted as negation.

## 5. Policies are separate from domain truth

Eligibility can be true, but a run policy may forbid the operation:

```sop
@no_activation policy.forbid tool=$activate purpose="task"
```

The `$activate` reference is defined in the full API catalog. This policy does not falsify the subscription rule; it excludes a call. A penalty adds a non-negative cost for ordering alternatives. It does not make a forbidden candidate permitted.

Policy conditions use known facts and the call arguments. A conditional prohibition applies when its condition is confirmed. If not knowing a permission must prevent execution, that permission is modeled as a mandatory precondition, not as the absence of a prohibition.

By default, information gathering for a `query` admits `pure` and `read` tools. A world modification to satisfy a query requires an explicit policy. Tasks can also use `write` tools, within the limits of declared policies.

## 6. In what sense the interface is extensible

Ports can describe scalars, records, lists, unions, enumerations, and ranges. Schemas are nominal, and structures are transmitted through semantic-goal value wires. The adapter receives native records and lists. Values such as file identifiers, external resources, or binary objects can be represented through declared identifiers.

The semantics implemented in the core is deliberately precise: fact matching, safe Horn rules with guards, conjunctive scopes evaluated together, reactive regression or finite global search through effect models, queries with declared selection, and policies over calls. Freshness and exhaustiveness are explicit conditions of the proofs used. A complex algorithm can be encapsulated in a `pure` or `read` tool: for example, a constraint solver receives a structured model and produces facts about a verified solution. Other consumers bind to these facts through contracts.

This path allows integrating operations with very different algorithms. It does not mean that any temporal or probabilistic logic, or any semantic-goal proposition, already has an interpretation in the core. Such a semantics must be expressed through profile facts and operations or implemented as an explicit extension. The [Guide](../guides/tool-authoring.md) indicates exactly the author's obligations and the required checks.
