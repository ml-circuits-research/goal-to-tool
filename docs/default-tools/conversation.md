# Conversation as an object of reasoning: 30 of tools

This group treats the conversation as inspectable and revisable data. The implementation is in [conversation.mjs](../../tools/default/conversation.mjs), and the transactional state in [conversation-workspace.mjs](../../tools/default/conversation-workspace.mjs). A tool can retrieve what the user requested, compare that request with the executed interpretation, identify a retracted premise, or propose revising a task. It does not implicitly re-execute archived requests.

## 1. Three memories with different meanings

| Memory | What it contains | How it changes |
|---|---|---|
| The `createDialogue.history` history | Turns, original/effective, accepted and rejected observations, questions and answers. | These tools receive a getter for read-only access. |
| Conversational workspace | Facts under discussion, hypotheses in separate branches, current tasks, questions, and proposals. | Through explicit operations on `expectedRevision` and the operation identity. |
| The executive state and the domain deposit. | Canonical facts that justify real calls, evidence, and external knowledge. | Through the engine's existing mechanisms and import. |

A statement kept in the workspace records what is accepted in the application context. This classification does not authenticate the source and does not by itself prove external truth. `memory.assume` explicitly keeps a hypothesis in a branch different from `main`. A result about that hypothesis does not automatically become a premise in the executive or in the global base.

## 2. Catalog of the 30 operations

For paginated operations, `limit` defaults to 50 and at most 1000, and `offset` defaults to 0. An incomplete page has `status="partial"`, `complete=false`, and `nextOffset`; it does not certify traversal of the entire source.

| Tool | Main entry | Result and contribution |
|---|---|---|
| `history.list-turns` | `limit`, optional `offset` | Turn identities, requested/effective concepts, statuses. |
| `history.find-turns` | `text` or `concept` | Literal or exact-concept matches; does not search for unknown meanings. |
| `history.get-request` | `turn` | The original and effective circuits and the status of that turn. |
| `history.get-observations` | `turn`, optional `includeRejected` | Accepted observations; rejected ones only upon explicit request. |
| `history.get-questions` | `turn` | The questions actually asked and their circuits. |
| `history.get-answers` | `turn` | The responses actually provided. |
| `history.get-task-status` | `turn` | Consumes the `history.get-request` result and indicates the archived status. |
| `history.compare-requests` | `firstTurn`, `secondTurn` | Differences between wire records; also preserves the exact text difference. |
| `history.provenance` | `operation` | The turn, the tool, and the acceptance of an operation's responses. |
| `history.summarize` | The requested page | Consumes the complete list obtained and formulates the numbers by statuses. |
| `memory.list-facts` | Optional `branch`, `includeInactive` | Active facts from `main` by default; hypotheses require the explicit branch. |
| `memory.find-facts` | `concept`, `identity`, or `text` | Precise, inspectable selection of working memory. |
| `memory.inspect-fact` | `factId` | Value, source, status, branch, revision, and supports. |
| `memory.find-conflicts` | Optional `branch` | Unequal values for the same concept and the same identity. |
| `memory.trace-support` | `factId`, optional `maxVisited` | Consumes the inspection and traverses the supports, reporting gaps and invalidations. |
| `memory.propose-change` | `action`, `fact`, `reason`, revision | Propose a new assertion or replacement; current facts remain intact. |
| `memory.apply-change` | `proposalId`, revision | Apply the still-current proposal and invalidate dependent conclusions. |
| `memory.retract-fact` | `factId`, `reason`, revision | Retract the fact and transitively invalidate derived conclusions. |
| `memory.assume` | `fact`, `branch`, revision | Introduce a hypothesis separate from the confirmed context. |
| `memory.compare-branches` | `firstBranch`, `secondBranch` | Common identities, equal values, and differences between branches. |
| `task.list` | Optional `status` | Tasks, versions, parents, and lifecycle states. |
| `task.inspect` | `taskId` | The current circuit and the obligation register. |
| `task.add` | `taskId`, `circuit`, optional `expected`, `parent`, revision | Create a task in the workspace; do not execute it automatically. |
| `task.propose-revision` | `taskId`, `circuit`, `reason`, revision | Verify the SG and preserve protected preferences/constraints. |
| `task.apply-revision` | `proposalId`, revision | Apply a current proposal and reset the support of the old request. |
| `task.suspend` | `taskId`, `reason`, revision | Suspend the working task; do not cancel an in-progress external operation. |
| `task.resume` | `taskId`, `reason`, revision | Reactivate the task; do not retransmit historical calls. |
| `task.progress` | `taskId` | Consume the inspection and compare obligations against the recorded support. |
| `question.list` | Optional `status` | Questions, types, and the alternatives offered. |
| `question.resolve` | `questionId`, `answer`, revision | Record a typed response without turning it into a domain fact on its own. |

`complete` refers to the computation of this tool. A complete progress report may state that the analyzed task is incomplete. The `epistemic` field preserves the distinction between workspace observation, deductive conclusion about records, candidate, and summary.

## 3. Real semantic-goal input

The following request uses the upstream structural carriers for the `turn=1` argument:

```sop
@task semantic-goal.task concept="history.get-request" agent=assistant theme=$v_1
@v_1 semantic-goal.info concept="value-record" quantity=1 theme=$v_2
@v_2 semantic-goal.info concept="value-field" property="turn" theme=1
```

The binding passes the native record to the record function. The response contains the two circuits archived as text values, not as instructions to execute. The fixture's CNL is:

```text
Turn 1 requested count-wrods and used count-words.
```

The response to a question is also a concrete circuit:

```sop
@task semantic-goal.task concept="question.resolve" agent=assistant theme=$v_1
@v_1 semantic-goal.info concept="value-record" quantity=3 theme=$v_2 theme=$v_3 theme=$v_4
@v_2 semantic-goal.info concept="value-field" property="expectedRevision" theme=0
@v_3 semantic-goal.info concept="value-field" property="questionId" theme="q1"
@v_4 semantic-goal.info concept="value-field" property="answer" theme=$v_5
@v_5 semantic-goal.info concept="value-record" quantity=1 theme=$v_6
@v_6 semantic-goal.info concept="value-field" property="value" theme="north"
```

`answer` contains exactly one `value` field. Its type is checked against the existing question: string, number, integer or boolean. If the question presents alternatives, the value must be one of them. Adapting a free-form response into this circuit belongs to the preceding analysis layer.

## 4. Changing facts and tasks

Workspace facts have `id`, `concept`, `identity`, `value`, `source`, `status`, `branch`, `supports` and `revision`. The conflict identity is the concept/identity pair within the same branch. A support names the ID of a fact. Retracting or replacing a fact transitively invalidates the `derived` records that use it. The previous version and the change remain inspectable through the operation/proposal journal.

A modification has two stages when the proposal mechanism is used: `propose-change`/`propose-revision`, then `apply-change`/`apply-revision`. The proposal records the revision at which it can be applied. Any intermediate change makes it stale, even if the caller subsequently supplies the latest revision. A new proposal on the current context is required.

All writes require `expectedRevision`. The operation identity is injected by the host from the executor's call, not chosen from the request text. Repeating the same identity with exactly the same arguments returns the original receipt, without repeating the mutation. Reusing the identity with different arguments is rejected. Replay verification precedes revision verification, so that a legitimate retry works after the revision changes.

SG review validates both circuits and preserves the root wire identity. It does not allow modifying or removing the `constraint` and `preference` wires, their carriers, or disconnecting them from `given`. It also preserves the lexical type: `"asked"` cannot be changed in the `asked` atom. This operator is conservative; an intentional change of application policy is made explicitly at the layer that holds the policy.

Modifying a task does not change the archive and does not execute the new circuit. The host can explicitly select the new version for a new run. An uncertain external operation remains the responsibility of the journal and the executor's reconciliation; `task.resume` does not replace this procedure.

## 5. Progress is not declared by the tool that wants to succeed

The host can call `workspace.observeExecution(taskId, result, options)` with the real result of `runAgent`. The method checks the progress circuit and the agreement among the receipt, the execution identity and the status. It extracts the latest `want` obligations and their support, then updates the task. This method is an adapter of the trusted host, not one of the tools through which the agent can attribute success to itself.

`task.progress` produces a summary of this evidence. It does not estimate a percentage of "semantic distance" from the word count or from a neural score. An exhausted budget may leave useful supports and intermediate results, but it does not become `solved` by formulating a favorable summary.

Reads depend on the workspace revision. The default catalog links conversational reads to the canonical fact `conversation-revision`; successful writes observe the new revision and invalidate the read receipts. The host also synchronizes revisions changed through `observeExecution`. The input identity alone is not sufficient for the cache of a `task.inspect` over a changed state.

## 6. Persistence and limits

`exportText()` emits an SOP document with a `conversation.workspace` wire and SG carriers of values. The root schema is exported as `conversationWorkspaceSchemas`; the semantics of the internal structure are verified on restore. The snapshot preserves facts, tasks, questions, proposals, events and idempotency receipts. The `createDialogue` history remains a separate resource, provided through a getter, and is persisted with the session API.

Restore validates the collections, identities, revisions, the operation/event link and the SG proposals before replacing the current state. The snapshot is for the application's trusted store; it is not a format with cryptographic authentication of the author. The implicit limits are 10000 workspace records and 16 MiB per snapshot. The internal journal is limited together with the rest of the records and is not compacted automatically.

The history getter is a demonstrative integration with bounded scanning, not an index for billions of facts. The default workspace limit is 1000 turns, and the tool wrapper has the same cap. Large domain knowledge is searched through the external store and through indexes; it is not copied into this workspace.

## 7. Verification

```sh
node --test tests/v7-conversation.test.mjs
```

The 19 tests verify execution of all 30 fixtures, real dependencies, rejected observations, pagination, child isolation, conflicts, hypothesis separation, CAS, replay, support invalidation, stale proposals, SG constraints, typed responses, restoration, and progress from a real `runAgent`. The fixture creates seed data; it does not return the expected result in place of the tool implementation.
