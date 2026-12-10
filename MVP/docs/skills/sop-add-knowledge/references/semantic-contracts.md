# Select the semantic change

| Requirement | Change | Evidence required |
|---|---|---|
| More entities with an existing meaning | New canonical facts and source metadata | Existing query/task works for an unseen entity |
| Different columns or enum labels, same meaning | Field/value mapping | Identity, types, units and each conversion agree |
| Different source identifier for the same entity | Explicit canonicalization map | Stable identity match; ambiguity is rejected |
| New relation implied by known facts | `rule.spec`, `rule.when`, `rule.guard`, `rule.then` | Positive and counterexample tests; conclusion variables bound by premises |
| New goal concept | `goal.intent`/`goal.want` and query projections | A specific observable condition defines completion |
| New external calculation/action | Tool parameters/locals/outputs, needs/provides/outcomes/observations, handler | Actual invocation and observation satisfy the contract |
| Ordering among destructive state effects | Transition/effect model for global planning | Conjunctive goals remain true together after the sequence |
| Iteration, aggregation, or semantics outside the rule fragment | Explicit algorithm exposed as a tool, or a separate engine extension | Executable implementation; no assertion that data alone adds the operator |

For each canonical concept record: meaning, identity, mode, fields, units, allowed values, valid time if applicable, observation time, source precedence, and its consumers. Two fields of type integer are not interchangeable merely because their types match.

For each semantic bridge trace the full dependency: task -> wanted fact -> rule or tool provider -> required facts -> canonical source mapping. Check that every role used for a join is actually present in both sides with the same meaning. A description string is not an executable bridge.

The engine's rule fragment binds variables from positive premises, applies supported guards, and produces declared derived facts. Do not equate missing data with negation. Do not silently translate existential witnesses, aggregates, arbitrary OWL constructs, modal semantics, or recursive types into unsupported rules. State the exact retained fragment and place complex algorithms behind explicit tool contracts.

Tool `provide` is a possibility considered by planning, not an observation. Keep unknown output variables separate from already-known input and local variables. Actual observations must match the outcome contract. A write's timeout leaves an uncertain effect; only external evidence can settle it.

