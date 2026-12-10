# From imprecise request to calls: executed example

The demonstrated world is a small document repository. Tools can find a file by label, count the words of its content, produce a sentence with the result, and copy a file. There is also a direct numeric function, used to demonstrate that clarification questions are typed, without special logic for files.

The computation function code actually executes. The file repository and external search are deterministic simulations; this demonstration does not write user files. The [adapter](../../examples/dialogue/adapter.mjs) contains no language interpretation, plan selection, or question generation.

## 1. Initial data

```sop
@file semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="one two three"
```

The `query.role` declarations transform `theme/name/topic` into `path/label/content`. The nominal schema and tools are entirely in [catalog.sop](../../examples/dialogue/catalog.sop).

The request has an inverted letter:

```sop
@g semantic-goal.task concept="count-wrods" agent=assistant theme="notes.txt"
```

The catalog declares only `count-words`. The initial execution ends with `no_capability`, without a tool call. The variant generator finds the close name but does not assume it is equivalent.

## 2. Verified variant

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme="notes.txt"
```

The NLG generator produces:

```text
Did you mean the following request?
Please count words with file "notes.txt".
Reply: Choose 1.
```

The original circuit, proposed circuit, edit type, and test result appear in [question step artifacts](../../runs/dialogue/03-typo-confirmation/step-01). No tool has been called yet.

The user responds `Choose 1.`. The API verifies the question identity and the context revision. The proposed circuit becomes an effective circuit, and the original remains unchanged in history.

## 3. Why exactly these calls result

The intent `count-words(theme)` requires a `count-report(path=theme)`. The tool `answer.count` can observe such a report, but it needs a `word-count(path, total)`. The tool `words.count` produces this state and needs the content of a `file(path, content)`.

The fact `file` is already in context. Unification binds `path="notes.txt"` and `content="one two three"`. The number is not yet available: the plan represents it as a future output of the first call. The executor calls `words.count`, receives `total=3`, validates the observation, integrates the fact, and replans. Now `answer.count` has the concrete arguments.

| Call | Concrete parameters | Observation |
|---|---|---|
| `words.count` | `path="notes.txt"`, `content="one two three"` | `word-count(path="notes.txt", total=3)` |
| `answer.count` | `path="notes.txt"`, `total=3` | `count-report(..., text="notes.txt contains 3 words.")` |

Executed plans and observations are found in [confirmed step ](../../runs/dialogue/03-typo-confirmation/step-02). These are real engine call circuits, not diagrams written separately from the implementation.

## 4. A real ambiguity

With two files in context:

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme=$f
@f semantic-goal.query concept="file" theme=asked
```

The query has two distinct values. The executor does not conflate them and does not pick the first one. The variants keep the query and add `theme="draft.txt"` and `theme="notes.txt"`, respectively. The user sees the two circuits and two CNL sentences. This case is executed in [simulation 5](../../runs/dialogue/05-ambiguous-query).

If the query names `name="archive"` and the context does not know the file, the tool `file.lookup` can resolve the object. In [simulation 8](../../runs/dialogue/08-external-query), the engine makes three calls: search, count, playback. It does not ask the user about a fact it can obtain through an available tool.

## 5. Correction, effect, and memory

In [simulation 9](../../runs/dialogue/09-corrected-context), the first count produces 3. The user replaces the content via `semantic-goal.correction`; the next task produces 4. The old report remains in history, but it does not satisfy the new request.

In [simulation 10](../../runs/dialogue/10-write-then-query), the copy produces a new fact `file(path="out.txt", ...)`. The policy `dialogue.memory` permits reusing this state. A subsequent task counts the words in `out.txt`. The historical copy is not re-executed.

## The 16 simulations

| No. | Case | Verified result | Total calls |
|---|---|---|---:|
| 1 | Exact request | Calculation and response | 2 |
| 2 | Query in a subsequent task | Context preserved; old receipt not used as new result | 4 |
| 3 | `count-wrods` | Question, confirmation, execution | 2 |
| 4 | Alias declared equivalent | Automatic reinterpretation explicitly requested | 2 |
| 5 | Two eligible files | Explicit selection | 2 |
| 6 | Omitted argument | Proposal from context, then confirmation | 2 |
| 7 | Missing number | `Set quantity to 12.`; result 24 | 1 |
| 8 | Object absent from context | Tool search before clarification | 3 |
| 9 | Content correction | Recalculation with the new value | 4 |
| 10 | Copy followed by query | Reused observation; a single write | 3 |
| 11 | Copy disallowed | The proposal retains the prohibition; block explained | 0 |
| 12 | Concept with no nearby capability | Lack of meaning is explained | 0 |
| 13 | Context changed after the question | New question, zero calls to the expired answer | 2 |
| 14 | Restart during clarification | Continued selection from snapshot | 2 |
| 15 | Shared budget across multiple attempts | Stops at two cumulative calls | 2 |
| 16 | Report `summary` | The copy effect remains correct in memory | 3 |

These figures check the behavior of a small world. They do not measure external service latency, compare the engine with an LLM, or establish the capacity of a store with billions of records. Each behavioral claim has a saved run and tests in [v6-dialogue.test.mjs](../../tests/v6-dialogue.test.mjs), [v6-dialogue-review.test.mjs](../../tests/v6-dialogue-review.test.mjs), and the [browser page test](../../tests/v6-dialogue-browser.test.mjs).
