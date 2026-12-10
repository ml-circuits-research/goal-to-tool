# Global planning of a conjunction of goals

## 1. The problem solved

A goal may simultaneously require an API running and a database migrated. Migration, however, requires the API stopped. Pursuing the first condition to completion may start the API too early, forcing the engine to stop it afterward. Global planning looks for a sequence whose final effects satisfy **all** conditions, including those already true at the start.

[The demonstration catalog](../../examples/global/catalog.sop) describes three operations: start, stop, and migrate. [The adapter](../../examples/global/run.mjs) actually checks the preconditions against the simulator state. The initial data are:

```sop
@api semantic-goal.info concept="service" property="stopped" theme="api"
@db semantic-goal.info concept="database" property="pending" theme="db"
```

[The request](../../examples/global/request.sop) asks for global planning through a semantic-goal preference:

```sop
@task semantic-goal.task concept="deploy" agent=assistant theme="api" instrument="db" given=$global
@global semantic-goal.preference concept="planning" property="mode" theme="global"
```

In the catalog, `deploy` has two conditions `goal.want`: `service(theme=?theme, property="running")` and `database(theme=?instrument, property="migrated")`. Their order in the catalog does not oblige the global executive to reach the first condition first.

## 2. Additional semantics declared for effects

A `tool.provide` states that a tool can produce a result. To compare future states, the engine also needs a model of the changes. These declarations are part of the catalog, not of the request:

```sop
@start_transition tool.transition tool=$start outcome="ok" complete=true
@start_delete tool.effect transition=$start_transition action="delete" pattern=$service_selector
@start_add tool.effect transition=$start_transition action="add" pattern=$running
```

References are defined in the full catalog. `service_selector` identifies the service state by `theme=?service`; `running` is the complete `service` state, with the same identity and `property="running"`.

| Type | Fields | Meaning |
|---|---|---|
| `tool.transition` | `tool`, `outcome`, `complete`, `description` optional | Model of a known continuation result of the tool |
| `tool.effect` | `transition`, `action`, `pattern` | Adding a complete state or deleting the states matching a selector |

`action` is `add` or `delete`. In the implemented profile, effects modify facts `mode="state"`. Derived facts are withdrawn after support invalidation and rebuilt by rules.

`complete=true` asserts that the model includes all relevant state effects of the selected result. The loader verifies the coverage of state observations and of the invalidations declared in the contract. A general invalidation cannot be hidden by a model that deletes only one resource. This check compares declarations; the adapter remains responsible for correspondence with the external system.

Effects use only parameters and local variables bound from preconditions. A value that will be known only from the response cannot be invented in the future-state simulation. For such a tool, the observation is obtained first, then replanning occurs.

## 3. Effective search

The algorithm in [global-planner.mjs](../../lib/global-planner.mjs) uses A* with a binary queue and persistent states:

1. It maintains the conjunction of goals and checks incompatible identities. It selects the concepts used by goals, models, rules, and policies; it includes their supports. It does not use approximate similarity.
2. It binds preconditions through indexes and unification. The full domain of constants is built only if free parameters remain; these are bounded by types and by the instantiation budget.
3. It applies policies and nonnegative costs. Each successor modifies an overlay of the parent state, without cloning and reindexing the entire state. Inference inherits the parent's cursor.
4. Priority is `g+h`. The lower bound `h` uses the minimum cost of the direct producers of state goals and the number of missing state identities relative to the maximum number of additive effects per action. Derived goals do not contribute to this count. The number of missing conditions is also a tie-breaking criterion.
5. State identity uses exact differences from the initial state, including supports. The frontier keeps nondominated cost/depth pairs; a cheaper but too deep path does not automatically eliminate a shorter alternative.
6. Success requires satisfying the conjunction in the same state. Budgets can truncate the search; results are relative to the declared models and finite domain, not to all operations possible in the world.

In the test with 20 independent resources, the algorithm finds 20 calls with total cost 20, after 20 expansions and 1.010 instantiations. This is a case favorable to the heuristic, not a guarantee for any planning.

The model has a single optimistic result per tool. Error branches are handled by the observation and replanning loop, not as an exhaustive contingent policy in this algorithm.

## 4. What is compiled and what is executed

For the demonstration, the search selects:

| Call | Preconditions in the corresponding state | Expected effect |
|---|---|---|
| `database.migrate(service="api", database="db")` | API stopped, database pending | Database migrated |
| `service.start(service="api")` | API stopped | API started |

The circuit contains two calls, with a dependency on migration at startup. Only the first call is executed. After the migration observation, real memory is updated and the continuation is recomputed. If the migration does not produce the expected result, the hypothetical effect does not become a confirmed fact.

Variant `changed` introduces a concurrent change: the API starts after scheduling, before the first migration. The adapter returns `conflict` and the observed state, without migrating. The global continuation becomes stop → migrate → start. The initial plan is not executed mechanically to completion.

A global plan does not complete the request by its own existence. `solved` appears only after the observations and the rules about them simultaneously support all required conditions.

The progress trace keeps a `conjunction` node, each `requirement` condition and the candidate calls. Only the premises of the first call are bound to facts actually confirmed at that moment. Future states used in search do not appear as observed facts in memory.

## 5. Lack of information and lack of a model

A read tool can bring a missing version, identity or computed result. The executor can use the existing regression to find such a first call, then resumes the global search after observation. This exploration step must be `read` or `pure`; executing a write outside the global plan to mask a missing model is not allowed.

If the first useful operation would be a write without a sufficient model, the global request stops explicitly. Declaring a generic command execution tool does not automatically provide the effects of all commands. Each operation that participates in global planning must describe its relevant effects or be preceded by a tool that produces a verifiable representation of them.

Mode `auto` uses global planning for conjunctions only if the analysis of relevant concepts finds models for all relevant write providers. The analysis examines the premises of tools and rules. In other cases, keep reactive regression. Mode `global` requires this discipline explicitly. The choice is a request policy, not a hidden change to the meaning of the goal.

## 6. Contradiction, impossibility in the model and budget

These results are different:

- `inconsistent_goal`: for example, the same service must simultaneously be `property="running"` and `property="stopped"`. The key declared in `fact.key` proves incompatibility in the model.
- `blocked`: the finite search closed without a path satisfying the entire conjunction. This result is relative to the available models and values.
- `budget`: the state, depth or instantiation limit was reached. It does not prove the nonexistence of a plan.
- `not_applicable`: the planner's internal interface has no determined goals or models. The executor decides whether it can first obtain an observation or must request a model.

Budgets can be requested this way, through wires added in `given` of the task:

```sop
@states semantic-goal.preference concept="planning" property="max-states" quantity=2000
@depth semantic-goal.preference concept="planning" property="global-depth" quantity=30
@groundings semantic-goal.preference concept="planning" property="max-groundings" quantity=50000
```

The values are positive integers. `max-states` limits the expanded states, `global-depth` the number of actions in a path, and `max-groundings` the binding attempts examined. Host limits can restrict the request preferences.

## 7. Reproduction

```sh
node --test tests/global-planning.test.mjs
node examples/global/run.mjs --write
```

The results generated by this delivery are:

| Mode | Result | Calls | Tool effects |
|---|---|---:|---:|
| [Global](../../examples/global/results-global/report.sop) | `solved` | 2 | 2 |
| [Reactive](../../examples/global/results-reactive/report.sop) | `budget` | 40 | 40 |
| [Contradictory](../../examples/global/results-conflict/report.sop) | `inconsistent_goal` | 0 | 0 |
| [Inaccessible in model](../../examples/global/results-unreachable/report.sop) | `blocked` | 0 | 0 |
| [Concurrent change](../../examples/global/results-changed/report.sop) | `solved` | 4 | 3 |

The reactive mode alternates starting and stopping: after the stop required by migration, the first condition asks for starting again. Global replanning keeps the conjunction and resolves migration before starting. Concurrent change is an environment incident; the three proper tool effects are stopping, migrating, and starting.

[The tests](../../tests/global-planning.test.mjs) verify conjunction preservation, migration-before-starting order, the absence of changes to real memory during search, contradictions, finite cycles, budgets, derived rules, policies, and models with omitted effects. Executions write the results of the global, reactive, contradictory, inaccessible, and concurrently modified modes separately into the example's subfolders. No operations are performed against a real API.
