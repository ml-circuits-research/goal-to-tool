# Session protocol

This is the current protocol, consolidated in v8. `createDialogue` handles the conversation and executions of an application with a declared catalog. [createThinkingSession](../architecture/thinking-session.md) uses it for the default catalog and resumable work in the demo.

## API and host responsibilities

`createDialogue` receives `catalogText`, `interpretationText`, `invoke`, optionally a stable `sessionId`, the semantic and nominal context, `clock`, the session limits, and `runOptions`. For restoration, the identity from the snapshot is preserved along with the same contracts.

| Operation | Data | Effect |
|---|---|---|
| `submit` | `requestText`, optionally new context | Executes a new task or records a semantic context message. |
| `remember` | `contextText`, `domainContextText` | Atomically integrates assertions, corrections, and preferences; does not create a chat turn and does not execute tasks. |
| `reply` | `questionId` and `choice` or `answerText` | Continue the current question's task. The answer may produce another question. |
| `cancel` | Optional `questionId`, `reason` | Close the current clarification without calls; keep the original request in history. |
| `resume` | The original journal from `runOptions` | Resume a suspended execution with the same identity. |
| `exportText`, `restoreText` | SOP snapshot | Save at a stable boundary and restore into a new, empty session. |
| `history`, `context` | Getters | A copy of the history, and the eligible preferences and states. |
| `pendingQuestion`, `suspendedExecution` | Getters | The question or suspended execution, and `null`. |

The host submits the answer to the question via `reply`, with the displayed identity. Another task request submitted via `submit` starts a new turn. The session has **a single active clarification**: a new request replaces the pending interaction; the request and previous exchanges remain inspectable in history. There is no implicit stack of parallel dialogues.

`runOptions` conveys the executor's options, including `knowledgeStore`, `journal`, `limits`, `signal`, `onEvent`. `onState` is used internally; the host callback receives control after capturing an independent copy. `execution.report="summary"` reduces the public report, without reducing the evidence used for conversation memory.

For live inspection, `runOptions.onDebug(event, details)` is an optional,
separate observer. It receives existing native events plus `agent.debug`
assessment and terminal snapshots. Details include the current objective,
compiled `planSop`, accepted `observationSop`, search metrics and unresolved
diagnostic issues when available. Rejected observations are never labelled
accepted evidence. This stream describes observable execution; it does not
generate a private monologue or change the proof requirements. The existing
`onEvent` signature and persisted event trace remain unchanged.

Assessment durations measure objective evaluation. Plan durations include
preparation and source hydration before planning, rather than isolated planner
CPU time. Tool execution can be measured separately by the host. Observer
arguments are detached copies and diagnostic observer exceptions are ignored.
Callbacks are awaited, so their time counts toward cooperative execution
limits; keep them short and redact source details before crossing a worker or
other display boundary. Debug snapshots are not journal entries or trusted
facts.

`parseToolObservation(source, {operation, tool, catalog})` shares the executive's
native/semantic receipt decoder with presentation consumers. Decoding alone
does not prove acceptance, freshness or goal satisfaction. A partial presenter
must also check the actual accepted event and active evidence before quoting
a receipt, and keep unresolved goals distinct from supported observations.

## Context messages and tasks

The next message can be given directly to `submit`:

```sop
@file semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="one two three"
```

The catalog must declare the nominal schema `file` and the projections:

```sop
@path query.role concept="file" semantic="theme" field="path"
@name query.role concept="file" semantic="name" field="label"
@content query.role concept="file" semantic="topic" field="content"
@value query.binding concept="file" role="path"
```

A message rooted in `info`, `preference`, or `correction`, valid for the application contracts, receives `status="remembered"`, enters history, and does not call tools. An explicit correction replaces an existing canonical identity:

```sop
@fix semantic-goal.correction concept="replace" theme=$new
@new semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="one two three four"
```

A message `@hello semantic-goal.expressive concept="hello"` receives `acknowledged`, without becoming a fact about the world. An unknown knowledge concept produces an explanation and `needs_input`; the application must add the schema or mapping. Simultaneously provided context and `given` assertions are validated atomically: if one is invalid, none of these updates is partially retained.

A task can then search for the object in context:

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme=$f
@f semantic-goal.query concept="file" name="notes" theme=asked
```

These are the same projections for query and `info`. Executable requests are rooted in `task`. An isolated question rooted in `query` requires a declared interpretation in a response task; the engine does not automatically invent that intent.

## Questions and results

The response includes `status`, `originalRequestText`, `effectiveRequestText`, `cnlText`, and `responseText` SOP. `result` appears when the executable path was traversed; a plain context message has no tool result. The original circuits remain exact and separate from those confirmed or canonicalized.

| Field from `question` | Meaning |
|---|---|
| `id`, `revision` | The question identity and the context revision. |
| `kind` | `choice` for choices; `value` for an argument. |
| `cnl` | The deterministic question in English. |
| `choices` | Number, full circuit, CNL, equivalence, and trial result for each choice. |
| `circuit` | Valid question semantic circuit; for a choice, requires a number from the displayed range. |
| `wire`, `role`, `datatype` | The task, role, and type of the requested value. |
| `inputPath`, optional | Position within a literal argument: `""` for the entire role, `"/b"` for field `b`, `"/system/right/0"` for a nested element. |

`inputPath` is metadata of the clarification protocol, optionally stored in `dialogue.pending`; it does not extend the upstream schema `semantic-goal`. It is regenerated and verified on restore. The separators `/` and `~` in field names are represented by `~1` and `~0`, respectively.

### Example: a field omitted in a problem

The default catalog declares the argument `theme` for `math.integer.gcd` as a record with the required fields `a` and `b`. The input omits `b`:

```sop
@g semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$input
@input semantic-goal.info concept="value-record" quantity=1 theme=$a
@a semantic-goal.info concept="value-field" property="a" theme=84
```

Before any call, the session asks for `theme/b`, with `datatype="integer"` and `inputPath="/b"`. The question circuit is:

```sop
@argument_question semantic-goal.query concept="argument-value" name="theme/b" property="integer" theme=asked topic="math.integer.gcd"
```

The response can be:

```sop
@answer semantic-goal.answer concept="answer" theme=30
```

The session replaces only the requested position, retains `a=84`, and revalidates the entire task. If another field is missing, it asks the next question. It does not call the tool with partial data. For a completely absent record, it starts with the first required field; for a required list, it asks for the typed value without inventing its length or elements.

## CNL replies and structured responses

| Situation | Accepted forms |
|---|---|
| A single choice | `Yes.`, `Confirm.`, `Choose 1.`, `1` |
| Multiple choices | `Choose 2.`, `2`; `Yes` still requires a precise choice |
| Variant rejection | `No.`, `None.`, `Reject.` |
| Clarification closure | `Cancel.`, `Stop.` |
| Entire required | `12` or `Set quantity to 12.` |
| Text required | `notes.txt` or `Set destination to "out.txt".` |
| Boolean required | `true`, `false`, `yes`, `no` |

Commands are case-insensitive. In a boolean-valued question, `no` means `false`; it does not reject a candidate. Textual values matching a command are sent quoted or via `semantic-goal.answer`. The type is not coerced to make the answer acceptable: the number `12` does not become the string `"12"` by default.

A semantic answer may use literal carriers bound to `theme`, including records and lists. The same `semantic-goal.answer theme=2` selects variant 2 when the current question is of type `choice`. Unbound wires or tasks smuggled into the answer are explicitly rejected. For "no, I meant yesterday's report", the previous layer must produce a new request or a semantic correction.

The atom `asked` in a declared task role is an unknown value and triggers clarification. The quoted string `"asked"` remains literal content. The generator preserves this distinction including after response and restoration.

## Preferences and modified context

Preferences in context persist across requests; those bound via `given` are task-local and remain across all its attempts:

```sop
@g semantic-goal.task concept="word-count" agent=assistant theme="notes.txt" given=$mode given=$budget
@mode semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"
@budget semantic-goal.preference concept="execution" property="max-steps" quantity=4
```

| Mode | Behavior |
|---|---|
| `strict` | Keep the interpretation received; report invalid or missing arguments without repair suggestions. |
| `ask` | Ask typed questions and propose close interpretations for confirmation. Default. |
| `auto-equivalent` | Apply only a single eligible equivalence, after an untruncated exploration. If values are still missing, request them. A name similarity is not an equivalence. |

Confirmation does not reset the task's step and cost budgets and does not remove write, source, or freshness restrictions. The `strict` policy persists even if another role in the translation is invalid.

A context message sent via `submit` immediately re-asks the current question using the new data. The host displays the new `question.id`; no tool is called just for this update. `remember`, the chat-less API, marks the old question by changing the revision; the next `reply` re-asks it before execution. A simple thank-you does not invalidate an unchanged question. Replaced identities produce `stale_question`.

An execution with uncertain effect blocks new tasks until reconciliation. `cancel` closes a clarification, it does not cancel an external operation already sent. `resume` uses the original journal; see [executor persistence](../architecture/persistence.md).
