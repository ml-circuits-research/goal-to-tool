# Review and consolidation: version 2

This is the consolidation history for version 2. Version 3 implemented the four proposed extensions. The [v3 review](version-3.md) and the [verification report](verification.md) describe the resulting system.

The review verified the code and contracts through cases that could violate the described properties. Six errors in the original mechanism and one issue with normalization of structured values were corrected. The extensions are accompanied by tests and runnable examples; the final verification report is in [verification.md](verification.md).

## 1. Confirmed errors and corrections

| Issue | Effect observed before the correction | Consolidated behavior |
|---|---|---|
| Task dependency reevaluated as permanent state | "Create the temp file, then delete it" alternated between creation and deletion until budget. | A satisfied dependency is closed once per run. The main goal is reevaluated in the current state. |
| Retry tied to the entire memory fingerprint | Each error with a different ID could prolong retries. | The limit is per concrete action and run; exhaustion remains recorded. |
| Optional variable absent in an invalidation | An unbound selector could invalidate all facts compatible with the rest of the pattern. | Inputs used semantically or in `argv` require a mandatory or default value; invalidations are verified as deterministic before the call. |
| Two contradictory states in the same response | The last record won by text order. | The batch is rejected atomically, preserving the previous knowledge. |
| Omitted dependency between future ports | A consumer could be marked ready although the argument came from a future call. | Edges include producers of values as well; the decoder verifies dependencies, cycles, and port types. |
| Scalar output bound differently in two facts | Two mandatory observations could yield incompatible values for the same variable. | `scope="call"` outputs are unified across the entire response. `scope="row"` permits distinct values between records when explicitly declared. |
| Special native objects converted to empty record | `Map`, `Set`, `Date`, or class instances could lose data before validation. | Only scalars, lists, and simple records are accepted at the value boundary; special objects are rejected before copying. |

The first six have regressions in [review-regressions.test.mjs](../../tests/review-regressions.test.mjs), [calls.test.mjs](../../tests/calls.test.mjs), and [general-engine.test.mjs](../../tests/general-engine.test.mjs). The structured data boundary is verified in [typed-values.test.mjs](../../tests/typed-values.test.mjs).

## 2. Extensions that increase generality

**Structured types and values.** Parameters, results, and facts can contain records and lists, including empty collections, null values, and nested structures. There are nominal types, enumerations, ranges, and unions. The value circuit remains semantic-goal valid. Literal keys such as `$ref` or `$var` are not interpreted as internal instructions.

**Explicit local variables.** A name used for binding preconditions is declared via `tool.local`, with a type. Inputs, results, and local variables have distinct responsibilities. Type compatibility is checked and accounts for alternative results and the output domain.

**Real auxiliary rules.** In the initial version, `derived` meant retaining the supports of a result, without a rules engine. Now rules are used in plan regression and in inference over confirmed knowledge. Conclusions have identifiable premises and are retracted after the supports are invalidated.

**Declarative policies.** The admissibility of a tool is separate from its cost and from the truth of the preconditions. There can be conditional prohibitions and penalties. Information acquisition via query is implicitly limited to pure or read-only operations.

**Justification traces.** Each evaluation retains the obligations, the bound values, the candidate rule or tool, and the supporting facts. The trace can show why an apparently indirect call is necessary for the goal. These traces are generated from the structures actually used by the engine.

**Memory and repetition.** Candidate matching is indexed by concept. Attempted calls are correlated with the declared part of memory that can influence them. Unrelated diagnostic information does not justify retrying the same action.

## 3. Generality evidence beyond files

The standalone [workspace](../../examples/workspace/catalog.sop) catalog combines a mutable API with an ownership and subscription rule. Executions verify activation, an already satisfied goal, lack of eligibility, concurrent ownership change, and reconciliation of an uncertain activation. Normal activation uses three calls.

[The structured example](../../examples/structured/catalog.sop) passes a nested configuration between two tools. One tool normalizes the list of modules, and the second applies the result. Adapters receive native records; results come back as semantic-goal circuits. A configuration that violates the declared type is rejected before any call.

These domains use the same planner, controller, observation mechanism, and call decoder. The domain name and the scenario name do not select branches in the core.

## 4. What was corrected in the documentation

The initial documentation described the core mechanics, but the reader had to reconstruct the relationship between goal and call themselves. A complete guide to tool semantics, the distinction between rules and derived results, and evidence of progress were missing.

The consolidated documentation separates [the model](../architecture/model.md), [the integration guide](../guides/tool-authoring.md), [the schema reference](../reference/schemas.md), [the algorithm](../architecture/loop.md), [progress](../architecture/progress.md), and [the annotated execution](../examples/workspace.md). The guides point to complete catalogs and actual results.

The semantic limits are also made explicit: the uniqueness of a query is among known values, a state goal can already be satisfied, cost does not guarantee a globally optimal policy, and a contract does not prove the correctness of the tool's external implementation. These limits are relevant for integration and for interpreting `solved`.

## 5. Extensions proposed at that time and implemented in version 3

At the close of version 2, the following extensions had concrete boundaries:

1. **Persistence and restart recovery:** durable storage of the goal, knowledge, versions, and operation identities.
2. **Freshness and exhaustiveness:** contracts that require an observation from a given generation and evidence that a search traversed the entire relevant source.
3. **Conjunctive planning with conflicting effects:** verification and global search for objectives that can mutually invalidate each other; the current profile handles ordered obligations and replans.
4. **Scaling:** indexes on roles and keys, an external store, and incremental inference. Indexing by concept is not a capacity demonstration for millions of wires.

Version 3 implements these four directions, with dedicated schemas, preferences, and regressions. The formulation above records the boundary of version 2 and the reason for the extension; it does not describe the boundary of the current package.
