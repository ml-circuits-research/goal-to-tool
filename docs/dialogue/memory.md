# Memory, corrections and persistence

## Three distinct categories

| Category | Content | Participation in the new request |
|---|---|---|
| Conversation archive | Original/effective requests, questions, answers, accepted or rejected observations, reports | Retained in full and inspectable; does not automatically execute historical tasks. |
| Active context | Canonical statements still valid, persistent preferences, observations whose retention is declared | Used for query, inference and planning. |
| Current tentative state | Intermediate results, receipts and links needed to continue the same task | Retained during clarification; does not automatically become a result for a new task. |

`semantic-goal.info` from context and from `given` is a statement. A `semantic-goal.task` asserts a request, not the fact that the result exists. A reinterpretation proposal is hypothetical until a choice is made. A rejected observation remains in the archive with `accepted=false`, without becoming knowledge.

## Retention of observed states

```sop
@files dialogue.memory concept="file" scope="session"
@counts dialogue.memory concept="word-count" scope="turn"
```

`scope=session` allows reuse of an observed state fact in subsequent requests. It is suitable, for example, for the existence and content of an observed file, with its metadata and timestamp. Freshness preferences can still make it ineligible.

`scope=turn` is the default for tool results that have no declaration. It is suitable for computed results that must be recomputed when inputs change. In the example, a word count does not remain valid after the user corrects the file content. The old result remains in the archive.

Completion receipts and inferred conclusions do not support `scope=session`. An old receipt must not make a new task appear already executed. Conclusions are recomputed from current premises. Instead, during the clarification of the same task, confirmed receipts remain available so that an already performed operation is not repeated.

When a tool replaces or invalidates a fact, the session removes the old assertion even if the new value has `scope=turn` or the budget does not allow keeping it. "We do not keep the new value" does not mean "we continue to believe the value we know is old". This case and deletion without replacement have dedicated tests.

The executive internally transmits the confirmed snapshot via `onState`, independently of `execution.report`. Thus, the `summary` report does not prevent correct memory updates and does not cause an invalidated fact to reappear.

## Corrections

A correction is expressed through the existing upstream schema:

```sop
@fix semantic-goal.correction concept="replace" theme=$new
@new semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="now there are four"
```

`replace` is an explicit convention of the conversation API. `theme` must point to a valid `info`, and its canonical identity must already exist. In the example catalog, the identity is `file.path`; the new fact replaces the state of `notes.txt`. A file with a different path remains a different entity and can produce ambiguity.

A new ordinary assertion with the same identity can also be provided. Atomic integration preserves the state replacement rule. The `correction` wrapper makes explicit that the user is correcting an existing identity and is kept in the conversation history.

There is no hidden textual command in `attachment`. The `text` field carries data. Only projections and declared rules can use them as values.

## Conversation snapshot

The [dialogue schema](../../schemas/dialogue.sop) distinguishes the following records.

- `dialogue.session`: the exact identity, version, revision, and contracts.
- `dialogue.context`: the canonical state and persistent preferences, as SOP texts.
- `dialogue.turn`: the original request, the effective request, status, reports, and cumulative cost.
- `dialogue.observation`: the original observation and its acceptance by the executive.
- `dialogue.exchange`: the exact questions and answers, including automatic reinterpretations.
- `dialogue.execution`: the accounting of each attempt, for budgets that survive clarification and restart.
- `dialogue.pending` and `dialogue.choice`: the still open question.
- `dialogue.suspended`: the identity of the execution that must be resumed or reconciled.

`restoreText` requires a new session, the same `sessionId`, and the same contract texts. It verifies the schemas, facts, relevant references, accounting, and the relationship between the original request and proposals. CNL is reconstructed from circuits.

The snapshot is a state artifact of the application, intended for controlled storage by the host. It is not a signed certificate of the truth of observations and does not authenticate sources. Do not load a foreign snapshot as already authorized memory. External knowledge import uses the [package procedure ](../knowledge/workflow.md), with separate policies and provenance.

## Restart and uncertain effects

The conversation snapshot and the executive journal have different purposes. The first preserves the dialogue and selections; the second preserves the submitted operation and reconciliation. For a write call whose result is not confirmed, `resume` requires the original journal. A new operation is not generated by simply restoring the conversation.

A restart between a question and an answer is demonstrated in the [simulation 14](../../runs/dialogue/14-restored-question). A restart between call and observation remains the responsibility of the mechanism documented in [executive persistence ](../architecture/persistence.md). `resume` requires the existence of the original checkpoint. An empty journal does not start a new write with the old identity; the status remains `needs_checkpoint`, already known costs remain in the accounting, and the session does not accept a replacement task.

## Explicit limits and scaling

By default, a session allows 1.000 tasks, 10.000 active facts, and a snapshot of at most 16 MiB. The budgets are host-configurable. Exceeding them produces an explicit result; the history is not arbitrarily truncated to give the impression that the engine sees everything.

A base with millions or billions of wires must remain in an external store, accessed through indexes and pagination. The conversation archive and current checkpoints are still full serializations on export. V6 does not implement a distributed conversation journal or incremental compaction of the entire history.
