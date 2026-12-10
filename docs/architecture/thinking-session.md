# Conversational session with intermediate work

[createThinkingSession](../../lib/thinking-session.mjs) registers the library, the conversational workspace, the history, the relevance model, and the feedback recorder. Requests pass through `createDialogue` and `runAgent`. Semantic-goal validation, CNL questions, policies, bounded reinterpretations, and observation verification take place in this executable path.

## The chat interface

| Operation | Behavior |
|---|---|
| `submit({requestText, contextText?, domainContextText?})` | Receives an SOP request and the explicit context; a `semantic-goal.answer` is routed to the current question. |
| `submitText(text)` | Distinguishes SOP circuits, answers to the current question, and CNL commands `Continue.` / `Resume.`. |
| `reply(answerText)` | Answers the current question. Keeps the same turn and the original request. |
| `continueSearch({taskId?, ...updates})` | Runs a tranche for the indicated job or the last selected one. The permitted updates are the declared budgets and heuristics. |
| `reviseSearch({taskId?, input, reason})` | Explicitly revises the problem, archives the previous version, and resets the frontier. |
| `resume()` | Resumes suspended execution via the original journal and the original operation identities. |
| `exportText()` / `restoreText(text)` | Exports and restores the conversation state at a stable boundary between operations. |
| `activeJob`, `jobs`, `history` | Provides copies of the selected job, of the jobs, and of the archived turns. |

`submitText` is the entry point for the demo editor: a circuit whose first wire is `semantic-goal.answer` is sent to the current question, before the routing for new requests. The same routing is applied by `submit` in the programmatic integration. Without a current question, the answer is `needs_input`, with an explanation and zero calls. A new task request starts a new turn; it is not confused with the answer to an old question.

For example, the incomplete request:

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant
```

can accept follow-up questions for the whole fields `theme/a` and `theme/b`. An answer to the question for `a` is:

```sop
@answer semantic-goal.answer concept="answer" theme=54
```

Then an answer can be given for `b`:

```sop
@answer semantic-goal.answer concept="answer" theme=24
```

After the required fields are completed, the tool computes the result. The entire circuit does not need to be resubmitted, and the original version remains in history. For lists or records, `theme` indicates the SOP literal carriers, described in the [catalog contracts](../default-tools/contracts.md).

Short CNL answers are limited to the displayed protocol: a choice number, `Choose 1.`, a scalar of the required type, or confirmation of a single option. `Continue.` and `Resume.` are reserved session commands. When these texts must be supplied as literal values, quoted values or a `semantic-goal.answer` circuit are used. Free interpretation of natural language in semantic-goal remains the previous layer of the application.

## Response tolerance and fidelity

A missing field or one with the wrong type passes through typed diagnostics. The session does not throw a graph validation exception before the dialog can request the necessary data. A domain issue, such as a destination absent from the node list, remains an input diagnostic; it is not presented as progress.

A clarification can change the effective concept of the task by confirming a candidate or through an explicit equivalent alias. The displayed answer is extracted from the receipt of the **effective** tool and is verified against the effective input. The wrong name of the original request does not prevent displaying the correct result. A current question takes priority over a tool summary, so the result of a previous stage does not hide the question.

The presented CNL and the `cnl` field of the SOP answer are kept in agreement. For a catalog tool, `observation.value` contains the verified structured result, and `observation.summary` is the implementation summary. A summary like "three records were found" is not a universal explanation generator: the interface can display the records from `value`, and an application presentation tool can formulate a more domain-appropriate answer.

## Entries and memory

History contains the original and effective circuits, the questions, the answers, and the observations with acceptance status. History tools read archived turns and do not execute the read requests.

A valid SOP message of type `info`, `preference`, or `correction` can be recorded as turn `remembered`, without a tool call. Facts must respect the declared schema of the domain; an unknown concept is not tacitly inserted into the knowledge base. A `expressive` message receives `acknowledged`. A thank-you does not change the identity of a still active question when the context has not changed. The internal revision of the workspace is transmitted only when it changes; unnecessary reassertion of the same revision does not produce a new clarification. A statement uses dialog memory; it does not automatically become an object of the separate workspace task registry.

The workspace retains explicitly recorded facts, tasks, and questions, with revisions and events. A retracted fact invalidates derived support. An assumption belongs to a branch and does not automatically become a statement about the world.

There are two distinct registries: tasks recorded in the workspace and resumable search jobs. `task.add` records a circuit, and `observeExecution` can update its progress from a verified real execution. Recording does not execute the task. A revision preserves the previous circuit; the application explicitly selects the new execution.

Context access means access to the retained discussion, the active facts, and the external indexes. Global facts are not copied in full into every request. Turn, record, and byte limits are explicit; old history can be archived in an application backend.

## Search job and external status

A `answer.progress-cnl` request with a valid route problem produces a job. The session retains the original request, the effective request, the input, the frontier, the slices, the expansions, the last answer, any route, and the problem revisions.

The job can appear after completing a missing field or after confirming an error in the task name. The session adopts the frontier already observed in that execution; it does not call the first slice tools again. This frontier can also be exported and restored as one originating from an initially complete request.

Each slice remains a valid semantic-goal request. Only the problem value of the main task is replaced. If another subtask uses the same literal carriers, it retains its initial value. Preferences, dependencies, and constraints remain in the circuit. Identifiers for new carriers are chosen without collisions with existing wires.

| Observed situation | External response |
|---|---|
| The search produced a verified frontier, but not a route to the goal | `progress`, `goalEstablished=false` |
| The renderer was executed, but its result only describes progress | All `progress`; renderer completion does not solve the problem |
| The budget ran out before any search observation | `budget`; progress is not invented |
| A path to the goal has been verified, with no suspended execution | `solved`, `goalEstablished=true` |
| The preserved frontier is exhausted | `blocked`; this is not a global impossibility proof |
| A value is missing or there is an interpretive choice | `needs_input`; the question must be resolved before continuing |
| Execution is suspended or an effect is unreconciled | The actual status, e.g. `paused` / `needs_observation`; `Resume.` is used |

The `execution.report="summary"` preference lowers the public report, but the session uses the confirmed executive snapshot to keep the relevant observation and the frontier. The absence of the public list `facts` does not turn renderer completion into problem resolution.

`Continue.` without a job provides an explanation, with zero calls. `Continue.` during a clarification redisplays the question and preserves the frontier. It does not interpret the word "Continue" as an answer to a string-type field. If there is a suspended execution, the answer requests its reconciliation.

`continueSearch` can change `expansions`, `timeMs`, `maxFrontier`, `heuristic` and `weight`. A change of source, destination or graph requires `reviseSearch` with an explicit reason. The host budgets from `runOptions` and the request preferences continue to apply. Increasing the algorithm's internal budget does not override a smaller host budget.

## Persistence and reconciliation

`exportText()` includes the dialogue, workspace, jobs, feedback log and the identity of the selected job. `restoreText()` applies to a new instance, or the snapshot is passed to the constructor. Restoration verifies the schema, identity, budgets, job uniqueness, counters and the relationship between request and problem. Declared resolved paths are verified again.

If a job is suspended after observing a new frontier, resumption is tied to the identity of the suspended execution. The reconciled result returns to the same job, even if its frontier has already changed. The log may contain calls from a previous tranche; these are not counted again as new calls of the resumption response.

Snapshots are application artifacts. For untrusted storage, the host must authenticate them: structural validity does not prove the integrity of the entire history. For uncertain external effects, the executive log is kept separately. `Resume.` uses that log and the same operation identity; a conversation text alone does not prove that an external effect occurred. [Executive persistence](persistence.md) explains this separation.

## Demo and checks

[Chat workbench](../../browser/thinking.html) uses this API. The editor can receive both a request and the SOP response to a question. The interface displays CNL, the current question, the result observed in SOP, and the original and effective request. The continue and reconcile buttons reflect the actual state; an in-progress operation blocks concurrent session reset or restoration.

Regressions are in [v8-thinking-chat.test.mjs](../../tests/v8-thinking-chat.test.mjs). They go through the planner, bindings and real tools: field completion, typo confirmation, result after alias, preserving a frontier after clarification, restart, budget without progress, summary report, suspend/reconcile, shared carriers, question identity after a thank-you, and a functional test of the interface with a test DOM. The DOM test is not a visual test in a real browser.

## Remaining integration limits

The session keeps a single active question. A new task request replaces the current clarification thread; the application can manage multiple conversations or provide explicit task selection. New context is revalidated before accepting an old choice.

The executive compiler requires a primary task. A `semantic-goal.query` at the root is not automatically converted into a response task. The application declares a response task, links the query through the circuit and provides the required presentation contract. This keeps explicit what result must be produced.

The delivered resumable frontier is for searching a finite path. A CSP solver, SAT, a proof search or a retrieval strategy must implement its own typed continuation: problem identity, required state, versioning, budgets and the success certificate. The outer progress protocol can be reused; the internal state belongs to the algorithm.

The neural model provides candidates; it does not change the goal and does not generate code at runtime. A coding agent can create a tool or a rule offline, then deliver them as a tested extension. Model promotion and catalog changes remain versioned operations, with validation results retained.
