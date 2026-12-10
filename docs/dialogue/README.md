# Conversation, interpretation and clarification

The conversation session introduced in v6 is strengthened in v8 for incomplete or slightly wrong semantic-goal inputs. The input remains a `semantic-goal` circuit produced by the prior analysis. The session retains the statements, persistent preferences, original requests, effective circuits, questions, answers and tool observations. Literal arguments with declared types are verified before calls; a missing or wrongly typed value produces a precise question. The executor then attempts the received interpretation, including the available search tools. Close semantic variants are proposed after an explained blockage, and meaning changes require confirmation.

The implementation is in [dialogue.mjs](../../lib/dialogue.mjs), [interpretation.mjs](../../lib/interpretation.mjs) and [input-clarification.mjs](../../lib/input-clarification.mjs). These modules do not call an LLM. The functions are ES modules usable in Node and in the browser. The tool interfaces remain those described in the [tool guide](../guides/tool-authoring.md).

## Review path

| Document | The question it answers |
|---|---|
| [Protocol and API](protocol.md) | What does the application send and what does it receive? How does the user respond? |
| [Reinterpretation and CNL](interpretation.md) | What changes are generated, how are they verified and when are they executed? |
| [Memory and resumption](memory.md) | What is retained, what is recomputed and how is a correction applied? |
| [Search tools in history](history-tools.md) | How does it actually retrieve an old result or the original request without treating them as current state or instructions? |
| [Complete example and simulations](walkthrough.md) | How does the request become a plan, then a question, a confirmation and calls? |
| [Diagnosing a blockage](diagnostics.md) | What has been demonstrated and what is still missing for the next step? |

## Immediate execution

From the project root:

```sh
node scripts/dialogue-demo.mjs
node scripts/dialogue-history-demo.mjs
node --test tests/v6-dialogue*.test.mjs tests/v8-dialogue.test.mjs tests/v8-interpretation.test.mjs
node scripts/serve.mjs
```

For the current demo with the full default catalog, open `/browser/thinking.html`; see the [chat demo guide](../guides/chat-demo.md). Page `/browser/dialogue.html` retains the smaller example introduced in v6. The last command displays the server address. The page includes scenarios for ambiguity, write error, context correction, equivalent alias, external lookup, and missing value. Use the same `createDialogue`, the same catalog, and the same executive as the tests.

`dialogue-demo.mjs` produces 16 reproducible simulations in [runs/dialogue](../../runs/dialogue). For each, the original and effective requests, responses and questions in SOP, effective plans, observations, diagnostics, and conversation state are saved. [The execution summary](../../runs/dialogue/summary.sop) reports the result and the number of calls for each scenario.

`dialogue-history-demo.mjs` separately runs three cases in [runs/dialogue-history](../../runs/dialogue-history): retrieving results of 3 and 4 words from different turns, inspecting the original and effective request, and excluding a rejected observation. The history tools are declared through ordinary contracts and bindings.

## What tolerance means in v8

| Input or reply | System response |
|---|---|
| Unknown concept close to a declared one | Propose the corrected circuit; do not confuse similarity with equivalence. |
| Corrected concept, but argument still absent | Confirm the meaning first, then request the value; keep the same task. |
| Partial record or value with wrong type | Request a concrete field, such as `theme/b`; do not invoke the tool with incomplete input. |
| `Yes` with a single variant | Confirm; if multiple variants exist, request a number. |
| `No` with a proposal | Close the clarification without calls and keep the original request. |
| `info`, `preference`, `correction` as a separate message | Validate and retain context in a turn without calls. |
| New context during a clarification | Immediately rephrase the question from the current data. |
| Error with no declared correction | Explain the absence; do not remove constraints to force a plan. |

There is a single active clarification, explicit budgets, and a finite CNL vocabulary. Expressions such as "the same for the other" must be formalized by the preceding layer or linked via declared queries. A value that has the correct type but the wrong meaning cannot generally be detected from the mere existence of a plan. [Protocol ](protocol.md) and [interpretation algorithm ](interpretation.md) specify these boundaries.

## What a tool author adds

The operational contract describes parameters, preconditions, observations, and effects. For conversational integration, the author separately declares:

1. `query.role` and `query.binding`: the mapping between the `semantic-goal` roles and the nominal schema of the domain.
2. `interpretation.alias`: equivalent names or explicitly proposed reinterpretations.
3. `interpretation.slot`: where omitted arguments can be looked up or what type must be requested from the user. Record/list schemas allow questions for nested fields.
4. `dialogue.memory`: which observed states can remain eligible in subsequent requests.
5. `cnl.intent`, `cnl.role`, `cnl.concept`: the labels from which English sentences and questions are formed.

These declarations are SOP. Adding a new domain does not require domain-specific branches in the question generator. A complete example is [interpretation.sop](../../examples/dialogue/interpretation.sop), along with the [tool catalog](../../examples/dialogue/catalog.sop).

## The meaning of "sees the entire conversation"

The session archives all inputs and outputs accepted by the API, without silent truncation. The active index contains canonical assertions and states whose reuse is declared. An old task remains in history; it does not automatically become an assertion and is not executed again when another task arrives. A previously computed result remains in history, but reusing it as the current state is an explicit semantic decision. In contrast, all still-valid persistent assertions and preferences participate in the current request.

Explicit budgets separate this active context from the external base with millions of wires. The session does not automatically load the entire external base. It remains accessible through `knowledgeStore` and through search tools.

The turn archive can be consulted during planning through tools registered by the host. The turn being executed has `status="running"`, including after a clarification response; the host may exclude it from the previous history, as `createThinkingSession` does. [The executable history example](history-tools.md) shows the read-only getter, the contracts, the generated calls and the CNL formulation of a historical fact. Old requests remain inspectable values; rejected observations remain audit evidence, without justifying factual answers.
