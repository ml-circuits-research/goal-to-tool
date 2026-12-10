# Searching conversation history via ordinary tools

The history of requests and observations can be a declared source, consulted by the planner through the same contracts `tool.*` and bindings `binding.*`. The demonstration here actually reads `session.history`; it does not pre-stage historical answers as facts in context.

The verified result is: file `notes.txt` had a result of **3 words in turn 1**, then the content was corrected and a new count confirmed **4 words in turn 2**. A subsequent request can retrieve each result and the operation that confirmed it. The old value does not replace the current state.

## 1. Example components

| File | Role |
|---|---|
| [catalog.sop](../../examples/dialogue-history/catalog.sop) | The counting contracts and the four history tools; three new fact schemas. |
| [bindings.sop](../../examples/dialogue-history/bindings.sop) | Declarative links to the search functions and the result expression functions. |
| [history-tools.mjs](../../examples/dialogue-history/history-tools.mjs) | Reading a snapshot of the history and producing native values. |
| [register.mjs](../../examples/dialogue-history/register.mjs) | Explicit registration of the history getter and the host functions. |
| [dialogue-history-demo.mjs](../../scripts/dialogue-history-demo.mjs) | Executing the three cases and saving the SOP evidence. |
| [Tests](../../tests/v6-dialogue-history.test.mjs) | Verifies numbers, operations, original versus reinterpretation, and rejected observations. |

There are no changes to the planner, the execution loop, or the conversation manager for these tools. The functions receive a getter that returns copies of turns. They do not receive access to session mutation.

## 2. History vocabulary

Three concepts are declared:

| Concept | Mandatory roles | Meaning |
|---|---|---|
| `historical-count` | `turn`, `observedConcept`, `path`, `total`, `sourceOperation` | The last accepted observation matching the concept and file, in the requested past turn. |
| `historical-request` | `turn`, `originalCircuit`, `effectiveCircuit`, `requestedConcept`, `effectiveConcept`, `status` | The archived request, its effective form, and the turn state. Circuits are inspectable text values. |
| `history-report` | `turn`, `kind`, `topic`, `entity`, `text` | The answer in English, with the temporal scope and subject made explicit. |

All have `mode="receipt"`. They do not represent the current state of a file. `HistoryTurn` is a positive integer. `HistoryCountConcept` admits `count-report` and `word-count`: this concrete tool reads facts with roles `path` and `total`, it does not arbitrarily interpret any numeric schema.

The example of the fact actually retrieved is:

```sop
@old kb.fact concept="historical-count" turn=1 observedConcept="count-report" path="notes.txt" total=3 sourceOperation="history_counts_turn_1_attempt_1_operation_2"
```

In the same execution, the current memory contains:

```sop
@current kb.fact concept="file" label="notes" path="notes.txt" content="now there are four"
```

The two facts do not contradict each other: the first describes a past observation, the second the current content. The engine does not reintroduce the old observation as a current `count-report` nor as a current `word-count`.

## 3. Request → plan → historical observation → CNL

The request for the result in turn 1 is:

```sop
@task semantic-goal.task concept="recall-result" quantity=1 agent=assistant theme="notes.txt" topic="count-report"
```

The intent has the condition:

```sop
@recall goal.intent concept="recall-result"
@wanted kb.pattern concept="history-report" turn=?quantity kind="count" topic=?topic entity=?theme
@want goal.want intent=$recall order=1 pattern=$wanted
```

Tool `history.render-count` can produce this report and needs a `historical-count`. Tool `history.lookup-count` can produce that information. From these relations, the engine composes two calls. The generated plan includes the concrete link between the unknown output and the next argument:

```sop
@plan agent.plan execution="recall-example" revision=0 beliefRevision=1 complete=true cost=2 reason="achieve_task"
@read agent.call plan=$plan tool="history.lookup-count" contract="history_lookup_count" ready=true selected=true operation="recall-example-operation-1"
@read_turn agent.argument call=$read name="turn" value=1
@read_concept agent.argument call=$read name="concept" value="count-report"
@read_path agent.argument call=$read name="path" value="notes.txt"
@read_total agent.output call=$read name="total" datatype="integer"
@read_operation agent.output call=$read name="operation" datatype="string"
@render agent.call plan=$plan tool="history.render-count" contract="history_render_count" ready=false selected=false
@render_turn agent.argument call=$render name="turn" value=1
@render_concept agent.argument call=$render name="concept" value="count-report"
@render_path agent.argument call=$render name="path" value="notes.txt"
@render_total agent.argument call=$render name="total" value=$read_total
@render_text agent.output call=$render name="text" datatype="string"
@dependency agent.dependency before=$read after=$render
```

Identifiers have been shortened for this excerpt. The actual plan is in [turn evidence 3](../../runs/dialogue-history/01-old-and-current/turn-3-plan-1.sop).

The search function receives `turn=1`, `concept="count-report"`, `path="notes.txt"`. It selects the turn from the history copy, inspects observations in reverse order, ignores entries with `accepted=false`, and reads the last matching fact from an accepted observation. It returns `total=3` and the operation identity. The generic binding projects these values into `historical-count`; the engine validates the result and proceeds to the renderer.

The observed response, produced by the expression function, is:

> The accepted count-report in turn 1 recorded 3 words for notes.txt.

For the same request with `quantity=2`, the response is:

> The accepted count-report in turn 2 recorded 4 words for notes.txt.

These texts are obtained from the fact fields. They are not extracted from the scenario name.

## 4. The previous request remains inspectable

The second case starts with `concept="count-wrods"`. The session proposes `count-words`, the user confirms, and the counting is executed. Afterwards:

```sop
@task semantic-goal.task concept="recall-request" quantity=1 agent=assistant
```

The engine composes `history.lookup-request` and `history.render-request`. The result preserves both circuits as values and distinguishes the concepts:

```sop
@request kb.fact concept="historical-request" turn=1 originalCircuit="@task semantic-goal.task concept=\"count-wrods\" agent=assistant theme=\"notes.txt\"\n" effectiveCircuit="@task semantic-goal.task concept=\"count-words\" agent=assistant theme=\"notes.txt\"\n" requestedConcept="count-wrods" effectiveConcept="count-words" status="solved"
```

The produced CNL is:

> In turn 1, the user requested count-wrods. The effective task was count-words. The turn ended with status solved.

The call count `words.count` does not increase for this inspection. The old circuit is contained archived content, not a new executable instruction.

## 5. A rejected observation does not become historical truth

The third case introduces a controlled transport error: after binder validation, the response of a counting for `notes.txt` is replaced with a fact for `wrong.txt`, with value 99. The engine rejects the response because it does not match the selected call. The session archives the actual text received with `accepted=false`.

The request is then:

```sop
@task semantic-goal.task concept="recall-result" quantity=1 agent=assistant theme="wrong.txt" topic="word-count"
```

`history.lookup-count` sees the message in the archive but does not use it as evidence. It returns outcome `not-found`; the renderer is not called and no `historical-count` with 99 appears. The execution status is `tool_stopped`, per the absent-result contract. A new counting for `notes.txt` succeeds and produces 3.

The distinction `accepted` comes from the actual events of the loop, not from an invented field in the fixture data. The rejected text is kept for audit; it does not justify a factual response.

## 6. Reproduction and warranty scope

```sh
node scripts/dialogue-history-demo.mjs
node --test tests/v6-dialogue-history.test.mjs
```

The three cases save actual requests, plans, observations, facts, and snapshots in [runs/dialogue-history](../../runs/dialogue-history). Two tests verify these flows and that modifying the copy returned by `session.history` does not change the session archive.

The turn history managed by the session is fully available to tools authorized to consult it. A tool can select the relevant information, and its result then enters planning normally. Current context, preferences, and the archive have distinct roles: access to history does not assert that every past sentence is true now and does not reactivate historical tasks.

This example reads from memory and searches linearly in a snapshot. It is not an index for billions of turns. For an external archive, the same contract can have a storage adapter indexed by session, turn, concept, entity, and acceptance. Source identity, access control, and snapshot stability belong to that adapter. None of these changes requires a special rule in the planner for "history".
