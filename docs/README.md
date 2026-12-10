# Symbolic semantic-goal engine

For the refactored library, start with the [package entry points](../README.md), the [third-generation intuition experiment](intuition/experiment-v3.md), or the [static chat field guide](https://github.com/ml-circuits-research/nlu-demo/blob/main/docs/guide.html). The versioned sections below preserve the engineering history and measurements from the original implementation. Archived test logs retain the scenario titles used at the time.

The ES module library turns a semantic goal into a plan and a tool-call circuit, records the observation, updates the session and replans. A symbolic planner controls the loop. Inputs, catalogs, rules, preferences, observations, checkpoints, and the external store protocol are expressed in SOP. The upstream semantic-goal schema is kept unmodified.

For immediate use, read the [chat demo guide](guides/chat-demo.md), then the [v8 review](review/version-8.md).

Version 3 implements freshness and exhaustiveness, global planning with conflicting effects, resume after restart, and indexed external knowledge. The examples and tests distinguish actual simulator changes from what the agent has confirmed.

Version 4 hardens the critical path, introduces best-first backward search, A* with persistent states, SOP nominal facts, and a real transactional SQLite adapter. Its measurements are historical and have explicit limits.

Version 5 adds the executable knowledge procedure: SOP/CSV packages, explicit mappings, per-fact provenance, preview, and content- and snapshot-conditional atomic import, query checks, and composition demonstrations. It adds examination budgets and deadline/cancellation at the adapter boundary.

Version 6 adds the conversational session, bounded reinterpretation search, English CNL questions, concrete diagnostics, and bindings for existing functions/commands. It fixes local type checking, operation identity, the lexical distinction `asked`, and context invalidation after execution.

## New in version 8: tolerant dialogue and demo verification

V8 hardens the conversational path: it requests missing or mistyped fields before the call, accepts `semantic-goal.answer` responses, handles concept errors and omissions successively, preserves context and clarifications after restart, and correctly reports budget, progress, and suspended effects. The default catalog remains at 100 tools. It does not change the neural model or the upstream schema.

**Start with the [chat demo guide](guides/chat-demo.md) and the [v8 review](review/version-8.md).** The guide separates the implemented tolerance from cases that require better semantic translation or domain knowledge. The 20 scenarios in `chat-fluency-demo` preserve requests, questions, and SOP executions.

## Retained from version 7

The default library has **100 implemented tools**, verified through 131 real calls. It adds logic, abduction, induction, calculations, graphs, constraints, conversation introspection, and search guidance. The session can preserve a frontier between responses and after restart. The `intuition-relevance` model is trained on CPU, evaluated against baselines, and used in demonstrations; the complete results and conclusion limits are documented.

Start with the [library of 100 tools](default-tools/README.md), the [v7 review](review/version-7.md), the [relevance model](intuition/README.md), and the [measurements on one million facts](review/performance-v7.md). The version history above describes the mechanisms retained from previous iterations.

## Getting started

Version 8 verified with Node 24.22.3, Linux x64 (`node:sqlite` available). No package installation is required. V4 had been measured separately with Node 22.16.0; the version numbers do not represent a comparative benchmark on the same platform.

```sh
node --test tests/*.test.mjs
node scripts/chat-fluency-demo.mjs
node scripts/default-tools-demo.mjs
node scripts/thinking-demo.mjs
node scripts/intuition-evaluate.mjs
node scripts/tool-bindings-demo.mjs
node scripts/dialogue-demo.mjs
node scripts/dialogue-history-demo.mjs
node scripts/precedence-demo.mjs
node scripts/availability-demo.mjs
node scripts/serve.mjs
```

For the v8 library and progress between turns, open **`http://127.0.0.1:8080/browser/thinking.html`**. For the v6 conversation and clarification examples, open **`http://127.0.0.1:8080/browser/dialogue.html`**. You can modify the request and the SOP context, inspect the CNL question, choose an interpretation, and see the real calls, the original, the effective circuit, and the history. The six presets use the same session API and the same engine; loading a preset opens a new conversation.

The previous demo remains at `http://127.0.0.1:8080/browser/index.html`. The interface runs the same core as Node and has 38 scenarios. The default scenario shows database migration before service startup. SQLite and the on-disk journal run in Node; the browser has an HTTP client for the store and an IndexedDB adapter for the journal. These adapters are explicitly provided by the host.

## Recommended reading order

| Question | Document |
|---|---|
| How do I start the chat demo and what tolerance does it have? | [Chat integration](guides/chat-demo.md) |
| What has been implemented and hardened in the latest review? | [Review v8](review/version-8.md) |
| What are the 100 capabilities and their contracts? | [Default catalog](default-tools/README.md) |
| How does it preserve progress between turns? | [Thinking session](architecture/thinking-session.md) |
| What heuristics and budgets are implemented? | [Solving guidance](default-tools/guidance.md) |
| What research informed the design? | [Problem solving and metacognition](research/human-problem-solving.md) |
| How is the neural model trained and validated? | [Intuition-relevance](intuition/README.md) |
| How do I collect data and retrain offline? | [Collection procedure](intuition/collection.md) and [skill](../skills/sop-train-intuition/SKILL.md) |
| How do I retrieve a relevant batch from a large store? | [External retriever](architecture/relevance-at-scale.md) |
| What latencies were measured on CPU? | [Performance v7](review/performance-v7.md) |
| How does it handle discussion and imperfect requests? | [Session and reinterpretations](dialogue/README.md) |
| How does it find results and requests in the discussion history? | [Tools for conversation history](dialogue/history-tools.md) |
| How does it explain blockers and progress? | [Evidence-based diagnostics](dialogue/diagnostics.md) |
| How do I integrate an existing function or command? | [Authoring procedure](tools/authoring.md) and [bindings](tools/bindings.md) |
| Is there a new example described independently? | [Precedent problem](tools/precedence.md) |
| How does a coding agent integrate code and data in a new domain? | [Interval availability, import, and composition](knowledge/availability/README.md) |
| How do I add usable knowledge? | [Procedure, schemas, and the example](knowledge/README.md) |
| How do I instruct a coding agent? | [Skill SOP Knowledge Authoring](../skills/sop-add-knowledge/SKILL.md) |
| How do I handle imports, timeouts, and resumptions? | [Operations](operations/README.md) |
| How do I design domain facts and concise contracts? | [Guide v4](guides/native-domain.md) |
| How do goal, knowledge, and tools connect? | [The model](architecture/model.md) |
| How do I describe a tool and its semantics? | [Tool guide](guides/tool-authoring.md) |
| How do I control behavior through requests? | [Semantic-goal preferences](guides/preferences.md) |
| How do I request recent data or an exhaustive search? | [Freshness and exhaustiveness](guides/freshness-and-coverage.md) |
| How do I resolve mutually invalidating goals? | [Global planning](architecture/global-planning.md) |
| What happens after process shutdown? | [Persistence and resumption](architecture/persistence.md) |
| How do I select and load knowledge from a large base? | [Indexes, SQLite, and incremental inference](architecture/storage.md) |
| How do I track proximity to the goal? | [Obligations and evidence](architecture/progress.md) |
| What algorithms does the loop run? | [The algorithm](architecture/loop.md) |
| What schemas must be respected? | [Reference](reference/schemas.md) |
| What was verified? | [Verification report](review/verification.md) |

## Catalogs and executions

- [Dialog and contexts](../examples/dialogue/catalog.sop): ambiguous requests, concept errors, missing values, corrections, and English questions.
- [Conversation history](../examples/dialogue-history/catalog.sop): old results retrieved via tools, inspection of requests, and the distinction between accepted and rejected observations.
- [Common functions and CLI](../examples/tool-bindings/bindings.sop): three real calls, designed into SOP observations.
- [Precedence and CNL response](../examples/precedence/catalog.sop): topological ordering, cycles, and invalid references, through the same bindings.
- [Availability over intervals](../examples/availability/catalog.sop): normalization, selection of the first sufficient interval, and CNL response; [the data package](../examples/availability/manifest.sop) demonstrates the same composition after the verified import.

- [Files and commands](../catalog/tools.sop): 20 scenarios, with calculations, transformations, conflicts, and reconciliation.
- [Workspace and subscriptions](../examples/workspace/catalog.sop): 5 scenarios with auxiliary rules and API state.
- [Deployment](../examples/global/catalog.sop): 5 comparisons between global planning, reactive, contradiction, and environment change.
- [Inventory](../examples/knowledge/catalog.sop): 8 scenarios for freshness, pagination, exhaustiveness, and protocol errors.
- [Structured configurations](../examples/structured/catalog.sop): valid and invalid input, with records, lists, and type constraints.
- [Restart](../examples/restart/catalog.sop): process closed after a non-idempotent effect, then reconciliation in a new process.
- [Maintenance knowledge](../examples/knowledge-authoring/manifest.sop): different sources, explicit conversions, rules, and tool composition with a verified import.
- [Scaling](../runs/scaling/benchmark.sop): measurements on 50.000 facts.

The [control-options.sop](../catalog/control-options.sop) registry is generated from the implemented preference definitions. The other schemas are in `schemas/`; the code in `src/`; documentation exclusively in `docs/`.

## Evidence regeneration

```sh
node scripts/build-default-catalog.mjs
node scripts/default-tools-demo.mjs
node scripts/thinking-demo.mjs
node scripts/intuition-evaluate.mjs
node scripts/intuition-collect-demo.mjs
node scripts/tool-bindings-demo.mjs
node scripts/dialogue-demo.mjs
node scripts/dialogue-history-demo.mjs
node scripts/precedence-demo.mjs
node scripts/availability-demo.mjs
node scripts/demo.mjs
node scripts/workspace-demo.mjs
node scripts/knowledge-demo.mjs
node examples/global/run.mjs --write
node examples/knowledge/run.mjs
node examples/structured/run.mjs --write
node examples/structured/run.mjs --invalid --write
node examples/restart/run.mjs --write
node scripts/storage-benchmark.mjs
node scripts/build-schemas.mjs
node scripts/build-control-options.mjs
node scripts/verify-package.mjs
```

Operations in the demonstration domains run on simulated worlds with state. The restart test uses real processes and persistent files; the SQLite tests use a real database and verify the HTTP protocol. Integration of an external business service is done through its adapter, per the tools guide.
