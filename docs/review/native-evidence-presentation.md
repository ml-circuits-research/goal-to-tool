# Goal-aware presentation of native evidence

The optional presentation flag on `createDialogue` and `createThinkingSession` exposes evidence the native executor already confirmed. It leaves execution and the existing default reply behavior intact. Hosts that already format receipt rows can omit the flag. With the flag enabled, a response with `presentedEvidence === true` can use `cnlText` directly to avoid duplicating the native rows.

```js
const session = createThinkingSession({presentEvidence: true, ...workspace});
```

A solved native goal can display a scalar only when an active record is the exact support of a root wanted pattern and the catalog explicitly maps a query binding to that field. Values already fixed by the wanted pattern, dependent premises, other records, inactive evidence and structured blobs do not enter this presentation. The renderer reads only the public report. Receipt lists use the matching completed, usable observation and a public field list declared on the read tool definition. The default question and task lists expose record identity, status, and question text where applicable. They do not print typed answers, choices, parent references, or arbitrary object fields. A bounded display indicates omitted rows. Failed, partial and candidate outcomes keep their previous reply handling.

The renderer uses the native engine's existing supported-want trace and existing exact receipt matching in ThinkingSession. It does not select tools, calculate result values, create facts, change state, or interpret English. A catalog query binding authorizes a displayable scalar field in this opt-in context. A host that uses a private catalog should choose the flag with that contract in mind.

## Node results

A strict pass conjunctively requires the expected engine outcome, independent correctness of data and workspace state, and useful visible CNL matching the frozen per-case markers. Before the presentation change 106/180 was the count meeting all four requirements. All 180 native outcomes, data and state checks passed. Most presentation misses came from generic list counts or repetition of the request, despite useful output already held in verified evidence.

| Cohort | Cases | Default useful CNL | Opt-in useful CNL | Matching outcomes, receipt data and final state |
| --- | ---: | ---: | ---: | ---: |
| Frozen heterogeneous cohort | 180 | 106 | 158 | 180 |
| Disjoint seeded cohort | 72 | 24 | 66 | 72 |

The broad gains were 15 workspace question lists, 15 workspace task lists, 12 file contents and 10 rendered availability slots. The held-out gains were 12 filtered questions, 12 filtered tasks, nine file contents and nine availability slots. The held-out inputs include unrelated task/question rows, nested answers and choices, unrelated file bytes, a copy request whose receipt contents should stay out of CNL, and absent files or infeasible duration. No prohibited private marker appeared. The paired check also matched exact selected receipts, final world snapshots and native fact lists, and counts of calls and effects. Thus it detects changes beyond the case-specific state assertions. The residual misses concern useful explanation when the engine does not find a requested result.

On Node v22.23.2 the 180-case runs took 3.37 s without presentation and 3.32 s with it. The 72-case runs took 2.30 s and 2.35 s when launched near each other. These unpaired wall-clock overhead samples include initialization, differ in contention, and do not support a speed claim. The initial held-out launch aborted before any scoring because one synthetic task used a multiword string in a nominal SOP role. The fixture was corrected to a legal nominal before the scored run. Seed 623649 and corrected input SHA-256 are `43f0d6439d1976e293f1f0c379b71aacd23586372ff51f6bb528fce7f76504d4`. No host or browser evaluation was run.

## Reproduction

Use [the diagnostic scripts](../../scripts/evidence-presentation/) from the package root. The broad run takes the external frozen heterogeneous case file with SHA-256 `f1fb9b5a4d54d56078059641e9cb15efa9f0f8add1939ad083b0f5c3ed82bd72` from the isolated demo diagnostic checkout.

```sh
node scripts/evidence-presentation/generate.mjs /tmp/heldout.json
node scripts/evidence-presentation/run.mjs "$PWD" /tmp/native-baseline.json /tmp/heldout.json
PRESENT_EVIDENCE=1 node scripts/evidence-presentation/run.mjs "$PWD" /tmp/native-opt-in.json /tmp/heldout.json
node scripts/evidence-presentation/compare.mjs /tmp/native-baseline.json /tmp/native-opt-in.json
```
