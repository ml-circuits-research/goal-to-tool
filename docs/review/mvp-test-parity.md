# MVP test and feature transfer audit

**All 650 original MVP cases have executable counterparts.** The migrated
cohort passed 650/650 on December 10, 2026. The immutable original passed
649/650 on the same machine and runtime. The original facility import
demo failed on a fixed-clock mismatch. The migrated test is byte-identical,
and the migrated demo fixes the clock handoff. No original test was
dropped, disabled, quarantined, marked TODO, or replaced by an unrelated
new test. Twenty scenario titles were translated; their IDs and checks
were retained.

## Scope and actual runs

The last original MVP source is `f031fe26b6dfb3343c5da3f7e8bfe52aff96305f`,
committed December 10, 2026, at 09:16:34 CET. The audited destination is
`23c4f848d88abfc45381f31cd4d638f1f5778a68`, committed that day at 15:01:19 CET.
The old root was `MVP/`; the current root is the repository itself.
I extracted both trees with `git archive` and ran their unchanged tests
from separate temporary directories. The migrated cohort was selected by
the **original file list**, so new tests could not substitute for old ones.
The audit runner paired all emitted cases by file, ordered nesting and
title, or stable scenario identity for the 20 translation cases.

Both cohorts used Node v24.22.3 on Linux ARM64, the same process binary,
two concurrent file workers, and one shared dependency directory with
`fflate 0.8.4`, `sql.js 1.17.0` and `esbuild 0.28.2`. The legacy runtime
used Node's SQLite implementation. The historical run also used v24.22.3,
on Linux x64. The table is a new measurement on ARM64. [Historical verification](verification.md)

| Run on December 10, 2026 | Cases | Passed | Failed | Skipped / TODO | Runner time |
|---|---:|---:|---:|---:|---:|
| Archived MVP v8 report, historical x64 | 650 | 650 | 0 | 0 / 0 | About 10.47 s |
| Fresh immutable MVP v8, 14:07:44–14:07:54 UTC | 650 | 649 | 1 | 0 / 0 | 9.41 s |
| Fresh migrated original-file cohort, 14:07:54–14:08:03 UTC | 650 | 650 | 0 | 0 / 0 | 9.31 s |
| Current full package suite, isolated tree | 779 | 774 | 0 | 5 / 0 | 18.31 s |

The earlier v7 transcript contains 592 tests; v8 added 58. The v8
transcript is the historical comparator. An independent same-minute
v22.23.2 pair produced the same 649/650 and 650/650 counts with no skipped
cases. The five current full-suite skips are **new** external schema
checks guarded by adjacent-checkout detection. The two reading-repair
checks and three world-facts schema checks all passed when rerun with the
adjacent worktrees provided, at SOP Knowledge Worlds
`3b2deebd85aa6ca070b7dc2ce94ff775fc891658` and soplang-nlu
`ed585ec655994b6de4697c6f9b5e0e39ad1a9145`. [v7 runner archive](test-output-v7.txt) · [v8 runner archive](test-output.txt) · [Reading schema checks](../../skills/evidence-qa/reading-repair-schema.test.mjs) · [World schema checks](../../skills/world-facts/world-schema.test.mjs)

## Assertion and fixture differences

- **Facility ingress kept its original assertions and gained a clock fix.**
  The unchanged case imports five source rows, imports zero on repetition,
  verifies the 13,813-cent quote for `fan-63`, and requires zero calls
  for the ready `fan-64`. The clean MVP gave `invalid_input` instead of
  `solved`, with `Malformed external fact-store page`. Three isolated
  reruns also failed. The MVP demo opens the engine/store with a fixed
  clock of 2026-12-10 08:00 UTC, but the child CLI originally writes a
  wall-clock SQLite generation timestamp. The engine rejects a page
  observed in the future relative to its own clock. The migration passes
  the fixed clock to the child with `--clock-ms`. Controlling only the
  original CLI subprocess clock in an isolated diagnostic reproduced
  all three facility passes. The unmodified clock remains in the main
  comparison. [Facility test](../../tests/facility-register.test.mjs) · [Migrated demo](../../scripts/facility-register-demo.mjs) · [Page validation](../../lib/engine.mjs#L327)
- **One browser assertion changed the expected language.** Shared
  antecedents must all be satisfied, and the harness still checks that
  the renderer never shows `Tool · undefined`. The conjunction label
  changed from Romanian to English. Four scenario manifests changed
  only their `title` field (20 filesystem, five global, eight knowledge
  and five workspace entries). The executable scenario IDs, expected
  statuses, request/event references, and limits stayed the same. Only
  the filesystem test prints the manifest titles in test names, which
  accounts for the 20 title renames. Fixture comparison used the directory
  ID preceding the localized title. [Browser harness](../../tests/browser.test.mjs) · [Filesystem cases](../../examples/scenarios.sop) · [Global cases](../../examples/global/scenarios.sop) · [Knowledge cases](../../examples/knowledge/scenarios.sop) · [Workspace cases](../../examples/workspace/scenarios.sop)
- **One I/O timeout case changed its clock setup.** The retrieval test now
  freezes the accounting clock at zero so the real I/O timeout can fire
  while the accounting clock still reports available time. It retains
  the checks for partial status, abort, no claimed completeness/snapshot
  validation, and unreported-budget bounds. This intentionally shifts
  coverage to the race between the timer and accounting clock. The
  runtime now checks the already recorded `time_budget` disposition
  before ranking. In one auxiliary original full run with the facility
  CLI clock controlled, the original real-clock timeout failed on
  `snapshotValidated` (`true` instead of `false`). That case passed in
  both principal original runs. All 15 relevance-store cases also passed
  when applying only import relocation to the original test source
  and running against current code. This supports the historical race
  diagnosis and does not establish deterministic old-clock behavior.
  [Test](../../tests/v7-relevance-store.test.mjs#L154) · [Runtime](../../knowledge/relevance-store.mjs#L270)

Four original test files and one helper are byte-identical; the remaining
47 test files are byte-identical after normalizing the observed module
relocations. The two remaining test files have the changes above.
A total of 630 names matched exactly and 20 matched by translated fixture
identity. No original skip/TODO/only declaration was found. The runner
retains the source and destination path and line for every registered
case, including 117 nested cases. It reports current-only files
separately. The case identity map for this run hashes to
`137395ba377cbfc229d1dd4099789b9b2977d01b7942b2edb479dfbc3c391dc4`.
[Reproduction and per-case output](#reproduce)

## File-by-file trace

Each file below moved from `MVP/tests/<file>` to the linked destination.
Counts include nested executions. **Module paths** means the test body and
assertions are identical after resolving moved module paths. The reported
fixture and transitive execution differences are described above.

| Migrated file | Cases | Source comparison |
|---|---:|---|
| [browser.test.mjs](../../tests/browser.test.mjs) | 1 | Module paths; localized expected text |
| [calls.test.mjs](../../tests/calls.test.mjs) | 3 | Module paths |
| [contracts.test.mjs](../../tests/contracts.test.mjs) | 14 | Module paths |
| [coverage-consistency.test.mjs](../../tests/coverage-consistency.test.mjs) | 4 | Module paths |
| [facility-register.test.mjs](../../tests/facility-register.test.mjs) | 3 | Byte-identical |
| [general-engine.test.mjs](../../tests/general-engine.test.mjs) | 11 | Module paths |
| [global-planning.test.mjs](../../tests/global-planning.test.mjs) | 13 | Module paths |
| [incremental.test.mjs](../../tests/incremental.test.mjs) | 7 | Module paths |
| [native-domain.test.mjs](../../tests/native-domain.test.mjs) | 3 | Module paths |
| [policy.test.mjs](../../tests/policy.test.mjs) | 3 | Module paths |
| [preferences-knowledge.test.mjs](../../tests/preferences-knowledge.test.mjs) | 16 | Module paths |
| [progress.test.mjs](../../tests/progress.test.mjs) | 4 | Module paths |
| [restart-codec.test.mjs](../../tests/restart-codec.test.mjs) | 8 | Module paths |
| [restart-engine.test.mjs](../../tests/restart-engine.test.mjs) | 11 | Module paths |
| [retrieval-frontiers.test.mjs](../../tests/retrieval-frontiers.test.mjs) | 4 | Module paths |
| [review-regressions.test.mjs](../../tests/review-regressions.test.mjs) | 8 | Module paths |
| [rules.test.mjs](../../tests/rules.test.mjs) | 9 | Module paths |
| [scenarios.test.mjs](../../tests/scenarios.test.mjs) | 20 | Module paths; 20 localized case names |
| [simulation.test.mjs](../../tests/simulation.test.mjs) | 11 | Module paths |
| [storage-fixture.mjs](../../tests/storage-fixture.mjs) | 0 | Byte-identical |
| [storage.test.mjs](../../tests/storage.test.mjs) | 9 | Module paths |
| [structured.test.mjs](../../tests/structured.test.mjs) | 2 | Module paths |
| [task-bindings.test.mjs](../../tests/task-bindings.test.mjs) | 7 | Module paths |
| [typed-values.test.mjs](../../tests/typed-values.test.mjs) | 8 | Module paths |
| [v4-optimization.test.mjs](../../tests/v4-optimization.test.mjs) | 5 | Module paths |
| [v5-deadlines.test.mjs](../../tests/v5-deadlines.test.mjs) | 5 | Module paths |
| [v5-knowledge-demo.test.mjs](../../tests/v5-knowledge-demo.test.mjs) | 1 | Byte-identical |
| [v5-knowledge.test.mjs](../../tests/v5-knowledge.test.mjs) | 13 | Module paths |
| [v5-store.test.mjs](../../tests/v5-store.test.mjs) | 11 | Module paths |
| [v6-availability.test.mjs](../../tests/v6-availability.test.mjs) | 9 | Module paths |
| [v6-dialogue-browser.test.mjs](../../tests/v6-dialogue-browser.test.mjs) | 1 | Module paths |
| [v6-dialogue-history.test.mjs](../../tests/v6-dialogue-history.test.mjs) | 2 | Module paths |
| [v6-dialogue-review.test.mjs](../../tests/v6-dialogue-review.test.mjs) | 13 | Module paths |
| [v6-dialogue.test.mjs](../../tests/v6-dialogue.test.mjs) | 14 | Module paths |
| [v6-precedence.test.mjs](../../tests/v6-precedence.test.mjs) | 3 | Byte-identical |
| [v6-review.test.mjs](../../tests/v6-review.test.mjs) | 26 | Module paths |
| [v6-tool-bindings.test.mjs](../../tests/v6-tool-bindings.test.mjs) | 16 | Module paths |
| [v7-catalog.test.mjs](../../tests/v7-catalog.test.mjs) | 110 | Module paths |
| [v7-conversation.test.mjs](../../tests/v7-conversation.test.mjs) | 19 | Module paths |
| [v7-extension-skill.test.mjs](../../tests/v7-extension-skill.test.mjs) | 24 | Module paths |
| [v7-guidance.test.mjs](../../tests/v7-guidance.test.mjs) | 7 | Module paths |
| [v7-intuition.test.mjs](../../tests/v7-intuition.test.mjs) | 16 | Module paths |
| [v7-reasoning.test.mjs](../../tests/v7-reasoning.test.mjs) | 78 | Module paths |
| [v7-relevance-horn.test.mjs](../../tests/v7-relevance-horn.test.mjs) | 2 | Module paths |
| [v7-relevance-store.test.mjs](../../tests/v7-relevance-store.test.mjs) | 15 | Module paths; one clock setup |
| [v7-root-review.test.mjs](../../tests/v7-root-review.test.mjs) | 11 | Module paths |
| [v7-thinking-browser.test.mjs](../../tests/v7-thinking-browser.test.mjs) | 1 | Byte-identical |
| [v7-time-budget.test.mjs](../../tests/v7-time-budget.test.mjs) | 3 | Module paths |
| [v8-control-units.test.mjs](../../tests/v8-control-units.test.mjs) | 1 | Module paths |
| [v8-dialogue.test.mjs](../../tests/v8-dialogue.test.mjs) | 17 | Module paths |
| [v8-input-clarification.test.mjs](../../tests/v8-input-clarification.test.mjs) | 11 | Module paths |
| [v8-interpretation.test.mjs](../../tests/v8-interpretation.test.mjs) | 12 | Module paths |
| [v8-thinking-chat.test.mjs](../../tests/v8-thinking-chat.test.mjs) | 17 | Module paths |
| [workspace.test.mjs](../../tests/workspace.test.mjs) | 8 | Module paths |

## What transferred into the engine and what the chat exposes

The 100 original default tool declarations retain their order, names and
all serializable metadata. This comparison excluded function identity.
The current catalog tests still execute the real registered tools,
including their negative cases and declared output checks. The
standalone package uses the same transferred engine modules for
rules, planning, policy, external retrieval, uncertain writes, durable
checkpoint continuation, stateful dialogue and application bindings.
The audit ran rather than merely located representative assertions
such as these:

| Capability | Representative transferred check |
|---|---|
| File workflow and exactly-once effects | The denied write changes neither files nor effects; a committed write whose acknowledgement is lost reconciles the original operation and records one physical write. |
| Global planning and conflict | The migration/start dependency is honored; inconsistent goals block; a concurrent change replans. |
| Activation and policy | Basic subscription cannot establish eligibility; version and owner conflict retract stale evidence; uncertain activation reconciles the original operation instead of issuing a duplicate write. |
| Knowledge and custom tools | Bounded retrieval cannot certify a stale/incomplete snapshot; availability composition validates returned fields and independent integer-grid oracle; the weighted extension consumes verified evidence from its dependency. |
| Classical reasoning | Horn deduction distinguishes contradiction from exhaustion; small graph/matching results agree with independently enumerated oracles; finite budget behavior is preserved. |
| Typed dialogue and resume | A typed answer can fill the active clarification without creating a new task. `Continue` cannot consume clarification or silently advance another bounded search, and `Resume` preserves the operation identity of an uncertain effect. |

Semantic-goal validation did evolve. The upstream boundary sync added
unresolved-query criteria such as animacy and gender and explicit
inference annotations. In direct checks, a bare query was rejected by
both versions and the typed Chile population query was accepted by both.
The unresolved query `@q semantic-goal.query quantity=1 animacy=nonhuman`
was rejected by the original and accepted by current. This is controlled
scope movement beyond the original test contract. [Current semantic-goal schema](../../schemas/semantic-goal.sop) · [Boundary checker](../../lib/semantic-goal.mjs)

The original browser scenarios, controlled-SOP editors and snapshot UI
still exist in the package. Their tests use a functional DOM harness
rather than a live browser or NLU user session. The separate released
nlu-demo worker has its own semantic grounders. Its bundle registers the
default catalog plus additional tools, but runtime registration neither
provides a host-specific connector nor maps every English request to a
typed task. [Scenario browser](../../browser/index.html) · [Controlled thinking browser](../../browser/thinking.html) · [Tool registration](../../tools/conversation-tools.mjs) · [Released chat agent](https://github.com/ml-circuits-research/nlu-demo/blob/c7df4ef5f3be9b679c45cc5062b608b1d5acbb69/docs/agent.mjs)

I tested 11 ordinary inputs in the actual published Node worker pipeline
at nlu-demo `c7df4ef5f3be9b679c45cc5062b608b1d5acbb69` with brainVSS,
spell off, and a fresh session per case. “What is 12 plus 37?” returned
49 via `math.rational.evaluate`. “List open questions.” called
`question.list` and returned a seeded open question. Nine probes produced
`Grounding · unmatched` with zero calls. They covered facility quotes,
deployment, a filesystem copy, activation, starting with `Continue.`,
availability lookup, shortest path without a supplied graph, weighted
mean through the custom extension, and an initial raw SOP task. These
are observations for the exact prompts and contexts. In particular,
the first-turn continuation has no suspended search, and a graph query
without a graph does not test verified graph execution. The facility,
deployment, file and activation scenarios rely on separate adapters
that are exercised in the engine cohort. The MVP transfer is therefore
an engine and test result, while the chat has a narrower verified
English execution surface.

The 2,292 tracked original `runs/` files are byte-identical relocated
artifacts. Their archived scale and training reports do not become
fresh measurements in this audit. I did not recreate the historical x64
environment, million-fact scale run, model training, or manual browser
evaluation. Those artifacts should be cited as retained historical data.

## Reproduce

Use the same Node binary and dependencies for both runs. The output
contains revision and run dates, counts, files, exact case mappings,
legacy and current line numbers, and dispositions. Its process status
reports migrated failures or mapping mismatches. The historical
baseline failure is recorded separately in the output.

```sh
node scripts/audit-mvp-tests.mjs f031fe2 23c4f84 /tmp/mvp-test-parity.json
jq -r '.mappings[] | . as $file | .cases[] | [$file.from, .beforeLine, .title, $file.to, .afterLine, (.currentTitle // .title), .before, .after] | @tsv' /tmp/mvp-test-parity.json
```

The `MVP_AUDIT_NODE_MODULES` environment variable can point at a shared
dependency directory. Without it the runner uses this checkout's
`node_modules`. [Audit runner](../../scripts/audit-mvp-tests.mjs)
