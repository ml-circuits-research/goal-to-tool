# Default 100 tool library

The library is implemented in the ES [modules](../../tools/default/index.mjs) and described by SOP contracts compiled into the [catalog/default](../../catalog/default/tools.sop). All 100 implementations are called through the same `runAgent`. [The effective demo](../../runs/default-tools/summary.sop) has 100 successful results and 131 calls, because some goals require two or three tools.

## Getting started

```sh
node scripts/build-default-catalog.mjs
node scripts/default-tools-demo.mjs
node --test tests/v7-*.test.mjs
node scripts/serve.mjs
```

Open `http://127.0.0.1:8080/browser/thinking.html`. The initial example searches for a path with a single expansion per turn. `Continue.` keeps the frontier. You can select another tool, modify the SOP request, query a previous turn, and export/restore the entire session.

A selected example from the catalog provides declared data for that tool. The history in the browser is the current conversation; the questions and operations of an example from the isolated tests are not fabricated in that conversation. The review tools require the identifiers and revisions that actually exist.

## What it contains

| Group | Number | Contributions |
|---|---:|---|
| Horn and propositional logic | 12 | Closure, explanation, verification, models, counterexamples, unit propagation |
| Abduction and induction | 10 | Possible explanations, minimality, discrimination, conjunctive learning, sequence models |
| Graphs | 10 | Paths, components, topological order, articulation points, spanning tree, verification |
| Finite constraints | 6 | Normalization, AC-3, MRV, search, all-different, assignment checking |
| Arithmetic and calculations | 8 | Exact rationals, Euclid, congruences, equations, polynomials, statistics, units |
| Sets, relations, intervals, matching | 7 | Set operations, transitive closure, intersections, first window, coupling |
| Probability and decision | 7 | Bayes, entropy, utility, Pareto, minimax, information gain, set cover |
| History | 10 | Original/effective requests, questions, answers, accepted results, provenance |
| Conversational memory | 10 | Facts, conflicts, support, proposals, corrections, retraction, hypothetical branches |
| Tasks and questions | 10 | Inspection, review, suspend, resume, progress, typed answers |
| Resolution guidance, relevance, and NLC | 10 | Obligations, priorities, frontier, strategies, trained model, verified feedback, intermediate response |

The complete list, with the semantics of each operation, is in [the index of the 100 tools](catalog-index.md). The implementation of the algorithms and their limits are in [reasoning](reasoning.md), and the conversational operations in [conversation](conversation.md).

## Three distinct things

1. **The schema** defines what a contract can declare: types, facts, parameters, preconditions, results, and outcomes.
2. **A tool description** instantiates the schema: which algorithm is called, what arguments it receives, what results it confirms, and what intermediate result it consumes.
3. **The call circuit** is produced for the current request: tool, actual arguments, operation identity, dependencies, and evidence.

[Contracts and the common schema](contracts.md) explain each level. [The catalog](../../catalog/default/tools.sop), [bindings](../../catalog/default/bindings.sop), [descriptive knowledge](../../catalog/default/knowledge.sop), and [the manifest](../../catalog/default/manifest.sop) are separate. The English description helps the human and the coding agent. The engine executes the relations `tool.need`, `tool.provide`, `tool.observe`, and `goal.want`; it does not interpret prose as rules.

## The first complete request

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$problem
@problem semantic-goal.info concept="value-record" quantity=2 theme=$a theme=$b
@a semantic-goal.info concept="value-field" property="a" theme=84
@b semantic-goal.info concept="value-field" property="b" theme=30
```

`value-record` and `value-field` are the existing literal transport, in the unmodified semantic-goal schema. This does not add grammatical roles and does not hide a JSON document. Decoding produces the native arguments only at the implementation boundary. The type `Input_math_integer_gcd` verifies the fields, the algorithm computes the result, and the binding projects the observation into SOP. The request, the call, and the actual observation are in the corresponding subdirectory of [runs/default-tools](../../runs/default-tools/verification.sop).

## How composition arises

A request for `logic.horn.explain` requires a complete result from this tool. The contract declares that the explanation consumes a Horn closure, and the closure consumes a normalized problem. The planner backtracks the two obligations and emits three calls. Each implementation receives the observed value of the predecessor through the declared port. No prerecorded response is executed for the example name.

In the same way, `csp.solve` composes normalization, AC-3 propagation, and search; `decision.expected-utility` consumes the Bayes update; `memory.trace-support` consumes fact inspection. The dependencies are verified in [the catalog tests](../../tests/v7-catalog.test.mjs).

For dependencies that use transformed data, multiple sources, or domain identities, the native SOP contracts remain available. The library's convenience compiler sends the same original input to the declared providers; this is an explicit rule of the interface, not an automatic inference about any function.

## Budgets and intermediate responses

`guidance.frontier-step` executes a tranche and returns the frontier. `answer.progress-cnl` can consume this partial observation. The session keeps the problem state separate: if the text was produced but the path was not verified, the outer response is `progress`, with `goalEstablished=false`.

See [loop guidance](guidance.md) and [the reasoning session](../architecture/thinking-session.md). Other algorithms declare their own budget `maxWork`; a partial result from them does not automatically imply the existence of a continuation. The contract of each algorithm states whether the state can be resumed.

## Relevance and extension

[Intuition-relevance](../intuition/README.md) is effectively trained and used in demonstrations. Its score orders already retrieved candidates. [The external retriever](../architecture/relevance-at-scale.md) manages indexes, pages, identities, snapshots, and budgets. An independent verifier establishes the conclusion.

For an application, keep the default library unchanged and register your own definitions or contracts alongside it. [The extension guide](extending.md) and the skills in [skills](../../skills/sop-add-knowledge/SKILL.md) specify how to choose the tool, the knowledge, and the required training data.
