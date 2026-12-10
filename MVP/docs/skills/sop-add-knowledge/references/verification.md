# Check what was actually established

Use four separate assertions:

1. **Structural:** source rows and SOP wires obey declared fields, types, identities and references.
2. **Update:** preview policy accepts the intended changes; stale/cross-source conflicts reject atomically; repeat import is unchanged; content digest and snapshot still match.
3. **Stored knowledge:** canonical queries return the intended rows, with source/time metadata. Exhaustiveness belongs to a complete traversal of a stable source scope.
4. **Behavior:** `runAgent` resolves a semantic-goal task from those facts and contracts, using actual handlers and validated observations. Verify the final condition independently of the engine's status string.

Choose regression cases relevant to the change:

- New entity and new combination of known relations, avoiding case-specific adapters.
- Missing prerequisite; no unsupported action is executed.
- Unknown enum, type error or conflicting identity rejected before writes.
- Older same-source observation and conflicting different-source observation.
- Same source snapshot imported twice; no extra state generation for unchanged data.
- Rule support invalidated by a changed premise, if introducing a derived relationship.
- Query with a small output but many candidate rows; examination budget gives partial coverage.
- Lost response or timed-out write, if introducing a mutating adapter; never count timeout as proof of no effect.

Use isolated SQLite files for implementation tests. Keep source fixtures small, but measure realistic data distributions separately when performance matters. Report Node/platform, dataset shape, warmup, sample count, persistence mode, returned and examined facts. A selective exact lookup does not measure general joins or planning branching.

Do not create a new approval gate when the task already authorizes the target import. The preview is a reproducible content/database check, not a requirement to ask the user the same question again.

