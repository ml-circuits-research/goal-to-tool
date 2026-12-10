# Independent test: a precedence algorithm and a CNL response

This example was authored separately from the binding implementation, starting from two plain JavaScript functions and their documented behavior. The functions do not know about SOP, the planner, or the agentic loop. Only the contract, bindings, requests, and tests were added for integration. No graph branch was added to the engine.

The example answers a concrete request: "produce an ordering of tasks that respects all given precedences and express the ordering in controlled English". The actual computation uses Kahn's algorithm in the [source code](../../examples/precedence/precedence-tools.mjs); the selection and binding of the two tools use the generic engine.

## Files and the three levels

| Level | File | Role |
|---|---|---|
| Existing code | [precedence-tools.mjs](../../examples/precedence/precedence-tools.mjs) | `analyzePrecedence` computes; `renderPrecedence` produces text. |
| Declared semantics | [catalog.sop](../../examples/precedence/catalog.sop) | Types, fact identity, satisfaction condition, premises, results, and errors. |
| Link to the actual interface | [bindings.sop](../../examples/precedence/bindings.sop) | Positional parameters, response selectors, and projection of the returned fields. |
| Compiled calls | [first plan](../../runs/precedence/linear-plan-1.sop) and [second plan](../../runs/precedence/linear-plan-2.sop) | Data generated for this request; it contains ports, dependencies, and operation identities. |
| Reproducible verification | [precedence-demo.mjs](../../scripts/precedence-demo.mjs), [tests](../../tests/v6-precedence.test.mjs) | Six complete runs and algorithm checks. |

## 1. What was read in the code and what semantics result

`analyzePrecedence(graph)` receives a record with `nodes`, the list of task names, and `edges`, a list of records with `before` and `after`. An edge means that the first task must appear before the second. Names must be unique and non-empty; both endpoints must exist in `nodes`. The graph is not modified and the function produces no I/O. The contract limits input to 64 nodes and 256 edges; the limit belongs to this example, not to the generic scheduling algorithm.

The function repeatedly removes tasks with in-degree zero. When there are multiple, it picks the first name in JavaScript lexicographic order. Duplicate edges do not change the meaning. If it removed all nodes, it returns `status` equal to `ok` and the list `order`. If nodes remain, it returns `status` equal to `cycle` and the list `remaining`. This contains the unremoved nodes, including any tasks blocked downstream of a cycle; it is not declared as a minimal cycle.

An unknown endpoint or duplicate names produce an exception with own property `code` equal to `INVALID_GRAPH` and a message. This error is explicitly classified. Other exceptions remain transport/implementation errors.

`renderPrecedence(order)` receives only the confirmed list of tasks and returns text of the form `Perform "build", then "test", then "ship".`. An empty list produces `There are no tasks.`. The function does not execute the named tasks. Both tools are `pure`, idempotent, and without retry.

The modeling decisions are thus verifiable:

| Behavior from code | Authored knowledge |
|---|---|
| The graph is immutable input | Port `graph` has type `PrecedenceGraph`; the integer value identifies the computation result. |
| The order is known after computation | `order` is `tool.output`, not a parameter guessed by the planner. |
| The renderer requires an order | The premise is fact `precedence-order` for the same graph. |
| `status="cycle"` does not provide order | Outcome `cycle` stops the branch and emits only `precedence-cycle`. |
| Code `INVALID_GRAPH` identifies an error without effect | The exception binding selects exactly that code and emits `precedence-invalid`. |
| The report must be tied to the requested graph | `precedence-report.graph` preserves the input, even if the text function receives only the ordered list. |

## 2. The exact request in semantic-goal

For the linear example, the input is [this complete circuit](../../runs/precedence/linear-request.sop):

```sop
@task semantic-goal.task concept="order-precedence" agent=assistant theme=$graph_value_1
@graph_value_1 semantic-goal.info concept="value-record" quantity=2 theme=$graph_value_2 theme=$graph_value_7
@graph_value_2 semantic-goal.info concept="value-field" property="nodes" theme=$graph_value_3
@graph_value_3 semantic-goal.info concept="value-list" quantity=3 theme=$graph_value_4 theme=$graph_value_5 theme=$graph_value_6
@graph_value_4 semantic-goal.info concept="value-item" quantity=1 theme="ship"
@graph_value_5 semantic-goal.info concept="value-item" quantity=2 theme="build"
@graph_value_6 semantic-goal.info concept="value-item" quantity=3 theme="test"
@graph_value_7 semantic-goal.info concept="value-field" property="edges" theme=$graph_value_8
@graph_value_8 semantic-goal.info concept="value-list" quantity=2 theme=$graph_value_9 theme=$graph_value_13
@graph_value_9 semantic-goal.info concept="value-item" quantity=1 theme=$graph_value_10
@graph_value_10 semantic-goal.info concept="value-record" quantity=2 theme=$graph_value_11 theme=$graph_value_12
@graph_value_11 semantic-goal.info concept="value-field" property="before" theme="build"
@graph_value_12 semantic-goal.info concept="value-field" property="after" theme="test"
@graph_value_13 semantic-goal.info concept="value-item" quantity=2 theme=$graph_value_14
@graph_value_14 semantic-goal.info concept="value-record" quantity=2 theme=$graph_value_15 theme=$graph_value_16
@graph_value_15 semantic-goal.info concept="value-field" property="before" theme="test"
@graph_value_16 semantic-goal.info concept="value-field" property="after" theme="ship"
```

The order of list `nodes` is intentionally different from the order of the solution. The upstream schema `semantic-goal` remains the same; records and lists are carried through the carriers already documented in [structured values](../guides/structured-values.md).

## 3. How composition is obtained

The satisfaction condition from the catalog is:

```sop
@intent goal.intent concept="order-precedence" description="Produce an English CNL ordering that respects all supplied precedence edges."
@want goal.want intent=$intent order=1 pattern=$wanted
@wanted kb.pattern concept="precedence-report" graph=?theme
```

The desired fact can be produced by `precedence.render`. This tool requires `precedence-order` for the same `graph`. `precedence.analyze` declares that it can produce that fact. Unifying `?graph` propagates the requested value; unifying `?order` links the algorithm's output to the renderer's input. This is the entire link between tools. Function names and description text are not interpreted as execution instructions.

The binding of the first tool, in [the complete file](../../examples/precedence/bindings.sop), includes:

```sop
@analyze binding.spec tool="precedence.analyze" target="analyzePrecedence" transport="function" result="project"
@analyze_arg binding.arg binding=$analyze order=1 source="argument" name="graph"
@ordered binding.outcome binding=$analyze name="ordered" source="return" path="/status" equals="ok"
@order binding.fact outcome=$ordered concept="precedence-order"
@order_graph binding.field fact=$order role="graph" source="argument" name="graph"
@order_value binding.field fact=$order role="order" source="result" path="/order"
```

`/status` and `/order` are own-property paths in the value returned by the function. They are not executable expressions. The function is registered by the host through `loadNodeFunctions`, with a local file and an explicit export. There is no particular wrapper that generates the observation: the projection above uses `createBoundInvoker`.

In [the first call circuit](../../runs/precedence/linear-plan-1.sop), the fragment that links the ports is:

```sop
@p0_call_1 agent.call plan=$plan_0 tool="precedence.analyze" contract="analyze" ready=true selected=true operation="precedence_linear_operation_1"
@p0_call_1_output_order agent.output call=$p0_call_1 name="order" datatype="TaskNames"
@p0_call_2 agent.call plan=$plan_0 tool="precedence.render" contract="render" ready=false selected=false
@p0_call_2_arg_order agent.argument call=$p0_call_2 name="order" value=$p0_call_1_output_order
@p0_call_2_depends_0 agent.dependency before=$p0_call_1 after=$p0_call_2
```

This is an excerpt: the complete file also contains the plan root, the arguments `graph` and their carriers. Only the first call is executed. Its output produces a [validated observation](../../runs/precedence/linear-observation-1.sop). The engine replans with the confirmed order, then invokes the renderer. [The second plan](../../runs/precedence/linear-plan-2.sop) contains the actual list, not an assumption about the result. [The final observation](../../runs/precedence/linear-observation-2.sop) contains the CNL sentence actually returned.

## 4. The six executions

| Case | Observed result | Actual calls |
|---|---|---|
| `linear` | `Perform "build", then "test", then "ship".` | analysis, renderer |
| `branch` | `Perform "build", then "integration-test", then "unit-test", then "release".` | analysis, renderer |
| `empty` | `There are no tasks.` | analysis, renderer |
| `cycle` | `tool_stopped`, fact `precedence-cycle`; `remaining` is `A, B, C` | analysis only |
| `unknown-endpoint` | `tool_stopped`, fact `precedence-invalid` with the unknown endpoint message | analysis only |
| `duplicate-node` | `tool_stopped`, fact `precedence-invalid` with the duplicate names message | analysis only |

In the cyclic case, the initial plan may contain the renderer as a future step, but the observation does not confirm its premise. Therefore, the renderer is not called and no success report appears. And `C` is in `remaining`, being blocked by the cycle between `A` and `B`. The test verifies exactly this meaning; it does not misdescribe the list as a minimal cycle.

For each case, the [execution directory](../../runs/precedence/) stores the request, plans, observations, final state, report, and progress circuit. The first three requests resolve with two calls each; the last three each produce a stop observation after a single call.

## 5. Reproduction and scope of the demonstration

From the project root:

```sh
node scripts/precedence-demo.mjs
node --test tests/v6-precedence.test.mjs
```

The authoring procedure is the [coding agent guide](authoring.md): read the code and the meaning of the outcomes, declare the vocabulary and types, declare the request condition, then write the binding and verify the actual interface. The independent proof required correcting a test expectation from `stopped` to the actual status name, `tool_stopped`; it did not require changing the engine or a new procedural rule for graphs.

This demonstrates the composition of a real algorithm and a renderer through the public contracts and generic bindings. The correctness of the authored semantics remains verified by source inspection and tests: the engine does not prove the topological sorting theorem from the JavaScript body itself. For ambiguous results or conversational corrections, the dialogue layer is used; here the requests contain the complete and precise graph.
