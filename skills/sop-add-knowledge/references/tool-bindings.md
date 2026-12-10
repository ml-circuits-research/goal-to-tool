# Source code to a usable SOP tool

## Establish the semantic boundary

1. Locate the source, API documentation, and existing tests. Record the exact callable and its input/output shape.
2. Determine what a normal return proves. Identify failure codes, exception categories, null versus missing, units, side effects, and concurrency/version rules.
3. Write the observable completion condition for the user's semantic-goal task. Reuse canonical fact concepts with matching identities and units.
4. Decide which requirements are facts, derivation rules, tool preconditions, operational preferences, and host restrictions. Keep those meanings distinct.

Use project code as the API authority: `lib/contracts.mjs`, `lib/tool-bindings.mjs`, `lib/tool-bindings-node.mjs`, `lib/goals.mjs`, and `lib/controls.mjs`. Read the current generated schemas before writing fields. Do not assume that every ordinary parameter has a semantic meaning the planner can infer.

## Author the contract and binding

Define `fact.spec`, `fact.slot`, and `fact.key` before the producers and consumers. Define the requested final condition with `goal.intent` and `goal.want`. Variables in the goal pattern name semantic-goal task roles; variables in the tool contract connect parameters, preconditions and returned values.

Use `tool.param` for external arguments, `tool.local` for joined precondition witnesses, and `tool.output` for values learned from a result. Declare the needs and possible provided facts separately from outcome observations and invalidations. A `tool.provide` is a planning possibility, not an observed fact.

Use `binding.spec` to identify a host-registered target and select `function`, `command`, or `adapter` transport. Use `binding.arg` for positional inputs or the parameter record; use explicit operation and signal arguments where the ordinary API accepts them. For commands, declare the actual argument vector with `tool.argv`; do not construct a shell command string.

Select outcomes with `binding.outcome`. Project records with `binding.fact` and `binding.field`, using explicit result paths and canonical field names. Ordinary return values need not know SOP. A classified code must support the declared effect. Never classify all thrown errors as no effect. An unknown write outcome remains uncertain.

The generic binder supports finite native records/lists/scalars, own-property paths, optional fields, row expansion and a few explicit scalar codecs. It does not extract meaning from text, perform arbitrary expressions, import modules named by untrusted facts, or understand special classes/streams. Use a registered adapter for additional normalization or protocols. Null or composite catalog defaults are not supported by the current scalar `tool.param default` field: pass an explicit value carrier or normalize at the registered adapter boundary.

Load the catalog and bindings, call `inspectToolBindings`, and register actual functions/commands in the host. The invoker's immutable `availability` lets the engine exclude unavailable tools. Its `catalogSource` must match the catalog used for execution. Validate before invoking a mutating function.

## Make outputs compose reliably

Connect tools through facts about the same canonical objects. If a calculation depends on a file body, configuration, version, or amount, include that input identity/version in the reusable result's semantic key or declare invalidation. Otherwise an old output can satisfy an unrelated new computation.

Map semantic-goal query and info roles to nominal fields with `query.role`. Declare `query.binding` when a query has no explicit asked role. The atom `asked` denotes a hole; the string `"asked"` denotes literal content. Some upstream roles, such as `property`, do not admit the atom. Use a declared default return binding or an atom-capable projected role; do not silently reinterpret a quoted string.

Use `emitSemantic(wires, {sourceText})` for a rewrite of an existing request so quoted content retains its lexical meaning. Lower newly inserted literal values through `createValueWriter` rather than relying on reserved token spellings.

## Add conversation semantics when requested

Declare labels with `cnl.intent`, `cnl.role`, and `cnl.concept`. Declare plausible argument sources with `interpretation.slot`; a source is not permission to choose between multiple entities silently. Declare `interpretation.alias` with `equivalent=true` only for a justified meaning-preserving equivalence. Spelling similarity proposes a candidate; it is not evidence of equivalence.

Use `dialogue.memory` only where an observed state may be reused across turns. Historical tasks are never resubmitted automatically. Historical receipts do not satisfy a fresh command. Keep stale evidence from reappearing after a later correction or accepted invalidation. Report verbosity must not determine memory correctness.

For explicit questions about earlier turns, register a read-only tool over `session.history` and project accepted archived observations into distinct historical concepts. Preserve the turn and original/effective request identities. A rejected observation remains audit data, not evidence for an answer. The v6 `examples/dialogue-history/` integration demonstrates this without changing the engine; its linear snapshot scan is a bounded example, not a large-history index.

Give the session a stable identity for restart; each distinct task/operation needs its own identity. A timeout does not prove a write did not happen. Resume uncertain operations through the original journal and reconciliation contract before starting replacement effects.

## Demonstrate and hand off

Run an end-to-end composed request using the existing module, not a handler that returns the expected answer. Cover an unseen entity/input and the source's relevant error cases. Verify actual values, order where it matters, call counts, and absence of effects for rejected inputs. Confirm no branch on scenario IDs exists in the planner or adapters.

For dialogue, exercise an ambiguous query, a missing argument, a proposed typo repair, a correction after a previous result, and a preserved policy. Inspect the generated English CNL alongside the exact candidate circuit. Do not claim arbitrary natural-language parsing from a finite CNL reply grammar.

Keep source API explanations, canonical mappings, full contracts/bindings, trace links and remaining unsupported behavior in the project's `docs/`. Keep runtime catalogs, inputs and reports SOP. Regenerate schema profiles if their implementation changed; then run focused tests and package verification. Broaden to the full suite only when a shared mechanism changed.
