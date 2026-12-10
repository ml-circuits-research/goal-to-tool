# The library's common contract

## Authoritative files

| Level | File | Consumer |
|---|---|---|
| Upstream schema of requests | [semantic-goal.sop](../../schemas/semantic-goal.sop) | Semantic-goal checker |
| Generic tool schema | [tools.sop](../../schemas/tools.sop) | `loadCatalog` |
| The 100 contracts and their types | [catalog/default/tools.sop](../../catalog/default/tools.sop) | Planner and validator |
| Link to the real functions | [bindings.sop](../../catalog/default/bindings.sop) | Generic invoker |
| CNL labels and slots | [interpretation.sop](../../catalog/default/interpretation.sop) | Conversational session |
| Queryable descriptions | [knowledge.sop](../../catalog/default/knowledge.sop) | Query and capability inventory |
| Manifest schema | [schema.sop](../../catalog/default/schema.sop) | Metadata and report validation |

`scripts/build-default-catalog.mjs` generates these artifacts from the implemented definitions. Each definition contains name, family, arguments, result semantics, limits, example, and implementation. Adding a tool requires such a definition or an equivalent native contract; it does not require modifying the planner algorithm.

## Types alone do not establish semantics

A record type describes the shape of the arguments. The precondition and postcondition describe the utility of the operation. For example, the Horn explanation requires the complete observation `logic.horn.forward`, for exactly the same problem. The planner links the result in `evidence_deduction`. The implementation actually extracts from that result only the ancestors of the requested conclusion.

The relevant fragment from the generated catalog is:

```sop
@need kb.pattern concept="cognition-result" tool="logic.horn.forward" input=?input usable=true complete=true status="ok" value=?evidence_deduction
```

In the full catalog, this pattern is linked via `tool.need` to the explanation tool, and the variable has a declared `tool.param`. There is no textual matching between the English descriptions of the two functions.

The 100 tools operate on finite data: cognitive results, proofs, hypotheses, frontiers, and the explicit state of the discussion. A business tool can instead expose native domain facts, such as an existing file or an accepted operation, using the same general schemas.

## Cognitive observation schema

`cognition-result` is a `fact.spec` with `mode="receipt"`. The fields are:

| Field | Type | Meaning |
|---|---|---|
| `tool` | string | The operation executed |
| `input` | Record | The actual arguments, as part of the identity of the usable result |
| `status` | enum | `ok`, `partial`, `invalid`, `not-found` |
| `complete` | boolean | The declared operation has been completed; true only for `ok` |
| `usable` | boolean | Can feed a compatible consumer; true for `ok` and `partial` |
| `epistemic` | enum | `entailed`, `hypothesis`, `candidate`, `observed`, `summary` |
| `value` | Record | The algorithm's internal typed result |
| `evidence` | Records | Evidence, witnesses, or explicit provenance |
| `summary` | string | English CNL proposition produced from the result |

For example, `logic.abduction.minimal` may have `status="ok"`, `complete=true`, `epistemic="hypothesis"`. It computed the minimal explanations from the declared universe; it did not establish which explanation occurred in the world. `guidance.frontier-step` may have `status="partial"`, `complete=false`, with a frontier containing already verified paths.

`not-found` does not satisfy the standard goal that requires a complete result. Some tools instead return a complete result with a false boolean property — for example, checking an invalid certificate. The verification operation completed, and its result is negative. The tool-specific fields are described in [reasoning](reasoning.md).

## Link to the request

For each tool name, the generator produces a `goal.intent` and a `goal.want` for a cognitive observation with the same `tool`, the same `input`, `status="ok"`, and `complete=true`. The request's `theme` is the literal transport of the problem. A more abstract request is linked through a domain intent and its postconditions; the application vocabulary does not need to use the function name.

References in `semantic-goal.query` can resolve missing data from the catalog's normal facts. For `cognition-result`, the projections are `name→tool`, `topic→input`, `theme→value`, `property→status`, `manner→summary`. The request and all composed values use SOP value transport from [value guide](../guides/structured-values.md).

## Dependencies and reuse

A consumer with a strict dependency requires `complete=true`. A consumer that can use partial progress declares `allowPartial`; the generator removes that condition from the requirement and keeps `usable=true`. The progress renderer is such a consumer.

Conversational results also depend on the fact `conversation-revision`. Any successful workspace modification produces the new revision and invalidates the receipts of conversational reads. An identical read after correction is thus an operation justified by a different state, not a reuse of the old answer. [Test of this sequence](../../tests/v7-guidance.test.mjs) executes inspect → retract → reinspect → trace the support.

The library does not turn prose from `semantics` into axioms. The `cognitive-capability` facts allow finding and explaining the inventory. Operational semantics remain in the contract, in the implementation, and in the verifier. For domain knowledge, use [the schemas and import procedure](../knowledge/README.md).

## Validator limitations

`Record` is an open transport type. Each input declares the required fields and base types. Invariants such as node uniqueness, CSP domain consistency, weight sums, or formula validity are verified by the concrete implementation. An additional field does not automatically receive a meaning. A new adapter must declare and test what it accepts and what it rejects.

A package can use closed native types, bounded lists, and refinements if it needs stricter rejection before the call. There is no promise of complete static verification of arbitrary code; there are type boundaries, validated observations, and executed semantic tests.
