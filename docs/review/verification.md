# v8 delivery verification

Verification run on 10 December 2026, with Node **v24.22.3**, Linux x64. The final suite has **650 tests passed, zero failed and zero skipped**, in approximately **10,47 s** on this environment. [The runner output](test-output.txt) is kept in full. The earlier version numbers in `docs/review/version-*.md` are historical.

```sh
node --test tests/*.test.mjs
```

## Main proofs

V8 adds **58 tests** on top of the 592 from v7. The full catalog was run again. The neural model and the one-million-fact benchmark are carried over from v7; this iteration does not claim a new training run or a new scaling measurement.

| Verification | Result and artifact |
|---|---|
| Fluency and imperfect input, v8 | [20/20 scenarios, 38 messages, 20 calls](../../runs/chat-review-v8/summary.sop) |
| Typed clarifications, v8 | [11 tests](../../tests/v8-input-clarification.test.mjs) |
| Reinterpretations and constraints, v8 | [12 tests](../../tests/v8-interpretation.test.mjs) |
| Conversation protocol and context, v8 | [17 tests](../../tests/v8-dialogue.test.mjs) |
| Session and interface, v8 | [17 tests](../../tests/v8-thinking-chat.test.mjs) |
| Duration units, v8 | [A test with all declared equivalences](../../tests/v8-control-units.test.mjs) |
| Complete default catalog | [100/100 results, 131 calls](../../runs/default-tools/summary.sop), with requests, plans, observations, and progress |
| Reasoning algorithms | [78 tests](../../tests/v7-reasoning.test.mjs), with independent comparisons and negative cases |
| Conversation operations | [19 tests](../../tests/v7-conversation.test.mjs), with CAS, replay, provenance, and invalidation |
| Independent review of the loop | [11 regressions](../../tests/v7-root-review.test.mjs), including deadline after checkpoint and uncertain effect |
| Chunk control and resumption | [Guidance](../../tests/v7-guidance.test.mjs), [time](../../tests/v7-time-budget.test.mjs), [demo with six turns](../../runs/thinking/transcript.sop) |
| Trained model and offline pipeline | [16 tests](../../tests/v7-intuition.test.mjs), splits, loading, labels, groups, promotion, and output isolation |
| External retrieval | [15 tests](../../tests/v7-relevance-store.test.mjs), real SQLite, remote protocol, limits, and continuations |
| Polarity between store, model, and prover | [Two tests](../../tests/v7-relevance-horn.test.mjs), negative premises and verifiable support |
| Browser | [The v7 interface](../../tests/v7-thinking-browser.test.mjs), using the same modules and engine; functional DOM testing, not visual capture |
| Extension created independently from source | [24 tests](../../tests/v7-extension-skill.test.mjs), 15 scenarios and 16 calls; the default remains 100 |
| Scaling | [1.000.000 real facts in SQLite](../../runs/review-v7/scaling-1000000.sop), ranking and independent proof |

Numbers for some rows include subtests and must not be added to the historical library total without the runner structure. The full file is the authority for the total count.

## Algorithmic correctness

The Horn tests compare closure against Boolean models of finite problems. The graph tests compare distances against independent relaxation, components against mutual reachability, articulation points against node removal, and covering trees against enumeration of small trees. CSP and matching are compared against enumeration of assignments. Linear solutions are substituted into the original equations; intervals are compared against an independent time grid.

The composition tests verify the consumed values of dependencies, not just the order of names. Incomplete results do not satisfy strict goals. Conversational read receipts are invalidated when the workspace changes. Revisions preserve constraints and history. Questions and answers read from the archive are not executed.

## Model and data

The first training run uses 360 train and 90 validation problems. The 120 test problems are not passed to the fit. The generator produces verifiable premises and witnesses, and the evaluator compares six selection methods. The MLP and the linear baseline have the same result on the shipped test; the gate does not promote the MLP. The 120 negative variants produce zero false acceptances in the shipped report.

These tests verify the three documented fragments and the extension flow. [The training documentation](../intuition/training.md) explains the controlled depth/configuration change, the labels and the statistical limitations.

## Regeneration

```sh
node scripts/chat-fluency-demo.mjs
node scripts/build-default-catalog.mjs
node scripts/default-tools-demo.mjs
node scripts/thinking-demo.mjs
node scripts/intuition-evaluate.mjs
node scripts/intuition-collect-demo.mjs
node scripts/benchmark-v7.mjs 1000000
node scripts/build-schemas.mjs
node scripts/build-control-options.mjs
node scripts/verify-package.mjs
```

For an effective refit, `node scripts/intuition-train.mjs` requires Python with NumPy. Inference and the symbolic loop do not have that dependency. A custom dataset and model directory are provided according to the [offline procedure](../intuition/collection.md).

The package verifier compares the generated schemas against the source modules, checks the control registry, parses SOP, verifies recognized types and local links in the documentation, and confirms the upstream schema hash. It rejects public JSON files and Markdown documentation outside `docs/`. This consistency check complements the behavioral tests.

The final consistency numbers are in the [package report](package-check.txt). It verifies 28 generated profiles and 46 controls, together with all shipped SOP files and documentation links.
