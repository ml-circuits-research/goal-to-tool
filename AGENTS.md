# Planning and tool contracts

These rules govern changes to the production toolkit.

- Implement capabilities as reusable, bounded tool algorithms. Declare their input types, prerequisites, effects and possible outcomes in the catalog. Return schema-validated SOP circuits. Expose intermediate facts with the roles, identity and provenance a subsequent tool needs.
- Keep the planner domain-independent. Match the outstanding goal against declared effects, establish prerequisites from observed facts, execute an admissible action and replan from its actual observation. Apply this same loop after a partial result, a miss and a clarification.
- Derive provider eligibility from each tool's own SOP contract and the semantic-goal concept, keys and role bindings. Keep goal-to-fact mappings independent of providers. Provider identifiers belong in contract ownership, implementation bindings, dispatch and provenance. Reject separate intent-to-tool tables and named fallback chains, including ones expressed in SOP. A new compatible provider must be selectable by installing its own contract and implementation alone.
- Guide search with rules over schemas or with a small learned model over structural features. Suitable features include type compatibility, supported roles, unmet prerequisites, cost and remaining budget. The executive enforces authorization, verifies effects and decides whether the goal is satisfied.
- Keep concrete entities, values and domain relations in sourced knowledge. Keep natural-language reading in the reader. Reject planning branches keyed to a topic, phrase, record identity, provider name or benchmark case. Moving a special case into an SOP rule with the same trigger still violates this contract.
- When replacing an existing shortcut, remove its executable route and exercise the former capability through the ordinary entry point. Review a provider substitution or reordered catalog, an unfamiliar entity, and a changed or missing intermediate observation where relevant. Check the final outcome and its supporting facts. Keep evaluation examples outside inference data.

The [MVP capability audit](docs/review/mvp-capability-parity.md) and the [historical test comparison](docs/review/mvp-test-parity.md) document the behavior to preserve.
