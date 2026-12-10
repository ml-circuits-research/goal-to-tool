# Version 3 consolidation

This iteration implements the four requested extensions: freshness and exhaustiveness, global planning for conjunctive goals, persistence with resumption, and knowledge scaling. The operational options are declared through semantic-goal preferences; they are validated and take effect in the engine.

## 1. What was actually added

| Component | Implementation and proof |
|---|---|
| Freshness | Metadata distinct from domain facts, temporal policy per concept/query, evidence filtering, reobservation and replacement of an expired proof with a fresh one |
| Exhaustiveness | Contract `tool.search`, selector/source/snapshot/cursor, validated enumeration, certificate withdrawal after changes and refusal of absence conclusions without coverage |
| Global planning | Explicit add/delete models, uniform-cost search over conjunctions, functional identities, conflict detection, and verification of real observations |
| Persistence | SOP snapshot with hash, input identity, atomic on-disk journal, IndexedDB adapter, generation comparison, operation saved before invocation, and reconciliation after restart |
| Scaling | Role/value and key indexes, persistent SQLite, SOP HTTP protocol, selection via regression and incremental inference |
| Per-request control | Closed preference registry, clear precedence, budgets, strategy, selection, sources, retry/replay, and tool policies |

Documentation of the new mechanisms is organized under [preferences](../guides/preferences.md), [knowledge quality](../guides/freshness-and-coverage.md), [planning](../architecture/global-planning.md), [persistence](../architecture/persistence.md), and [storage](../architecture/storage.md).

## 2. Real problems found during integration

Tests uncovered situations where simply adding options would have produced incorrect assertions:

- A final result resumed after fact expiration could retain `solved` without eligible evidence. The goal is re-verified on resume.
- A resumed query could lose its query policy and become a task call. The invocation goal is preserved in the checkpoint.
- An exception after a response with uncertain effect could erase the operation identity. The identity is preserved before any subsequent callback.
- A hidden freshness-derived conclusion could block adoption of an alternative evidence. Support can be replaced atomically, with dependents updated.
- Different pages could contradictorily describe the same identity within the same snapshot. This conflict is now rejected.
- A complete certificate could survive a subsequent modification. The certificate is revoked for affected selectors.
- A permissive exception for a query could be overridden by premature global filtering. The query applies its policy to the original candidates.
- A scan of a concept derived from SQLite could be confused with exhaustive rule evaluation. The two authorities are differentiated.
- A task argument originating from a query could be re-selected after its own task effect. The stable binding version preserves the identity of the goal in execution; the live mode is explicit.

Regressions verify the actual state of simulators, not just the report label.

## 3. What generality demonstrates

The core runs file domains, APIs with eligibility, structured configurations, paginated inventory, and deployment with conflicting effects. Domain models remain in catalogs and adapters. The core does not choose a solution by scenario name.

For migration and startup, the global model finds `migrate → start`. For a non-idempotent write interrupted after effect, two real processes converge on a single modification, through confirmation of the original operation. For a complete list, the engine waits for the last coherent cursor and can reject a presumed uniqueness.

A tool with a different internal algorithm can be integrated through a contract and adapter. Global search requires modeled effects; exhaustiveness requires a coverage protocol; restart requires a real journaling and operation-recognition mechanism. These declarations have explicit consumers in the engine.

## 4. Precise limits of the delivered profile

Global search is finite and bounded by budgets. It optimizes the declared cost of a sequence in the chosen deterministic model; it does not compute a probabilistic policy over all possible results. Real observation remains the authority for continuation.

Coverage is relative to a source and a snapshot. It does not represent exhaustiveness of all databases in the world. The adapter contract remains responsible for the truth and identity of its source.

The on-disk journal protects snapshot writing and concurrency through generations. The effect in an external service is a separate operation, correlated by ID and reconciliation. IndexedDB is implemented; the verification report distinguishes Node testing from functional interface verification.

The benchmark uses 50.000 facts, with measured results. This experiment does not justify a claim about the latency of any rule over millions of facts. The backend and indexes can be changed without changing the request circuits; join cost and the number of solutions remain properties of the problem.
