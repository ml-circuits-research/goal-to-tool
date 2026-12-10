# The executable semantics of the loop

The engine alternates between goal checking, searching for a continuation, executing a call, and integrating the observation. The same operations are used for the file catalog and for the API catalog. Domain semantics live in contracts and rules; the algorithms of the operations live in adapters. [The model](model.md) separates these components, and the [walkthrough](../examples/workspace.md) shows a complete execution.

The central invariant is: **a declared capability justifies exploring a plan; confirmed facts and their justified consequences permit execution and satisfaction of the goal.** A future output port is not introduced as a fact in memory.

## 1. The request produces verifiable obligations

[The interpreter](../../lib/goals.mjs) requires a root `semantic-goal.task` addressed to `assistant`. Its concept is bound through `goal.intent` to one or more obligations `goal.want`. The order is used by reactive regression; global planning keeps all conditions together. The variables of these obligations carry the names of the roles from the task.

For example, the API catalog defines activation as follows:

```sop
@activate_intent goal.intent concept="activate" description="Ensure that the specified workspace is active."
@activate_wanted sg.pattern concept="workspace" theme=?theme property="active"
@activate_want goal.want intent=$activate_intent order=1 pattern=$activate_wanted
```

For `theme="workspace-17"`, the satisfaction condition is a confirmed active state of that resource. If the state already exists in the context, no new call is necessary. A goal that requires a new event must request the identified proof of that event.

`depends` orders tasks or queries. **A dependent task, other than the root, is marked completed after its first satisfaction in the current execution.** A subsequent operation that modifies the same resource does not execute it again. The marking belongs to the logical execution and is kept in the checkpoint, so that resuming in another process does not repeat the completed dependency. If a condition must also be true at the end, it must be included in the root's obligations. These are reverified; several `goal.want` do not constitute a transaction.

The context contains wires `info`, auxiliary values, and possibly preferences. The request's wires `semantic-goal.preference` are bound through `given` and configure the mechanisms documented in the [preferences guide](../guides/preferences.md). The metadata `evidence` keeps the moment and the source of an observation separately from the roles of the fact. The facts `info` referred to by the root through `given` are imported into memory. A `attachment` represents data; its content does not become an instruction. Task roles without declared interpretation are rejected, not ignored.

## 2. Queries bind unknown values

A query used as an argument extracts the value of the marked role `asked`; in its absence, it uses the role declared through `query.binding`. For a file it may be `location`; for a computation it may be `quantity` or `property`. The value may be scalar or structured, if the role's schema and the declared type permit representing it.

References between queries are resolved before the query that consumes them. Cycles are rejected. Matching is done toward the memory admitted by the freshness and provenance requirements. In the default mode `selection="unique"`:

- A distinct value binds the argument and keeps the supports that justify it.
- No value produces an obligation to obtain the information.
- Several distinct values produce `needs_input`.

By default, a task fixes its inputs only after resolving all values and dependencies. On subsequent iterations, the same values instantiate its obligations. Thus, a task that replaces the value found by its own query does not end up chasing the new value indefinitely. A completed dependency also keeps the bindings of the queries used, so that a reference to the same wire remains coherent. The `execution.task-binding="live"` preference selects reevaluation of the inputs at each iteration.

The binding cache preserves values and provenance; it does not declare that source facts are still true. Later, a reused query has state `bound`, and its supports may be historical. These supports are not added as current premises of a subsequent call. Tool preconditions and satisfaction conditions are verified separately in the current eligible memory. The host retains `options.taskBindings` across calls `nextObjective`; the executive serializes it into a checkpoint. [The verifiable example](../../tests/task-bindings.test.mjs) shows the difference between `stable` and `live`.

With `coverage="known"`, uniqueness is reported relative to the available information. With `coverage="complete"`, the controller requires closure of the declared source and domain traversal, on a consistent snapshot. An empty result can become `not_found` only after this verification. `selection="all"` binds a list, and `selection="first"` chooses deterministically in canonical structural order. Value selection and exhaustiveness are separate options. Absence of a fact is not negation. A negative fact must be asserted explicitly. The profile does not automatically turn `polarity=asked` into a yes/no response policy and does not implicitly interpret quantifiers or superlatives.

## 3. Regression and global planning

[The planner](../../lib/planner.mjs) starts from the first unsatisfied obligation. It can use an existing fact, a `tool.provide` capability, or the conclusion of a rule. Provider alternatives form choice branches; a provider's preconditions must be satisfied together.

Matching is directional: a selector may require only some roles, and the values present are unified structurally. Each tool or rule instance receives fresh variables. Substitutions circulate between premises, without conflating two independent uses of the same name. Unification rejects recursive bindings; the search avoids reappearing of the same scope, modulo variable renaming, on the current branch.

In the API domain, `workspace.activate` requires `eligible`. The eligibility rule requires the workspace with its owner and the `pro` subscription of that owner. Regression by rule can discover `account.inspect`, even if the subscription was not mentioned in the user's request.

The regression agenda is best-first, ordered by a conservative lower bound on cost. The cache retains candidates for patterns equivalent modulo variable renaming, not all answers of an SLG tabling. Solution and expansion limits can truncate the result.

A still-unbound guard can remain possible in the optimistic search. It must be verified on confirmed values before the inference actually produces the conclusion. The plan cannot substitute this verification with an assumption.

The proof is transformed into a finite graph of calls. Identical calls within the same candidate are merged, and the dependency edges are merged with them. Still-unknown results receive `agent.output` ports, referenced by future arguments. The graph is checked for cycles. Rules do not become calls: they link justifications and transmit dependencies to the calls that obtain the premises.

For conjunctive goals with interfering effects, [the global planner](global-planning.md) searches in the finite space of `tool.transition` and `tool.effect` models. It applies additions and deletions on hypothetical copies, recomputes consequences, and searches for a state in which all conditions are true. A* uses a priority queue, a cost lower bound, persistent states, and a finite domain of values, with explicit budgets. Incompatible conditions of the same identity are detected before the effects.

Module `global` requires models for the writes used. When observations are missing, regression can provide an initial read call or pure computation, after which the global search resumes. Module `auto` activates this search for conjunctions whose relevant part has sufficient models; in the other cases it retains regression. No hypothetical fact from the search is introduced into confirmed memory.

## 4. Inference produces confirmed knowledge

[The rule engine](../../lib/inference.mjs) completes backward search by applying rules over memory. A rule has premises `rule.when`, a single conclusion `rule.then`, and optionally guards. The variables of the conclusion and of the guards must originate from the premises; the conclusion must use a concept `derived`.

Implemented guards compare values or test membership in a list. They do not automatically compute new values, do not build functional terms, and do not invent entities. Numeric comparisons do not implicitly convert text to a number. Explicit negation is a matching fact; the absence of a premise is not treated as negation.

Inference joins across premises, checks guards, and adds fully determined conclusions, with the supports for each proof. Repeats rounds until a fixed point or the configured limit. A round is integrated atomically. If two conclusions assign incompatible values to the same derived identity, the result is `invalid_knowledge`, instead of an order-dependent choice among rules.

The default strategy is incremental. After the first closure, new evaluations are anchored in added or updated facts. After supports are withdrawn, affected conclusions are re-searched to find any alternative proofs. The `full` strategy is a verification reference that does not reuse the incremental cursor. [Storage and inference documentation](storage.md) describes the indexes, diffs, and tested properties.

Regression explains **what must be found**; inference confirms **what follows from what has been found**. A rule does not call an API on its own and does not modify the world.

## 5. Policies filter and order candidates

[Policies](../../lib/policy.mjs) come in three forms: `policy.scope` allows or forbids tool categories for `query` or `task`; `policy.forbid` excludes a tool; `policy.penalty` adds a nonnegative cost. Bans and penalties can have a condition expressed as a pattern over known facts.

By default, a query can use pure computations and reads, without writes. A task can have effects, subject to the declared policies. Conditions depending on future arguments are reevaluated after they are bound; the executor re-checks the admissibility of the selected call before invocation.

Request preferences can disable a tool, add a penalty, restrict retries, or forbid writes. They do not override catalog bans. Request budgets are constrained by the hard limits provided by the host. Uninterpreted options are errors, not ignored comments.

Domain precondition and policy have distinct roles: a workspace can be eligible in the API, while the session can actively forbid activation. A penalty orders the remaining candidates and does not override a ban. The planner compares the sum of effective costs of distinct calls; ties are broken deterministically.

## 6. The SOP circuit is the effective execution boundary

[The executor](../../lib/engine.mjs) selects a call with no outstanding dependencies, with determined arguments. It checks all preconditions in confirmed memory, then serializes the plan. [The decoder](../../lib/calls.mjs) reads the emitted SOP circuit and verifies the contract identity, ports, types, references, dependencies, and command tokens. The adapter receives the decoded values from that circuit.

Parameters are call inputs. `tool.local` declares variables obtained from preconditions, kept for result verification. `tool.output` declares values produced later. An output variable cannot be used as already-available information in the preconditions of the same tool.

Executables and `argv` tokens are separate. A shell expression is not composed from metadata. A real adapter decides how to pass structured values to an API, a process, or a solver; the contract keeps the same semantic obligations.

Only the `selected=true` call is executed. After the observation, the continuation is recompiled from the new memory. Individual graphs are finite and have no `if` or `while`; repetition belongs to the executor. This is the implemented rewriting mechanism.

## 7. Structured values remain data

[Types](../../lib/types.mjs) include primitives, scalar restrictions with enumerations or intervals, records, lists, and unions. Definitions are finite and non-recursive. Validation also checks the compatibility of a variable's uses across ports and the roles of facts.

[Value encoding](../../lib/values.mjs) uses auxiliary semantic-goal wires: `value-record`, `value-list`, `value-field`, `value-item`, and `value-null`, alongside text and numeric or Boolean values. They can be referenced from compatible roles and from the arguments of the compiled circuit. Future ports and literal values have references with distinct destinations, verified by the decoder.

The structure is opaque to the control mechanism: a field of a record that resembles a reference or an instruction remains data. Duplicate keys, invalid positions, cycles, mismatched references, and exceeding decoding budgets are rejected. The upstream semantic-goal schema is not modified to introduce these values.

## 8. The observation is validated as a coherent batch

Validation checks the semantic-goal syntax, the operation and tool, the declared result, the fact schemas, and the allowed patterns. All mandatory observations must be satisfied. The inputs and bound local variables remain fixed in this check.

A default output `scope="call"` has a single coherent binding across the entire batch. For example, the same port cannot assert two different versions in two facts. `scope="row"` allows different values across the facts of a multiple result, such as the paths returned by a search. This scope is per fact, without inventing a grouping relationship between rows. [Batch matcher](../../lib/outcomes.mjs) simultaneously checks fact coverage and satisfaction of mandatory requirements.

Two incompatible facts for the same state key in the same batch are rejected before invalidations or insertions. An observation cannot introduce executable tasks or queries. Rejection preserves prior memory; it does not reverse an effect already produced in the external world.

## 9. Memory preserves identities and justifications

[State](../../lib/state.mjs) provides indexes by concept, role–value, compound identity, exact fact, and inverse supports, used by the planner, inference, and policy evaluation. `fact.key` keys establish the identity of current information. A new version of the same workspace replaces the previous active version; history remains available. An external SQLite store keeps the larger corpus and delivers relevant pages through an SOP protocol usable from Node and browser. Active memory does not need to contain the entire store; [frontier analysis](../../knowledge/retrieval-frontiers.mjs) backtracks from the goal to select the conditions to retrieve.

`tool.invalidate` retracts the facts affected by a result. `derived` facts preserve the evidence supports used; losing a support retracts them, and propagation then continues transitively. Inference can rederive a result from other still-valid premises. `receipt` facts preserve historical evidence without automatic replacement by key.

Temporal eligibility is a view over evidence: `max-age`, `observed-after`, `current-run`, and the required source can exclude information without rewriting the meaning of the fact. The time of an inferred conclusion is bounded by the oldest support. Reobserving the same value updates the evidence metadata, even if the semantic value has not changed. External search keeps the source coverage certificate separate; the number of facts found does not stand in for exhaustiveness.

Changing the owner in the API demo retracts the old eligibility. The former owner's subscription may remain true, but it no longer justifies activating the resource. Therefore, the number of facts, the number of plan nodes, and the satisfaction of intermediate premises are not monotonic indicators of approaching the goal. [Progress traces](progress.md) link these changes to concrete obligations.

## 10. Retries and uncertain effects

For each concrete action, identified by contract and arguments, the executor keeps the fingerprint of facts relevant to its preconditions, capabilities, and policy conditions. An attempt already made is excluded as long as this fingerprint remains identical. Information unrelated to that call does not reactivate it. Pure functions additionally have result memory as long as the observed evidence is active.

`retry` is allowed only for a result that confirms the absence of effect. The counter is **per concrete action and per run**; receiving new facts does not reset the limit. Different arguments, such as a new version after a conflict, identify a different action. `disable` removes the tool for the rest of the run; `stop` produces an explicit halt.

For a write with an uncertain result, `tool.reconcile` indicates the verification tool and the port that receives the identity of the original operation. Verification must confirm that operation and a success result compatible with its arguments and premises. Only then are the original facts and invalidations integrated. Lack of confirmation produces `needs_observation`; the `idempotent` declaration does not by itself produce evidence.

The durable journal preserves identities, memory, and the controller across processes. The call's intent is confirmed in the journal before invocation; the accepted observation then produces a new checkpoint. Node file and IndexedDB adapters are available. The external effects registry belongs to the service adapter and remains distinct from the agent journal. [The restart demo](persistence.md) interrupts a process after a non-idempotent effect and resumes in another process by reconciling the original identity.

## 11. Generality, budgets, and the integration interface

`runAgent` receives the catalog, the request, the context, the `invoke` adapter, the execution identity, and the limits; optionally it receives the journal, the external store, and an injected clock. semantic-goal preferences configure the use of these capabilities. Adapters and actual resource access are provided by the host. The adapter receives the contract, the arguments, the operation identity, and `argv`; it returns the semantic-goal observation. The report preserves calls, circuits, observations, history, and the final state. Schemas and type details are in the [reference](../reference/schemas.md).

Implicit regression limits are depth `18`, `15 000` expansions and `256` solutions; the loop allows `40` operations. Global search has a default of `2 000` expanded states, depth `30` and `50 000` instantiation attempts. Inference has separate budgets for rounds, matches and derived facts. In regression, `agent.plan.complete=true` indicates that exploration truncation did not occur; in global, it indicates a finite plan found for the modeled conjunction, without claiming enumeration of all alternatives. Execution success is `status="solved"`, after verifying the request conditions.

Regression selects a candidate for the current condition. Global planning can minimize the cost of the sequence in the finite space of declared models, but does not construct an optimal contingent policy for all possible environment outcomes. Different prediction results are observed and trigger replanning; a model contradicted by the observation of its declared result is disabled for the current execution. The interface can describe very different operations, including records, lists, commands and APIs. **This generality of the interface does not equate to interpreting any possible logic.** The implemented profile remains unification, restricted rules, guards, bounded search and observation-based control.

A complex symbolic computation, an optimizer or a constraint solver can be exposed as a tool: it receives typed data, produces a solution or another declared result, and other tools consume these facts. A separate verifier can confirm a requested property before continuation. The core composes these capabilities; it does not reconstruct the internal algorithm from the textual description. Learning tool semantics and formalizing natural language are outside this loop.
