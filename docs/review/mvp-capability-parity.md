# MVP capability parity

The toolkit retains the original executive and its registered reasoning families. The published chat uses that executive behind a more specific set of planners and integrations. A tool present in the package, or even registered in the browser, may have no general route from an English chat turn.

This comparison uses original MVP commit `f031fe26b6dfb3343c5da3f7e8bfe52aff96305f`, current toolkit `802fa9f`, and published demo source `b36c6555cf6316e6b1ff34b87493e28908c92a92`. The demo's manifest pins its toolkit bundle to `9ca1794c446b33279734025cbc2548cbb9b1b8ff`. Availability means source or runtime inspection established the relevant API or route. The execution checks below cover specific workflows. [Original MVP](https://github.com/ml-circuits-research/goal-to-tool/tree/f031fe26b6dfb3343c5da3f7e8bfe52aff96305f/MVP) · [Live artifact manifest](https://github.com/ml-circuits-research/nlu-demo/blob/b36c6555cf6316e6b1ff34b87493e28908c92a92/docs/build/manifest.mjs).

## Module and catalog accounting

- All **74** original `MVP/src` modules map to current `lib`, `tools/default`, `tools` or `knowledge` paths. **45** matched their original Git blob and **29** differ. Direct import comparison found **334 original named export positions**, counting a name separately for each module that exported it, and no missing name at its mapped current module. The old relative import paths have moved. [Full module map](#module-map).
- The original repository used direct source imports and had no npm package export map at that revision. The current private package exposes five entry points. Importing the actual package gives **19** root exports, **53** tool exports, **29** common knowledge exports, **35** Node knowledge exports and **30** browser knowledge exports. The package root exposes `runAgent`, `createDialogue` and `createThinkingSession`. Low-level helpers such as `planGlobal`, journal factories, raw native-fact codecs, policy compilers, the Node bound-invoker and simulators remain source modules outside those supported entry points. Old direct imports require a path migration. [Current package surface](../../package.json) · [Root exports](../../lib/index.mjs) · [Tool exports](../../tools/index.mjs) · [Node knowledge exports](../../knowledge/node.mjs).
- Actual module imports found **100** original default tool names, all **100** in the current defaults and all **100** in the shipped live registry. The live registry has **113** definitions. The 13 additions cover source capabilities, supplied proof verification, world/catalog/fact lookups, session claims, dictionary, passage search/extraction/verification/recall and selected-history summaries. Its declarative skill pack has **20** `skill.spec` entries targeting **11** distinct tools, several with separate routes. The registry count is larger than the demonstrated English coverage. [Original reasoning catalog](../default-tools/catalog-index.md) · [Live registry source](../../tools/conversation-tools.mjs) · [Declarative skill catalog](../../catalog/default/skills.sop).

Of 76 original documentation files, 68 remain at their equivalent relative documentation path. The eight old skill files moved under the package's skills directory, with the training guide now a skill entry point. Architecture, tool authoring, dialogue, knowledge, operations and engineering-review guides remain available. Older workbench walkthroughs describe the retained toolkit workbench. Their instructions are not a list of controls in the separately shipped chat. [Architecture and guides index](../README.md) · [Knowledge authoring skill](../../skills/sop-add-knowledge/SKILL.md) · [Intuition training skill](../../skills/sop-train-intuition/SKILL.md).

## Functional comparison

| MVP area | Current toolkit behavior | Published demo exposure |
| --- | --- | --- |
| Global planning, reactive replanning and logical task binding | `runAgent` retains `reactive`, `global` and `auto`, modeled effects, finite search, conflict analysis, task dependencies, observed-result replanning and stable/live arguments. Global planner, transitions, execution protocol and forward search are byte-identical. Engine adds an injectable external-knowledge frontier strategy with a bounded result. | Ordinary chat dispatches to registered handlers after host grounding. Dedicated proof and multi-hop record branches also build their own requests. The user cannot install a catalog or choose global planning for arbitrary conjunctive task/effect models through this interface. [Global planning](../architecture/global-planning.md) · [Live dispatch](https://github.com/ml-circuits-research/nlu-demo/blob/b36c6555cf6316e6b1ff34b87493e28908c92a92/docs/pipeline.mjs#L458). |
| Side effects, writes, reconciliation and replay | Contracted pure/read/write semantics, tool needs/provides/outcomes, actual observation checking, retries, uncertain outcome handling, stable operation identity and replay remain. Effects require an actual host adapter. Single-effect recovery requires suitable idempotency or an operation registry in that adapter. | Session-scoped claims and registered workspace mutations have limited scope. The demo does not supply the original arbitrary file/external operation example domains, their adapters, or an external operation registry. [Binding protocol](../tools/bindings.md) · [Persistence semantics](../architecture/persistence.md). |
| Policy, preferences and budgets | The control implementation is byte-identical, including the 46-option registry, request/context scoped precedence, availability and write policy, call/cost/retry/replay/depth/coverage/time limits and reporting. Host caps still intersect request preferences. Deadline handling is cooperative. | The demo applies route-specific bounds and passes its knowledge store to the session. The UI exposes reader/spelling/proof choice and some limited retries or disambiguation. It has neither a general control editor nor a general path that forwards arbitrary English operational preferences into the generated SOP invocation. [Preferences contract](../guides/preferences.md) · [Session construction](https://github.com/ml-circuits-research/nlu-demo/blob/b36c6555cf6316e6b1ff34b87493e28908c92a92/docs/agent.mjs#L190). |
| Retained search, intermediate progress and goal revision | A finite path frontier still supports `Continue.`, explicit `continueSearch` budget updates and `reviseSearch` with an explicit reason, historic request and reset frontier. A separate workspace task registry supports proposed/applied task revisions, lifecycle and support ledger. Change in task identity differs from a corrected reading. No generic continuation for every solver was part of the MVP. | Typing `Continue.` reaches the session only when the host already has an active job. The shipped graph shortest path and specialized proof are separate from `answer.progress-cnl`. The current skill pack lacks a general route to start an `answer.progress-cnl` retained job, alter its slice options or invoke `reviseSearch`. [Thinking session](../architecture/thinking-session.md) · [Task revision tools](../../tools/default/conversation.mjs#L49) · [Live dialogue controls](https://github.com/ml-circuits-research/nlu-demo/blob/b36c6555cf6316e6b1ff34b87493e28908c92a92/docs/pipeline.mjs#L281). |
| Session snapshots, journals and recovery | The dialogue/thinking snapshot exports and restores history, preferences, workspace, retained jobs and feedback. Engine checkpoints preserve planning/observation state, usage, pending operation and reconciliation. The browser IndexedDB and Node file journal modules are byte-identical. Executive intent and conversational history are persisted through separate interfaces. | The toolkit's own SOP workbench still has snapshot/restore and continue/resume controls. The published demo starts a Worker and keeps visible history in memory. Reset terminates it. Copy conversation exports transcript text and some traces. The published demo provides neither snapshot restoration nor a durable execution journal or cross-reload recovery. Its `Resume.` handling needs a suspended operation and a journal supplied by the host. [SOP workbench](../../browser/thinking-app.mjs) · [Published reset](https://github.com/ml-circuits-research/nlu-demo/blob/b36c6555cf6316e6b1ff34b87493e28908c92a92/docs/chat.mjs#L211) · [Checkpoint contract](../architecture/persistence.md). |
| Dialogue, clarification, history and memory | Original/effective requests, typed answers, explicit unresolved-choice handling, pending question revisions and suspended states remain. The session additionally accepts a validated external visible-history callback and forwards cancellation. Structured fact proposal/apply, support invalidation, retract, branch assumptions and comparisons remain registered. | The host routes short replies to active questions, exposes selected history, scoped claims and source quotes. English goes through its reader and selected skills before toolkit execution. The archive can contain visible turns outside engine history and is passed into a bounded view rather than restored into executive state. Registered branch/retraction APIs lack a general chat editor. [Dialogue contracts](../dialogue/README.md) · [Memory and replay separation](../dialogue/memory.md) · [Visible history adapter](../../lib/visible-history.mjs). |
| Intuition, feedback and bounded relevance | Original learned candidate ranking and formal verification remain; packages support compatible old models, corridor features, injected rankers, and additional graph experiments. Values are candidates until separately checked. The bounded store retriever retains query/byte/page/time budgets, continuation and provenance. The feedback recorder journals independently verified events for offline preparation. | The host can provide rankers to proof/workspace paths and uses static local search packages. Ordinary execution does not automatically invoke the relevance or feedback tool because it is registered. The live chat does not expose a general training or persistent feedback UI. [Intuition architecture](../intuition/architecture.md) · [Feedback collection](../intuition/collection.md) · [Large-store relevance](../architecture/relevance-at-scale.md) · [Ranker boundary](../../tools/default/guidance.mjs#L138). |
| Nominal facts, SQLite, source coverage, indexing and freshness | The nominal `kb.fact`/`kb.observation` codec, history of support and retraction, freshness filtering and source coverage checks remain. Native fields and typed identities are declared separately from semantic-goal roles. SQLite was factored into a common implementation plus Node and WASM adapters. Verified import, snapshot paging, canonical fact identity, remote fact-store protocol and ZIP/interchange entry points are available. | Browser SQLite and packaged factual data are used. The public lookup routes consume declared local sources with their own coverage semantics. They do not provide arbitrary user-defined domain ingestion, connector configuration, world exhaustiveness or persistence of private conversation edits. [Native facts](../guides/native-domain.md) · [Store and coverage](../architecture/storage.md) · [Knowledge-package API](../knowledge/package-schema.md). |
| Tool authoring, typed values, semantic goal and diagnostics | Catalog compilation, SOP carriers, native/bound invocation, declared extensions and runtime state/progress/report traces remain. The upstream semantic checker gained `animacy`, `gender` and constrained `inferred`. The executive accepts inferred annotations on a task while still requiring a declared capability and a root task to execute. | The frontend supplies English reading, specialized goal grounding and selected trace receipts. It does not expose arbitrary `invoke` adapters, custom operational catalog loading, the full state/progress/export surface or dynamic tool authoring. A standalone fact question works through the host's declared answer task and source route. [Tool authoring](../guides/tool-authoring.md) · [Schema reference](../reference/schemas.md) · [Diagnostics](../dialogue/diagnostics.md) · [Thinking session limits](../architecture/thinking-session.md#remaining-integration-limits). |
| Default reasoning families | All original families and names are retained, including deduction, verification, propositional operations, abduction, induction, graph, constraints, heuristic, exact math, calculation, collections, relations, intervals, combinatorics, probability, decision, history, memory, task and question management, metareasoning, retrieval, search, learning and communication. Most individual reasoning modules match byte-for-byte. | Some families have demonstrated routes, including arithmetic, statistics, graph shortest path, Horn reasoning, history, factual and proof operations. A user cannot request every registered typed operation through unrestricted conversational English. The 11 declaratively mapped tools count only one route. [Tool catalog](../default-tools/catalog-index.md) · [Reasoning contracts](../default-tools/reasoning.md) · [Live ordered grounders](https://github.com/ml-circuits-research/nlu-demo/blob/b36c6555cf6316e6b1ff34b87493e28908c92a92/docs/agent.mjs#L147). |

## Direct execution checks

These are executions of original and current modules. They used temporary data where writes were required.

| Check | Result on both implementations |
| --- | --- |
| Deployment example, run without writing report folders | Global `solved`, 2 calls and 2 effects. Reactive exhausts 40 calls. Contradictory and unreachable goals use 0 calls. A concurrent change is reconciled, with 4 calls and 3 effects. |
| Actual process crash after a non-idempotent simulated effect | First process exits 73. Recovery solves with two logical calls, one recorded effect and the original `durable_demo_operation_1` identity. |
| Local native SQLite ledger with a concurrent version change and a second invocation after reopen | Both invocations solve. Balance is 107 and exactly one transaction is recorded, with 3 calls before reopen and 2 after. |
| Retained path search, snapshot/restore, continuation and explicit revision | First slice reports progress. Restored session proves `origin → mid → end`. Revision to `mid` proves `origin → mid`, retains one revision record and preserves the first request. |

I also restored an original MVP snapshot directly into the current toolkit and continued its unfinished job to the verified path `a → b → c`. This is one compatible snapshot fixture, not a migration guarantee for snapshots with different catalogs or pending external writes.

On the pinned live Node host, asking “What is the shortest path from A to B?” without graph edges fell through to reference passage search and stopped without an answer. Its subsequent “Continue.” returned unmatched. This is an underspecified input, and it demonstrates that no retained job was started on that turn. A separate raw SOP retained-work request was stopped after more than three minutes without a visible response. It does not establish how every pasted SOP input behaves. The code shows the structural distinction: the normal live entry takes text through NLU, while the original SOP workbench submits the typed request directly.

These examples establish particular original capabilities at their current call sites. Equivalent behavior for every composition and English path requires separate evidence.

## Module map

Paths in the first column are relative to the original MVP/src/. The last column compares Git blobs. For each row the audit imported both modules and verified that every original named export appears in the current module.

<details>
<summary>Show all 74 mapping rows</summary>

| Original module | Current module | Blob comparison |
| --- | --- | --- |
| authoring.mjs | [lib/authoring.mjs](../../lib/authoring.mjs) | identical |
| calls.mjs | [lib/calls.mjs](../../lib/calls.mjs) | identical |
| checkpoint.mjs | [lib/checkpoint.mjs](../../lib/checkpoint.mjs) | identical |
| contracts.mjs | [lib/contracts.mjs](../../lib/contracts.mjs) | changed |
| controls.mjs | [lib/controls.mjs](../../lib/controls.mjs) | identical |
| deadline.mjs | [lib/deadline.mjs](../../lib/deadline.mjs) | identical |
| default-tools/catalog.mjs | [tools/default/catalog.mjs](../../tools/default/catalog.mjs) | changed |
| default-tools/conversation-workspace.mjs | [tools/default/conversation-workspace.mjs](../../tools/default/conversation-workspace.mjs) | changed |
| default-tools/conversation.mjs | [tools/default/conversation.mjs](../../tools/default/conversation.mjs) | changed |
| default-tools/guidance.mjs | [tools/default/guidance.mjs](../../tools/default/guidance.mjs) | changed |
| default-tools/index.mjs | [tools/default/index.mjs](../../tools/default/index.mjs) | identical |
| default-tools/reasoning-collections.mjs | [tools/default/reasoning-collections.mjs](../../tools/default/reasoning-collections.mjs) | identical |
| default-tools/reasoning-common.mjs | [tools/default/reasoning-common.mjs](../../tools/default/reasoning-common.mjs) | identical |
| default-tools/reasoning-csp.mjs | [tools/default/reasoning-csp.mjs](../../tools/default/reasoning-csp.mjs) | identical |
| default-tools/reasoning-decision.mjs | [tools/default/reasoning-decision.mjs](../../tools/default/reasoning-decision.mjs) | identical |
| default-tools/reasoning-graph.mjs | [tools/default/reasoning-graph.mjs](../../tools/default/reasoning-graph.mjs) | identical |
| default-tools/reasoning-induction.mjs | [tools/default/reasoning-induction.mjs](../../tools/default/reasoning-induction.mjs) | identical |
| default-tools/reasoning-logic.mjs | [tools/default/reasoning-logic.mjs](../../tools/default/reasoning-logic.mjs) | identical |
| default-tools/reasoning-math.mjs | [tools/default/reasoning-math.mjs](../../tools/default/reasoning-math.mjs) | changed |
| default-tools/reasoning.mjs | [tools/default/reasoning.mjs](../../tools/default/reasoning.mjs) | identical |
| deployment-simulation.mjs | [lib/deployment-simulation.mjs](../../lib/deployment-simulation.mjs) | identical |
| diagnostics.mjs | [lib/diagnostics.mjs](../../lib/diagnostics.mjs) | identical |
| dialogue.mjs | [lib/dialogue.mjs](../../lib/dialogue.mjs) | changed |
| engine.mjs | [lib/engine.mjs](../../lib/engine.mjs) | changed |
| execution-protocol.mjs | [lib/execution-protocol.mjs](../../lib/execution-protocol.mjs) | identical |
| fact-store-server.mjs | [knowledge/fact-store-server.mjs](../../knowledge/fact-store-server.mjs) | identical |
| fact-store-sqlite.mjs | [knowledge/fact-store-sqlite.mjs](../../knowledge/fact-store-sqlite.mjs) | changed |
| fact-store.mjs | [knowledge/fact-store.mjs](../../knowledge/fact-store.mjs) | changed |
| freshness.mjs | [lib/freshness.mjs](../../lib/freshness.mjs) | identical |
| global-planner.mjs | [lib/global-planner.mjs](../../lib/global-planner.mjs) | identical |
| goals.mjs | [lib/goals.mjs](../../lib/goals.mjs) | changed |
| inference.mjs | [lib/inference.mjs](../../lib/inference.mjs) | changed |
| input-clarification.mjs | [lib/input-clarification.mjs](../../lib/input-clarification.mjs) | identical |
| interpretation.mjs | [lib/interpretation.mjs](../../lib/interpretation.mjs) | identical |
| intuition-feedback.mjs | [lib/intuition-feedback.mjs](../../lib/intuition-feedback.mjs) | identical |
| intuition/collection.mjs | [lib/intuition/collection.mjs](../../lib/intuition/collection.mjs) | identical |
| intuition/dataset.mjs | [lib/intuition/dataset.mjs](../../lib/intuition/dataset.mjs) | identical |
| intuition/evaluation.mjs | [lib/intuition/evaluation.mjs](../../lib/intuition/evaluation.mjs) | changed |
| intuition/features.mjs | [lib/intuition/features.mjs](../../lib/intuition/features.mjs) | changed |
| intuition/index.mjs | [lib/intuition/index.mjs](../../lib/intuition/index.mjs) | changed |
| intuition/model.mjs | [lib/intuition/model.mjs](../../lib/intuition/model.mjs) | changed |
| intuition/retrieval.mjs | [lib/intuition/retrieval.mjs](../../lib/intuition/retrieval.mjs) | identical |
| journal-browser.mjs | [lib/journal-browser.mjs](../../lib/journal-browser.mjs) | identical |
| journal-node.mjs | [lib/journal-node.mjs](../../lib/journal-node.mjs) | identical |
| knowledge-node.mjs | [knowledge/knowledge-node.mjs](../../knowledge/knowledge-node.mjs) | changed |
| knowledge-package.mjs | [knowledge/knowledge-package.mjs](../../knowledge/knowledge-package.mjs) | changed |
| knowledge-simulation.mjs | [knowledge/knowledge-simulation.mjs](../../knowledge/knowledge-simulation.mjs) | changed |
| knowledge.mjs | [knowledge/knowledge.mjs](../../knowledge/knowledge.mjs) | changed |
| ledger-sqlite.mjs | [lib/ledger-sqlite.mjs](../../lib/ledger-sqlite.mjs) | identical |
| native-facts.mjs | [lib/native-facts.mjs](../../lib/native-facts.mjs) | identical |
| observations.mjs | [lib/observations.mjs](../../lib/observations.mjs) | identical |
| outcomes.mjs | [lib/outcomes.mjs](../../lib/outcomes.mjs) | identical |
| persistent-index.mjs | [lib/persistent-index.mjs](../../lib/persistent-index.mjs) | identical |
| planner.mjs | [lib/planner.mjs](../../lib/planner.mjs) | changed |
| policy.mjs | [lib/policy.mjs](../../lib/policy.mjs) | identical |
| priority-queue.mjs | [lib/priority-queue.mjs](../../lib/priority-queue.mjs) | identical |
| progress.mjs | [lib/progress.mjs](../../lib/progress.mjs) | identical |
| relevance-horn.mjs | [knowledge/relevance-horn.mjs](../../knowledge/relevance-horn.mjs) | changed |
| relevance-store.mjs | [knowledge/relevance-store.mjs](../../knowledge/relevance-store.mjs) | changed |
| reporting.mjs | [lib/reporting.mjs](../../lib/reporting.mjs) | identical |
| retrieval-frontiers.mjs | [knowledge/retrieval-frontiers.mjs](../../knowledge/retrieval-frontiers.mjs) | changed |
| search.mjs | [lib/search.mjs](../../lib/search.mjs) | identical |
| semantic-goal.mjs | [lib/semantic-goal.mjs](../../lib/semantic-goal.mjs) | changed |
| simulation.mjs | [lib/simulation.mjs](../../lib/simulation.mjs) | identical |
| sop.mjs | [lib/sop.mjs](../../lib/sop.mjs) | identical |
| state.mjs | [lib/state.mjs](../../lib/state.mjs) | identical |
| terms.mjs | [lib/terms.mjs](../../lib/terms.mjs) | identical |
| thinking-session.mjs | [lib/thinking-session.mjs](../../lib/thinking-session.mjs) | changed |
| tool-bindings-node.mjs | [tools/tool-bindings-node.mjs](../../tools/tool-bindings-node.mjs) | changed |
| tool-bindings.mjs | [tools/tool-bindings.mjs](../../tools/tool-bindings.mjs) | changed |
| transitions.mjs | [lib/transitions.mjs](../../lib/transitions.mjs) | identical |
| types.mjs | [lib/types.mjs](../../lib/types.mjs) | identical |
| values.mjs | [lib/values.mjs](../../lib/values.mjs) | changed |
| workspace-simulation.mjs | [lib/workspace-simulation.mjs](../../lib/workspace-simulation.mjs) | identical |

</details>
