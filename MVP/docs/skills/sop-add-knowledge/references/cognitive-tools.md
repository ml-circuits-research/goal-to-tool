# Add reasoning and conversation capabilities

## Diagnose the missing contribution

Read an actual request, the active obligations, selected calls, accepted observations and the diagnostic circuit. State the exact missing fact or work product. Choose the smallest reusable change:

| Observed gap | Appropriate artifact |
|---|---|
| Canonical fact exists but no query can retrieve it | Fact keys, role projections, indexed selectors |
| Two sources represent the same value differently | Explicit tested normalization or identity map |
| Existing tools compose but planner cannot see the relation | `tool.need`, `tool.provide`, `goal.want`, or a domain rule |
| Missing finite algorithm | New implementation, typed contract, independent checker |
| Valid search stops at its budget | Continuation data, progress report and explicit resume |
| Relevant premises fall outside the candidate pool | New indexed selectors and retrieval evaluation |
| Retrieved premises are poorly ordered | Offline relevance training with verified labels |
| The user's concept or entity is ambiguous | CNL question or a declared equivalent alias |

Do not add an LLM call to the executive to conceal missing semantics. A coding agent may analyze source code and author reusable contracts offline. Preserve the original request when proposing a reinterpretation.

## Use the existing contract compiler

The v7 descriptor API is authoritative in `src/default-tools/catalog.mjs`. A definition has a unique `name`, `family`, `description`, `inputFields`, optional `dependencies`, `run`, `sample`, `semantics`, `limits`, and `kind`. The returned envelope has `status`, `complete`, `epistemic`, `value`, `evidence`, and `summary`.

Use the real `buildToolCatalog` and `registerToolDefinitions` exports. The result is ordinary `tool.*`, `binding.*`, `fact.*`, `goal.*` and interpretation SOP; do not introduce another public serialization. `cognitiveRequest` emits a valid semantic-goal circuit with literal value carriers. Decode internal plain JavaScript objects only at the implementation boundary.

Dependencies in this compiler receive the same original input. Confirmed prerequisite values arrive in `context.evidence[dependency.as]`. A consumer must inspect and use its declared prerequisite; an unused edge merely inflates a demonstration. For arbitrary argument joins, domain identities, physical effects or different input transformations, author the existing native SOP contract/binding instead of forcing that interface into this convenience compiler.

Append an application extension to the host's definitions. Keep `defaultTools` unchanged. Generate the extension's SOP assets and validate every binding before invoking it. Use `createThinkingSession({definitions,compiled,...})` only if those parameters exist in the current version; otherwise compose `createDialogue` and the registered invoker directly.

## Specify evidence and completion

`complete` is true only for status `ok`. It means that the declared operation completed; it does not make a hypothesis true. A decision tool can return an `ok` candidate. A proof tool needs a checkable derivation. A summary can complete while the problem it describes remains unsolved. Record that distinction explicitly in `value`, such as `goalEstablished=false`.

Use `entailed` only relative to explicit premises and the documented fragment. Abduction and induction return hypotheses; learned ranking returns candidates. A missing proof under a budget is unknown. An exhaustive finite model check can establish a counterexample or a restricted impossibility claim, with its scope and work limit retained.

Keep explicit negative literals, unknown values, units, constraints and source times through every adapter. In the delivered v7 example, canonical stored Horn premises preserve `sign`; `goal.known` is an indexing hint, not permission to invent assertion evidence. Recheck a proof against the original canonical candidates, independently of the ranker and mapper.

## Respect state and operation identities

Conversation reads depend on workspace revision. Writes require the exact revision, preserve prior values and invalidate derived support/read receipts. Use the actual workspace mutation API, never edit private arrays. Historical task circuits are data until a new request explicitly selects one for execution.

An operation ID is meaningful only if the host implements replay and reconciliation. Document external uncertainty and cancellation separately. Retrying a timed-out write cannot assume that no effect occurred.

## Demonstrate an extension

Use at least one unseen input, one composition through real `runAgent`, a meaningful failure, and an independent correctness check. For example, compare a numerical result against an independently computed mathematical value, or verify a returned path against source edges. Tests should fail when the implementation ignores a required parameter, changes polarity, reuses a stale revision, or promotes a partial result to completion.

Store requests, compiled call circuits, accepted observations and a concise verification report in SOP. Put the source semantics, invariants, supported fragment, commands and extension procedure under `docs/`. Do not alter a held-out dataset, weaken a checker, or tune on test outcomes merely to improve the report.
