# Binding an SOP contract to existing code

A **semantic contract** explains what a tool can obtain, under what conditions, and what proof it must return. A **binding** explains which existing function or command must be called and where the relevant values are found in the response. The `agent.call` circuit is the planner's product. These are three distinct representations, all described explicitly.

The portable implementation is [tool-bindings.mjs](../../tools/tool-bindings.mjs). Helpers for registering Node modules and commands are in [tool-bindings-node.mjs](../../tools/tool-bindings-node.mjs). [The complete example](../../examples/tool-bindings/bindings.sop) replaces hand-written domain adapters for maintenance with ordinary JavaScript functions and a real CLI process.

## 1. Complete example of the binding

The existing function is `serviceCost(minutes, rateCentsPerHour)`. It returns a record with the member `amountInCents`. The actual computation is in [the application module](../../examples/tool-bindings/maintenance-tools.mjs); it does not import the SOP engine.

The `service.calculate` contract has the parameters `equipmentId`, `minutes`, `rateCentsPerHour` and produces an observation `service-estimate(equipmentId, cents)`. The computation function does not need the equipment ID: it is used to bind the result to the request.

```sop
@cost binding.spec tool="service.calculate" target="serviceCost" transport="function" result="project"
@minutes binding.arg binding=$cost order=1 source="argument" name="minutes"
@rate binding.arg binding=$cost order=2 source="argument" name="rateCentsPerHour"
@ok binding.outcome binding=$cost name="ok" source="return" always=true
@estimate binding.fact outcome=$ok concept="service-estimate"
@equipment binding.field fact=$estimate role="equipmentId" source="argument" name="equipmentId"
@cents binding.field fact=$estimate role="cents" source="result" path="/amountInCents"
```

`always=true` means "after a normal return, this is the result category". It does not turn an exception into success. It is justified here by the code of a pure function that returns exactly the computed result or throws an exception. For an API that also returns refusals, separate selectors are declared according to the response code.

After the call with `minutes=75`, `rateCentsPerHour=11050`, `equipmentId="FAN-63"`, the binding emits:

```sop
@observation kb.observation operation="example-op" tool="service.calculate" outcome="ok"
@fact_1 kb.fact concept="service-estimate" equipmentId="FAN-63" cents=13813 polarity="positive"
```

The operation identity comes from the actual call. The fragment above uses `example-op` only for readability. The engine verifies the observation against the contract, integrates it, and can plan the next tool: comparison against the budget.

## 2. Binding schemas

| Wire type | Fields | Meaning |
|---|---|---|
| `binding.spec` | `tool`, `target`, `transport`, `result`, `description?` | Join a tool name from the catalog with a name registered by the host. A single binding for each tool. |
| `binding.arg` | `binding`, `order`, `source`, `name?`, `value?` | A positional argument of a function. Positions are consecutive starting from 1. |
| `binding.outcome` | `binding`, `name`, `source`, `path?`, `equals?`, `always?` | Select a contract-declared outcome from a normal return or a classified error. |
| `binding.fact` | `outcome`, `concept`, `each?`, `polarity?` | Produce a fact, or one fact per element of a returned list. |
| `binding.field` | `fact`, `role`, `source`, `name?`, `path?`, `value?`, `codec?`, `optional?` | Bind a fact role to an argument, a result, or an explicit constant. |
| `binding.report` | `status`, `declared`, `ready`, `missing` | The tool readiness report for execution. |
| `binding.issue` | `report`, `tool`, `code`, `detail` | Identify a missing binding or an unregistered target. |

The first five types appear in the binding description. The last two appear in the report produced by `inspectToolBindings`. Schemas are closed: an unknown, repeated field or an unowned reference causes an error at load time.

`transport` is `function`, `command` or `adapter`. `result` is `project` or `sop`.

### Function arguments

| `source` in `binding.arg` | The value passed |
|---|---|
| `argument`, with `name` | The parameter declared with that name. An absent optional parameter becomes the JavaScript argument `undefined`. |
| `arguments` | The entire tool parameter record. |
| `operation` | The stable identity of the current operation. |
| `signal` | The call cancellation signal. |
| `context` | The host record with `operation`, `signal`, `tool`. |
| `literal`, with `value` | An explicit scalar constant. |

This covers positional functions, functions that receive an options record, and those that receive an execution context separately. The signal is a host object; it is not serialized as a fact. The binding keeps a snapshot of the arguments for evidence and passes the function a separate copy. A function that sorts a received list in place does not change the identity of the input used for observation validation.

### Outcome selection

For `source="return"` the ordinary result is checked. For `source="throw"` the error's own data is checked, such as `code`; the stack is not turned into domain data. A selector has either `always=true` or `path` and `equals`. If `path` is missing, the whole value is compared.

```sop
@found binding.outcome binding=$lookup name="found" source="return" path="/status" equals="found"
@absent binding.outcome binding=$lookup name="absent" source="return" path="/status" equals="absent"
@missing binding.outcome binding=$lookup name="absent" source="throw" path="/code" equals="NOT_FOUND"
```

These rows are a fragment: `$lookup` and the outcomes `found`, `absent` must be declared in the binding and contract. There is no priority order that hides overlaps. Identical selectors are rejected before the call; if two distinct conditions simultaneously match a result, the observation is rejected. An unclassified exception remains a transport error. For a write, the loop preserves effect uncertainty and applies the existing reconciliation mechanism.

`always=true` is not allowed for errors. The author must declare exactly the error code whose effect it knows. The fact that a promise was rejected does not prove that the external operation did not execute.

### Projection of returned values

`binding.field.source` can be `argument`, `result`, `row`, `literal`, `operation` or `null`. `name` selects a parameter for `argument`; `value` describes the constant for `literal`. `null` is an explicit value, distinct from a missing field. The fact schema must admit it, for example through a union type.

A path is a sequence of own properties: `""` means the whole value, `/total` means the member `total`, `/rows/0/name` selects a list element and then the name. `~1` represents slash, and `~0` tilde. There are no expressions, code, wildcards or access to inherited properties. Named own members `constructor` or `__proto__` remain ordinary data; access uses property descriptors, without traversing prototypes. Getters are not executed.

`codec` is `identity` by default. Available explicit conversions are:

| Codec | Behavior |
|---|---|
| `trim` | Trim whitespace from the ends of a text. |
| `integer` | Accepts a safe integer or whole decimal text, with optional outer whitespace. |
| `number` | Accepts a finite number or finite decimal text, including an exponent. |
| `boolean` | Accepts a boolean value or exactly the text `true` / `false`, with optional outer whitespace. |

No unit conversions or concept equivalences are performed by default. If euros in euro-cents are needed, the transformation has an explicit function/adaptor and rounding tests.

`optional=true` permits omitting an absent property only if the fact role is optional. A present `null` is validated as a value. A required role cannot be omitted. Constants and obvious incompatibilities between the parameter type and the projected role are checked at load time.

For a collection of results:

```sop
@rows binding.fact outcome=$found concept="search-item" each="/items"
@name binding.field fact=$rows role="name" source="row" path="/label"
@score binding.field fact=$rows role="score" source="row" path="/score"
```

This fragment requires a declared `search-item` concept. If outputs differ from row to row, the contract ports have `scope="row"`. A typed list can also be kept as a single value: the entire list is projected into one role with a `list` type. The choice affects consumers and must be made explicitly.

## 3. Commands and functions registered by the host

In this binding profile, `tool.executable` is a logical name registered by the host, for example `quote-cli`; the executable path is supplied explicitly to `createNodeCommand`. `binding.spec.target` must match that name. Arguments come from the `tool.argv` wires, already compiled into `agent.argv` and verified once more before execution. Binding does not import a module and does not execute a path discovered from knowledge.

```sop
@quote binding.spec tool="quote.render" target="quote-cli" transport="command" result="project"
@ok binding.outcome binding=$quote name="ok" source="return" path="/exitCode" equals=0
```

The result of a command has `exitCode`, `signal`, `stdout`, `stderr`. In the complete example with `result="project"`, `/stdout` becomes the report text after `codec="trim"`, and an exit code not covered by the selector does not become success. The factual fields of the report are bound to the arguments actually invoked. For `result="sop"`, the command delivers the observation circuit in stdout and the outcome from that circuit determines the result; if the protocol requires additional classification by exit code, the author uses explicit projections or a registered adaptor.

`createNodeCommand` uses an argument vector without a shell. Punctuation in an argument remains text. The host chooses the absolute executable, the prefix arguments, the directory and the environment. The total stdout + stderr volume can be limited, one MiB by default. The output must be valid UTF-8.

Cancellation attempts to stop the child process directly, then escalates after the grace period. It does not prove stopping the entire process tree. Commands that spawn descendant processes or external jobs require a job adaptor if the application requires that guarantee. The loop timeout remains cooperative and does not preempt a synchronous JavaScript function that blocks the thread.

`loadNodeFunctions` imports only local modules explicitly registered by the host and exposes the named functions. Registered code is application code, not a sandbox. In the browser, the host imports the module normally and passes a function registry to `createBoundInvoker`; the portable module does not depend on Node.

## 4. Validation and integration

The API is:

```js
const bindings = loadToolBindings(bindingText, { catalog });
const inspection = inspectToolBindings({ catalog, bindings, functions, commands, adapters });
const invoke = createBoundInvoker({ catalog, bindings, functions, commands, adapters });
const result = await runAgent({ catalogText, requestText, domainContextText, invoke });
```

Registries are `Map` or JavaScript objects that associate names with functions. [Example registration](../../examples/tool-bindings/register.mjs) shows the concrete code. Loaded bindings belong to the catalog used at verification. Their compiled data is kept private, so modifying an inspection representation does not change execution.

The invoker exposes immutable metadata: `availability` enumerates all catalog tools and the `registered`, `missing_binding` or `missing_target` reasons; `catalogSource` retains the exact verified catalog. The loop can avoid planning an unavailable tool and can reject accidental association with another catalog version before invocation. A direct call to a tool without a registered implementation is rejected. The presence of a tool in the catalog does not mean that the host has loaded its implementation.

The order of checks is: binding schemas → availability report → exclusion from planning of tools without a registered implementation → call arguments → result and outcome selector → types of each fact → compatibility with the footprint and the mandatory observations of the contract → SOP observation → loop verification against the actual preconditions and policies. The absence of a target does not prevent using other available tools from the catalog. The binder does not receive all local precondition bindings; the engine's final verification remains the authority over them.

`result="sop"` permits a registered adaptor that directly returns an existing observation circuit, `kb.observation` or `semantic-goal.info concept="tool-result"`. The operation identity, tool, outcome and facts are verified. This is the extension point for special protocols, pagination, authentication, streams or normalizations that are not simple projections. The planner is not modified to add that adaptor.

By default, a projected result may have at most 10.000 facts, 100.000 data nodes, depth 64, and 8 MiB of text. The host can lower these ceilings via `limits`. These are local observation guard limits, not the size of the external knowledge base.

## 5. Reproduction

```sh
node scripts/tool-bindings-demo.mjs
node --test tests/v6-tool-bindings.test.mjs
```

The request in [request.sop](../../examples/tool-bindings/request.sop) produces three calls: `service.calculate`, `budget.compare`, `quote.render`. For the data in [context.sop](../../examples/tool-bindings/context.sop), the computed result is 13.813 euro-cents, under the budget of 15.000. The first two calls use plain functions, and the third launches the CLI process. The generated evidence is in `runs/tool-bindings/`.
