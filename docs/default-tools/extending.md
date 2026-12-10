# How to extend the library for an application

## Start from the required contribution

A coding agent receives the tool's code, its documentation, a semantic-goal request, and the observation that would prove the request fulfilled. It checks whether a data source, a mapping, a rule, an algorithm, or just the declarative link between two existing capabilities is missing. It is not necessary to create yet another tool if the result can be obtained by composing the existing ones.

The [authoring guide](../tools/authoring.md) describes the procedure for functions and commands. The [SOP Knowledge Authoring skill](../../skills/sop-add-knowledge/SKILL.md) adds the v7 procedure. An independent test starts with the [weighted mean function](../../examples/learning-extension/weighted-mean.mjs) and its documentation and uses the existing planner and all 100 default definitions.

## Contract, implementation, knowledge

The contract specifies arguments, units, mutation, outcomes, limits, cancellation, operation identity, and observable results. The implementation is the actual function or an adapter for the protocol. Auxiliary knowledge specifies how parameters are obtained, which concepts are equivalent, which rules apply, and which observations remain valid after a change.

For finite cognitive operations, the descriptor in `src/default-tools/catalog.mjs` is a convenient path: the generator produces the SOP contracts and bindings. For tools with physical effects or arguments obtained through joins, native contracts provide full control. Both paths reach the same executive.

The extension is registered in the host alongside `defaultTools`; no new branch is inserted in `engine.mjs` under the capability name. The default catalog remains exactly 100. Contract preparation and validation can be done once; each execution receives an isolated instance of the mappings and policies.

## What symbolic knowledge do you add

| Need | SOP form |
|---|---|
| Identity of an object and its fields | `fact.spec`, `fact.slot`, `fact.key` |
| Link to the roles of a query | `query.role`, `query.binding` |
| Result required by a task concept | `goal.intent`, `goal.want`, `kb.pattern` |
| Conditions derivable from facts | `rule.spec`, `rule.when`, `rule.then`, guards |
| An input obtained from another tool | `tool.need` and `tool.provide` |
| Confirmed state after the call | `tool.outcome`, `tool.observe`, invalidations |
| Provenance, license, and source conversions | `knowledge.source`, mappings, and the package manifest |
| Cost or admissibility of an operation | `policy.*` and semantic-goal preferences |
| A justified reinterpretation | Metadata `interpretation.*` and labels `cnl.*` |

Describe the source semantics exactly. Preserve negation and unknown, keys, units, and observation time. [The Horn adaptor](../../knowledge/relevance-horn.mjs) shows a verified mapping from canonical facts into candidates, then into solver input. `sign` is not lost; a retrieval hint from `goal.known` is not turned into a proven premise.

## What data you learn

First measure whether the useful premise enters the pool. If not, fix selectors/indexes. If it enters but is eliminated by top-k, prepare ranking data. Preserve the goal, candidates and their versions, selection, budget, proof, verifier, and actual cost. A user-desired outcome is not a ground truth label; a verified outcome can provide positive support.

[The training skill](../../skills/sop-train-intuition/SKILL.md), [the collection](../intuition/collection.md), and [external sources](../intuition/sources.md) describe group splitting, negatives, unknown data, offline fitting, and promotion. The coding agent can write a source parser or a verifier for a new formalism. Each such change requires independent examples and a new semantic version before producing labels for learning.

## How you prove the extension is useful

Test a new input, at least one engine-composed case, one negative case, and one independently observable effect. For the solver, check the witness. For a stateful tool, check the mutation and resumption. For retrieval, check identity and coverage under budget. For an inductive result, look for counterexamples and keep hypothesis status.

Keep the request, call trace, accepted observation, and report in the SOP. Document the exact resolved fragment, sources, and limits in `docs/`. A new capability is accepted when these artifacts confirm the contract semantics, not merely when the parser accepts the schema.
