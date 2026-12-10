# Review v6 — tool composition and verifiable conversation

V6 adds three mechanisms executed by the same engine: binding of functions and ordinary commands, the conversation session with limited reinterpretations, and diagnostics based on the actual execution state. The upstream schema `semantic-goal` remains identical. There is no LLM during planning, question formulation, or execution. The coding agent may use an LLM at the semantics authoring stage.

The review included code inspection, independent probes for conversation state, and two new integrations described by other agents. [The full suite](../../runs/review-v6/test-run.txt) has **306 tests passed, zero failures and zero skipped tests**. The total observed duration of the suite was 2,863 seconds; this does not represent the latency of a request.

## 1. The three artifacts that bind the tool to the request

| Artifact | What it expresses | Who produces it |
|---|---|---|
| The semantic contract: `fact.*`, `goal.*`, `query.*`, `rule.*`, `tool.*` | Identities, units, the requested condition, premises, effects, the results that can be confirmed. | The author or the coding agent, after reading the code and documentation. |
| The binding: `binding.*` | Registered target, argument order, outcome selection, projection of the ordinary result into canonical facts. | The author; verified by the loader and through real calls. |
| The execution circuit: `agent.plan`, `agent.call`, arguments and dependencies | The concrete calls determined from the request, knowledge and contracts. | The engine, at each step; it is not written manually for each request. |

[The functions + CLI example](../tools/bindings.md) executes two JavaScript functions and a real process. The quote is 13.813 euro cents for a budget of 15.000. The source algorithms do not emit SOP; the binding builds the observations. The host registry selects the permitted modules and executables. A name from knowledge does not by itself import a module.

Portability refers to the ES Modules core and the function bindings. Command launching and SQLite are Node adapters. The browser can use the same contracts with registered functions and host-provided services.

## 2. Concrete problems discovered and resolved

| Verified problem | Correction and proof |
|---|---|
| A local variable could satisfy the pattern but violate a refined type before a write. | Locals types are verified in regression, global planning, premise binding and observations. Searching continues for an incompatible witness. The negative test executes zero writes. |
| The literal `"asked"` could become an unknown on a rewrite. | The compiler preserves the lexical type; the serializer uses the source, and newly reserved values receive an explicit carrier. The instances that used `property="asked"` as a pseudo-unknown have been corrected with `query.binding`. |
| SG facts and queries could use different projections. | `query.role` coherently projects both the information and the queries. Field collisions with different values are rejected. |
| Two independent tasks could share the operation identity. | New default identifier for unlogged executions; explicit stable identifier mandatory with logging. |
| The planner could select a tool without a registered implementation. | Binding availability enters capability selection. An available alternative can be chosen; a missing one is reported before the call. |
| `summary` could discard the information needed for session memory updates. | `onState` exports a separate copy of state and invalidations, independent of the report details. |
| A single-turn observation could leave a stale value in conversation memory. | Confirmed invalidations always remove stale state, even if the new result is not reusable in the next turn. |
| After invalidating the last premise, a fallback could reintroduce the previous context and repeat the write. | Empty initialized state is distinct from initialization failure. The independent fixture goes from two writes to one, including after confirming the proposed variant. |
| Normalizing role order could lose assertions from `given`. | Assertions are preserved when the only error is role order. The next request uses the same confirmed fact. |
| A restored candidate could lose a preference from the original. | Restoration verifies the relationship between original and variant; CNL and the fixture are recomputed. Removing the constraint is rejected. |
| Confirmations could reopen the budget of the same turn. | Cumulative accounting of cost and calls, including reinterpretation and resumption. |
| A resumption without a checkpoint could start a new execution. | The suspended session requires the original log and `resume=require`; its absence preserves the suspension and the identity. |
| A blockage provided too little information for repairing the catalog. | SOP diagnostics with missing premises, incompatible types, absent/disallowed provider, cycles, budgets and already-sustained conditions. |

The main regressions are in [v6-review.test.mjs](../../tests/v6-review.test.mjs), and the conversational cases in [v6-dialogue.test.mjs](../../tests/v6-dialogue.test.mjs) and the related files in `tests/`. The tests verify values and the absence of unwanted calls, not just a success status.

## 3. How an imperfect request approaches execution

The input remains the semantic circuit of the latest request. The session tries it against the active context, together with persistent preferences and the configured store. Queries can produce retrieval or search calls before a clarification is requested.

If the sense is not declared, a role is missing or there are multiple compatible entities, the engine builds bounded variants: declared aliases, name similarities, role completions from declared sources and selections sustained by facts. Each variant is a fully preserved SG circuit, structurally verified and probed without calls. The CNL generator reads that circuit.

```sop
@g semantic-goal.task concept="count-wrods" agent=assistant theme="notes.txt"
```

It can produce the question:

```text
Did you mean the following request? Please count words with file "notes.txt". Reply: Choose 1.
```

The proposed variant is `count-words`, and the original remains in history. The choice restarts verification and planning; the `planned` label of a fixture does not substitute for the result observation.

Modes are `strict`, `ask` and `auto-equivalent`. The last one allows applying a unique justified equivalence only if the relevant exploration is not truncated. A name similarity does not automatically become equivalence. Policies, filters and preferences are not dropped to obtain a plan. [Algorithm and limits](../dialogue/interpretation.md) are documented separately.

A diagnostic identifies the explored frontier. For example, it can show that a cost was computed, but the budget needed for comparison is missing. It does not assert universal impossibility of the request when only the model or the available budget did not provide a continuation. See [diagnostics](../dialogue/diagnostics.md).

## 4. Current context and queryable history

The session archives original and effective requests, accepted and rejected observations, questions and answers. Statements and preferences still valid participate in subsequent requests. Observed states can be reused according to `dialogue.memory`; receipts and old tasks do not automatically become current premises.

[History tools](../dialogue/history-tools.md) demonstrate that the archive can become a queryable source through the same contracts and bindings. The example initially counts 3 words, receives a correction and counts 4. Subsequent requests separately retrieve the historical result 3 and the result 4, without reexecuting the old tasks. Another request retrieves the original `count-wrods` and the interpretation `count-words`. A rejected observation with value 99 is not accepted as a historical answer.

This is an operational use of the conversation, with identities and evidence. The relevance and meaning of a question about history are declared in the catalog; there is no unlimited semantic interpretation of all archived texts. The demonstrative adapter inspects the history copy linearly. For large histories it must be replaced with an indexed implementation, keeping the same contracts.

## 5. New integrations and their evidence

| New family | What it executes | Evidence |
|---|---|---|
| Dialog | 16 scenarios: exact composition, typo, alias, ambiguity, missing argument, search, corrections, writing, policies, restart, budgets and summary report. | [SOP summary](../../runs/dialogue/summary.sop), [run](../dialogue/walkthrough.md). |
| Functions and CLI | Calculation → comparison → formulation, through two functions and a real process. | [Bindings](../tools/bindings.md), [traces](../../runs/tool-bindings). |
| Precedence graph | Topological sort → CNL response; six cases, three resolved and three stops for impossible/invalid input. | [Independent integration](../tools/precedence.md), [traces](../../runs/precedence). |
| Availability | Interval union → selection of the first suitable slot → formulation; nine cases, four successful and five declared stops. | [Integration via skill](../knowledge/availability/README.md), [summary](../../runs/availability/summary.sop). |
| Conversational history | Three scenarios with multiple turns: old/current results, original/effective, rejection of invalid evidence. | [Contracts and executions](../dialogue/history-tools.md), [traces](../../runs/dialogue-history). |

The availability integration started in a context separate from the code and documentation of three ordinary functions. The agent used the updated skill, declared the semantics, the bindings and a package with two synthetic facts, and verified new requests. It did not modify the engine. A separate oracle verifies the slots by checking each minute's membership in the union of intervals, avoiding reproduction of the source algorithm. This is a concrete test of the authoring procedure, not an estimated success rate for any API.

## 6. Reproduction and interpretation of performance

```sh
node --test tests/*.test.mjs
node scripts/tool-bindings-demo.mjs
node scripts/dialogue-demo.mjs
node scripts/precedence-demo.mjs
node scripts/availability-demo.mjs
node scripts/dialogue-history-demo.mjs
node scripts/benchmark-v6.mjs
node scripts/build-schemas.mjs
node scripts/build-control-options.mjs
node scripts/verify-package.mjs
```

The distribution has 20 of its own generated profiles, 45 of controls, and the preserved upstream schema. The verifier checks schema coherence, circuit parsing, known report profiles, progress circuits, local links, and the absence of public/documentation JSON files outside `docs/`. It does not claim universal semantic validation of every arbitrary SOP file.

[Measurement v6](performance-v6.md) separates small local cases from knowledge base size. The observed median is 4,593 ms for an exact request with two calls and 68,938 ms for two functions plus launching a real CLI. No comparison with an LLM or a billion-fact test was performed.

## 7. Established generality and remaining limits

A new tool can be integrated without modifying the scheduler when its meaning is expressed through the profile's concepts, types, conditions, and outcomes. Bindings cover functions, argv, and finite data; special protocols are wrapped in a registered adapter. This allows a solver or a complex algorithm to be treated as an elementary capability and composed with others.

Completeness for any SG circuit or any possible semantics is not demonstrated. Global effect models have an explicit fragment; lists are whole values and there is no universal `map`. CNL has a finite grammar, reinterpretation has budgets and declared rules. A meaning absent from the catalog must be authored; fact accumulation does not define it on its own.

For exploitation, the host's responsibilities remain from [operation](../operations/README.md): tool and data access control, execution ownership, protocol durability/adaptation, and measurement on the real workload. Checkpoints are still integral, conversational context has explicit limits, and distributed storage, leasing, and full compaction are not implemented in this revision.
