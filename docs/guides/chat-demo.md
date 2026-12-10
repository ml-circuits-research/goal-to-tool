# Integration into a chat demo

V8 verifies the dialogue between an already produced semantic-goal analysis and tool execution. This guide assumes that the application holds the natural-language translator. The core does not use an LLM for planning, clarifications, or execution.

## 1. Startup and verification

From the project directory:

```sh
node --test tests/*.test.mjs
node scripts/chat-fluency-demo.mjs
node scripts/serve.mjs
```

Open `http://127.0.0.1:8080/browser/thinking.html`. The editor receives the SOP; the response field accepts SOP and the displayed CNL commands. The catalog has the same 100 of implementations. The result panel shows the value observed in the SOP even if the tool's English summary is brief. The current question, the original circuit, the effective circuit, the calls, and the history are inspectable.

For a conversation about files, with assertions and domain references, also use `http://127.0.0.1:8080/browser/dialogue.html`. The `file`, `word-count` concepts, the operations, and the role projections are explicitly declared there.

Minimal integration into the application:

```js
import {createThinkingSession} from './src/thinking-session.mjs';

const session = createThinkingSession();
const response = await session.submitText(semanticGoalFromTranslator);
renderAnswer(response.cnlText);
renderQuestion(response.question);
renderConfirmedValue(response.observation?.value);
```

Keep the same session for the same conversation. If the application adds tools, provide the definitions and the compiled catalog when building the session, according to the [extension guide](../default-tools/extending.md). The host must serialize the messages of a session; two concurrent operations on the same conversation are an integration error.

## 2. The translator contract

An executable request has a main task, addressed to `assistant`. Arguments can be literals or context-bound queries. Subtasks use `depends`; local preferences remain bound through `given`. The translator preserves negation, units, identities, and constraints. If it does not know a value, it uses a query or an unknown slot; it does not invent a plausible value.

For the default catalog, cognitive intents have declared names, such as `math.integer.gcd`, and an `theme` argument that carries the problem data. The application can declare other intents, for example `calculate-divisor`, and their link to the same result condition. Similarity in natural language between a verb and the name of a tool does not by itself constitute such a link.

A root query, such as an isolated question about a capital, is not yet an executable task of this API. The application declares a task for the answer and how it consumes the query value. In the default catalog, the ontology of all factual questions does not exist automatically.

Independent assertions, preferences, and recognized corrections can be sent as context turns. They do not trigger tools. For a domain assertion, `fact.spec`, the types, and the `query.role` projections are required. An unknown concept produces a diagnostic and remains in the message history; it is not turned into a premise with invented semantics.

## 3. Complete example: small error and missing information

The translator produces an error in a concept and omits the second number:

```sop
@task semantic-goal.task concept="math.integer.gdc" agent=assistant theme=$problem
@problem semantic-goal.info concept="value-record" quantity=1 theme=$a
@a semantic-goal.info concept="value-field" property="a" theme=84
```

The engine proposes `math.integer.gcd`, since it is a declared concept at a small edit distance. This proposal requires confirmation; until then there are zero calls. The answer can be `Yes.` or:

```sop
@answer semantic-goal.answer concept="answer" theme=1
```

For a question with numbered options, `theme=1` selects the first displayed option. If there are two options, a simple `Yes.` does not choose one arbitrarily.

After the concept is confirmed, the argument schema indicates the missing `b` field. The system asks:

```text
Which integer value should I use for theme/b in math integer gcd?
Reply with that value or a semantic-goal.answer circuit.
```

The effective circuit of the question is:

```sop
@argument_question semantic-goal.query concept="argument-value" name="theme/b" property="integer" theme=asked topic="math.integer.gcd"
```

`argument-value` is the clarification protocol concept. This circuit describes the question; it is not introduced as a fact and does not become a new tool. The question metadata preserves the wire, the role, the path, and the requested type.

The user replies:

```sop
@answer semantic-goal.answer concept="answer" theme=30
```

The effective circuit becomes:

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$clarified_input_1
@clarified_input_1 semantic-goal.info concept="value-record" quantity=2 theme=$clarified_input_2 theme=$clarified_input_3
@clarified_input_2 semantic-goal.info concept="value-field" property="a" theme=84
@clarified_input_3 semantic-goal.info concept="value-field" property="b" theme=30
```

A single call is executed, with 84 and 30. The result is 6, with the Bézout witness `84 × (−1) + 30 × 3 = 6`. The original with `gdc` remains in the history. If the session is saved after the first question or between the completion of `a` and `b`, restoration preserves the same interaction and the same constraints.

The reproducible proof is in the [chat runs](../../runs/chat-review-v8/summary.sop), especially cases `typo-then-missing-field` and `clarification-restart`.

## 4. Implemented tolerance

| Imperfect input | Behavior |
|---|---|
| Alias declared equivalent | `auto-equivalent` can normalize it; `ask` provides the choice. |
| Role order differs, values are preserved | Can canonicalize the order according to the configured mode. |
| Unknown concept with wrong letter | Suggests nearby declared concepts, within budget; asks for confirmation. |
| Unknown role close to a declared missing argument | Suggests renaming; does not overwrite another role and does not change the value. |
| Correct concept, missing argument | Asks for the typed value. |
| Incomplete record | Asks for the first known required field from the schema, then the next one. |
| Value with wrong type | Asks for exact replacement; does not automatically transform `"30"` into 30. |
| Element with wrong type in a declared list | Asks for that element, keeping the neighbors. |
| The atom `asked` in a task argument | Treats it as unknown. The quoted string `"asked"` remains text. |
| Two entities eligible for a simple query | Presents alternatives backed by facts; does not choose by storage order. |
| Response with wrong type | Keeps the question and asks for a compatible response. |
| `No.` or `Cancel.` during clarification | Closes the interaction without a call, keeping the request in history. |
| New context during clarification | Reframe the question in the current context; an answer to the old identity does not bypass verification. |
| Greeting or thanks | Record an acknowledgment without execution and keep the relevant clarification. |

Field repair uses `interpretation.slot` and the declared types `type.spec` / `type.field`. Do not infer field meaning from prose descriptions. Traversal for typed questions is limited to 4096 nodes and depth 32. Truncation does not declare a valid value incorrect; executive validation remains active.

For an open record, additional fields are preserved. For a closed record with an unknown field, an explicit value replacement is required; the system does not automatically delete the field. A clarification does not change other already valid fields. For a deliberately broader review, send a new wire.

## 5. Interpretation policy and budgets

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$problem given=$mode given=$time
@problem semantic-goal.info concept="value-record" quantity=2 theme=$a theme=$b
@a semantic-goal.info concept="value-field" property="a" theme=84
@b semantic-goal.info concept="value-field" property="b" theme=30
@mode semantic-goal.preference concept="interpretation" property="mode" theme="ask"
@time semantic-goal.preference concept="execution" property="time-budget" quantity=200 unit="ms"
```

`ask` is the default. `auto-equivalent` automates only declared equivalences and normalizations without changing meaning. Similarity-based corrections, completions from context, and choices between entities require confirmation. `strict` preserves the received interpretation and diagnoses the issue. Preferences, constraints, and prohibitions remain in effect after confirmation.

Duration units also accept the equivalences listed in the registry: for example `ms`, `s`, `sec`, `min`, `h`, `hr`, `d`, and plural forms. The internal value is normalized exactly to milliseconds. `m` remains uninterpreted because it has not been declared as a duration unit; there is no guessing by prefix.

The `execution.time-budget` budget is cooperative. It does not forcibly interrupt synchronous JavaScript, a host callback, or I/O that ignores cancellation. For a hard interface time limit, the host isolates execution in a Worker or process. Reinterpretation search has its own limits `interpretation.max-candidates`, `max-edits`, `max-probes`; diagnostics and questions must not be presented as having a hard total limit of 200 ms just because execution has this preference.

## 6. How the interface uses the result

| State | What the host displays and does |
|---|---|
| `solved` | The confirmed result and, if present, the evidence. |
| `needs_input` with `question` | The question, its alternatives, and its identity. The answer continues the same request. |
| `needs_input` without `question` | The explanation about uninterpretable input or the answer without a question. Requests a reformulation. |
| `progress` | The confirmed intermediate result; offers `Continue` only if `continuationAvailable` is true. |
| `budget` | The budget is exhausted. Do not claim progress if there is no observation supporting it. |
| `blocked` / `no_capability` | What has been established and what meaning, premise, or capability is missing. |
| `remembered` / `acknowledged` | Context or recorded reaction, without a tool call. |
| `cancelled` | The clarification was rejected; this does not mean canceling an external effect already sent. |
| `needs_observation` / `needs_reconciliation` / other suspended states | Do not launch another operation to hide uncertainty. Use `Resume` and the original log. |

`Continue` resumes a path search with a preserved frontier. It is not a universal continuation mechanism for all 100 tools. `Resume` resumes the suspended executive via the log and preserves operation identity. The two commands have different meanings.

The tool's NL summary and `observation.value` are complementary. For example, a tool may state that it found three turns; the concrete list is in the observed value. For custom application final answers, a renderer or a response tool is declared. A neural relevance score does not become a certainty and does not change the status of a result.

## 7. Remaining fluency limits

**Wrong but well-typed meaning.** If the translator writes 48 instead of 84, and both are validated integers, there is no sufficient signal in the contract to reconstruct the intent. The same applies to a wrong concept that is nonetheless declared. Correction must come from explicit context, domain knowledge, or a question.

**Conversational references.** "The same for the other one" requires the previous turn to express the correct person, object, task, or query. The disambiguation menu covers queries with literal filters; it does not generate all reinterpretations of arbitrarily nested queries.

**Domain coverage.** The 100 tools offer finite operations, not all concepts of a general conversation. The executive context, the conversational workspace, and the archive have distinct roles. A `info` retained by the executive is not implicitly copied into every `memory.*` collection. The application declares what information belongs to each memory and what query can use it. See [conversation memories](../default-tools/conversation.md).

**Multiple threads.** There is a single active clarification. A new task replaces the current clarification interaction; history remains. The application can keep tasks in the workspace, but there is no general stack that automatically resumes all interrupted topics.

**Validation coverage.** Declared types check structure. Mathematical or domain conditions that the author left only in the tool implementation are diagnosed after the call. To check them beforehand, the author describes ranges, enumerations, preconditions, or explicit validators. The engine does not invent a correction just to make the tool executable.

**Latency and volume.** Session history is limited; large knowledge is searched through external indexes. The SQLite measurements from v7 remain historical for their workload. The fluency review does not represent a new benchmark on billions of facts or on annotated human conversations.

## 8. Criterion for demonstration

A convincing demo first presents the described domains and intents, then shows incomplete requests, corrections, observations, intermediate results, and their continuation. Include at least one case where the system diagnoses without inventing an answer. This way, the user sees both the real composition and reasoning, as well as how they can contribute to the resolution.

The [chat-fluency-demo](../../scripts/chat-fluency-demo.mjs) executions and the `v8-*` tests reproduce these boundaries. [The v8 review](../review/version-8.md) links the defects to the delivered remedies and evidence.
