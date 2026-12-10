# Review v8: conversation fluency and imperfect input

## Verdict and scope of verification

V8 is suitable for a chat demo in domains whose intents, facts, and tools are described. The review targeted incomplete and interrupted dialogue traces, assuming a translation from natural language into semantic-goal. The core retains symbolic planning and the 100 tools; it does not introduce a hidden LLM to compensate for the lack of declared semantics.

Evaluation was done by reproducing the defects in the previous version, fixing them, and running regression tests. The review of interpretation, dialogue, and session/browser was split among agents, followed by cross-checks and the integrated demonstration. The cross-checks found additional defects that isolated tests did not cover: internal metadata unnecessarily expired queries, a resumed task was included in its own history, and summary reporting could lose the frontier.

## Concrete defects remediated

| Observed defect | Effect in chat | Remediation |
|---|---|---|
| `semantic-goal.answer` entered the branch of a new task | The response did not complete the question | Routing toward active clarification in both session APIs |
| The tool name was read from the original, after a correction | Calculation succeeded, its response was not displayed | Receipt matching the tool and the actual input |
| Record type was validated too late for clarification | A missing field became "no plan exists" | Preflight from `interpretation.slot` and declared types |
| Wrong concept and missing argument in the same request | Neither the correction nor the question surfaced | Keep the recognizable interpretation and request the information in the next turn |
| Minor errors in roles | Structural refusal without an alternative | Limited proposals toward declared absent arguments, with confirmation |
| Rigid NL responses | `yes`, `1` or a plain value were not accepted | Short forms limited, validated in the context of the question |
| `asked` could be confused with text | Unknown could reach as a literal argument | Lexical distinction between atom and quoted string |
| Question about a subtask could have an empty circuit | Interface accepted text without a valid SG question | Standalone questions with required dependencies |
| Invalid context added together with good context | Risk of partial retention before refusal | Validation and atomic commit of context |
| `info` or standalone greeting | Messages were treated as invalid tasks | Context turns and acknowledgement without calls |
| Repeating internal workspace review | A thank-you unnecessarily expired the question | Sync only when the revision changes |
| The resumed turn remained `needs_input` during the call | The history tool saw its own request as a prior message | Mark the active turn before execution |
| The clarified search was executed, with no job retained | `Continue` had nothing to resume | Adopt the observed frontier without a repeated call |
| The budget or graph error became `progress` | The response suggested work done without evidence | Preserve the actual state and request observation for progress |
| `execution.report="summary"` removed the public facts | The renderer's success could appear as the issue's success | Extract the receipt from the executive's confirmed snapshot |
| Rewriting the input erased shared carriers | Continuation broke a subtask's references | Remove only the carriers that became inaccessible |
| Resuming a retained execution could double the accounting | The UI showed old calls as new calls | Tracking per execution identity and `newCalls` |
| Fixed prefix for continuation carriers | Unnecessary collisions with valid input | Fresh prefix, without changing existing identities |
| Traversing the questions exceeded the per-branch limit | Unnecessary cost on large input | Propagate budget exhaustion without a false type diagnostic |
| `unit="ms"` rejected for a duration | Common formalization rejected with a freshness message | Exact aliases published in the registry and diagnostic for correct control |

## What tolerance means in this implementation

The engine searches for a close interpretation using the vocabulary and contracts actually loaded. Each candidate has circuit, changes, explanation, and a tool-free trial result. A typo is a non-equivalent candidate; it does not by itself authorize executing the proposed variant. A missing value is required, not invented.

When completing a record, valid fields are preserved. When replacing a carrier, its existing users are preserved. Preferences, bindings, identities, polarity, and the distinction between literal and unknown are not erased to find a plan. Restoration revalidates the relationship between the original and the effective interpretation.

A wrong but recognizable input may require multiple turns. For example: confirming `math.integer.gdc → math.integer.gcd`, then asking about `theme/b`, then an actual call with the confirmed values. The first correction is not required to already provide all the data of a complete plan.

## Delivered evidence

Full suite: **650 tests passed, zero failed, and zero skipped**, of which 58 were added in this review. The default catalog again passed all 100 cases, through 131 actual calls.

[Fluency demonstration](../../runs/chat-review-v8/summary.sop) has **20/20 verified scenarios, 38 messages, and 20 actual calls**. It also includes correct refusals, invalid responses, unknown knowledge, and exhausted budget; "scenario passed" does not mean that all requests were executed.

Each directory retains the input, the response, the SG question, reinterpretations when present, and call observations. Restart cases include the snapshot. The script can be run independently:

```sh
node scripts/chat-fluency-demo.mjs
```

The new tests are separated by responsibility:

| File | What it verifies |
|---|---|
| [v8-input-clarification](../../tests/v8-input-clarification.test.mjs) | Fields, lists, types, shared carriers, responses, and real restart |
| [v8-interpretation](../../tests/v8-interpretation.test.mjs) | Concept/role errors, probes without effects, positive evidence, preservation of constraints |
| [v8-dialogue](../../tests/v8-dialogue.test.mjs) | Successive clarifications, context, refusals, history, and snapshot |
| [v8-thinking-chat](../../tests/v8-thinking-chat.test.mjs) | Tool integration, progress, resumption, summary report, and browser interface |
| [v8-control-units](../../tests/v8-control-units.test.mjs) | Exact conversions of declared units and rejection of ambiguous units |

[Delivery verification](verification.md) contains the final total of the suite and package verification. Interface tests use a test DOM with the real engine; they do not constitute a manual visual evaluation in a browser, nor a fluency study with human participants.

## Remaining limits relevant for demo

1. **A well-typed interpretation can have the wrong meaning.** It cannot be universally detected that the user intended 84, but the translator produced 48. A negation or a valid argument is not rewritten just because another variant would be executable.
2. **Knowledge must have declared semantics.** A new domain concept or a root question requires the schema/projection and the application's response task. The 100 tools do not automatically introduce a universal ontology.
3. **Reference resolution has finite coverage.** Queries with literal filters can produce menus. Arbitrary reinterpretation of nested queries and pronouns belongs to the translator or a declared extension.
4. **There is active clarification interaction.** History retains subjects, but a new request does not automatically create a stack of suspended clarifications.
5. **Algorithmic continuation is explicitly specified.** The frontier for paths is implemented; other solvers need their own continuation state. The executive log and `Resume` have a different role than `Continue`.
6. **NL answers are deterministic.** Concrete data and evidence are available; the style of a free language partner requires the application's presentation layer. A summarized result must not be confused with the absence of the observed value.
7. **Time is cooperatively bounded.** The host can impose a hard limit through isolation. Interpretation search and synchronous operations do not provide a universal latency guarantee from a single preference.

For the first demo I would use the [chat guide](../guides/chat-demo.md), a few families explained by problems and intentionally imperfect cases. This makes it possible to observe the engine's contribution: it retrieves declared context, requests missing information, executes justified steps, and retains verified progress.

## Compatibility

The upstream semantic-goal schema and the number of tools are unchanged. The `dialogue.pending` schema optionally adds `inputPath`; historical queries without this field are still read. Snapshots remain tied to the exact identity of the catalog and the session. The neural model, data, and measurements on one million facts come from v7; they have not been retrained or remeasured for this iteration.
