# Review v4 — critical path, scaling, and domain contracts

## Verdict

The Gemini review identifies real problems in v3. A database with a billion facts must not be the agent's active memory. The normal iteration cost must depend on the relevant selectors, deltas, and the size of the planning space. A lookup benchmark does not demonstrate agent performance. This document describes the changes executed in v4 and the actual measurements; it does not claim universal superiority over LLMs or absolute security.

| Observation from review | Implemented change | Remaining limit |
|---|---|---|
| O(N) copies and fingerprint at each iteration | Immutable records; state/eligibility revisions; access by ID and indexes; no global fingerprint in the hot path | Initial load and full export remain linear; the durable checkpoint still serializes the snapshot and accumulated journals |
| UCS, repeated sort, full copy at each successor | A*, binary heap, projection onto concepts, COW overlay, exact delta signature, inherited incremental cursor | The combinatorial problem remains; the projection is conservative, not an optimal slicer; free parameters can force the full domain of constants |
| DFS truncated after the first solutions | Best-first agenda with a cost lower bound and a candidate cache modulo variable renaming | The cache is not full SLG tabling; the optimistic regression does not model deletions between premises; budgets can truncate the search |
| Expiry forces full inference | Deadline heap, eligibility deltas, support invalidation, and incremental rederivation | Clock reset and initialization rebuild the view; numerous deadlines and simultaneous expirations have a real cost |
| Overloaded linguistic roles | `kb.fact`, `kb.pattern`, `query.role`, `kb.observation`, `kb.evidence`, `kb.page` | Structured literal-carriers and the old protocol remain for compatibility; semantic mappings are explicitly declared |
| Boilerplate and lack of a real adapter | Validated `author.tool` shorthand and a ledger adapter with real SQLite transactions | Shorthand only for pur/read with a single success; no complete OpenAPI importer yet; services without idempotency/reconciliation remain difficult |
| Dense code | Source reformatting and extraction of call preparation/validation and circuit encoding into `execution-protocol.mjs` | `runAgent` remains the state orchestrator; it has not been rewritten entirely as an explicit formal automaton |

## 1. Full-loop measurements

Linux x64, Intel Xeon Platinum 8573C, Node 22.16.0, no GPU, no NLU or LLM. Benchmarks include planning, observation integration, validations, circuit generation and the final report. Tools are local. No durable checkpoint and no network latency. The `performance.now()` timer measures wall time, not exclusive CPU consumption. Runs are in a shared environment; they are not a controlled hardware evaluation.

### 20.000 irrelevant facts in active memory

Same CSV scenario, eight calls, verified result `17`. Three runs per version; medians from the [v3](../../runs/review-v4/hotpath-v3-20000.sop) and [v4](../../runs/review-v4/hotpath-v4-20000.sop) files:

| Segment | v3 | v4 |
|---|---:|---:|
| Input up to the first call | 1.686 ms | 1.489 ms |
| From the first to the last call | 5.072 ms | 34,064 ms |
| Entire run, full report included | 10.429 ms | 4.959 ms |

The interval between the first and last call is approximately 149× smaller in these runs; the total only approximately 2,1×. Initialization and the full report are still significant. V4 reads memory in full twice (40.016 cumulative rows), at eligibility initialization and at the final report, not after each call. Measurements were taken before the final reformat and the addition of the `summary` mode, during the same working session; some measurement jobs overlapped. Results are indicative, not a latency promise.

### One million persistent facts, selective query

[The raw report](../../runs/review-v4/scale-1000000.sop) includes the actual import into SQLite, the SQL plan and 12 full agent runs. After two warmups: median **7,888 ms**, empirical p95 **22,127 ms** (10 measurements; p95 is the maximum of this small sample). First run: 137,618 ms. A single fact is retrieved; at the end two facts active, one local call and three candidates examined. The import took approximately 51,2 s, the database file 457.007.104 bytes, RSS reported immediately after import ~127 MiB. Sizes and the import are not included in query latency. This result is for a very selective exact selector, not for a fuzzy semantic search, global inference or listing a million results.

Reproduction:

```sh
node scripts/review-scale.mjs 1000000
node scripts/review-hotpath.mjs /cale/catre/v3 20000 v3
node scripts/review-hotpath.mjs . 20000 v4
```

Measurement files are SOP. For controlled comparative benchmarks: same machine, same Node, CPU affinity, same cache state, no concurrent jobs, repeated measurements, RAM and wall time separately, p50/p95/p99 with enough samples. The comparison with an LLM must use the same problems, information, tools, call budgets and must also measure correctness. It was not executed here.

## 2. Planning and verification

[The v4 regressions](../../tests/v4-optimization.test.mjs) verify 301 providers, the declared low cost last and `maxSolutions=1`; 20 independent resources, 20 state expansions and 1.010 instantiations, optimal cost 20; isolation of persistent branches; rejection of an invalid shorthand contract; selective reporting. [The nominal tests](../../tests/native-domain.test.mjs) verify field validation, rejection of a task injected into an observation, the real store and reconciliation of an effect via the transaction key. The v3 tests remain included, with two API expectation adjustments for read-only records. It was not claimed that the engine can plan any logic language or any command without a contract.

The real SQL adapter writes +7 into the test balance account 100, observes a version conflict, replans, reopens the database and repeats the transaction key. Final balance 107, a single posting. [The execution](../../runs/review-v4/real-ledger/verification.sop).

## 3. What must be done for billions of wires

The recommended model is **small catalog + very large persistent store + bounded active fragment per execution**. In v4 there is effectively a SQLite store, exactly indexed queries, pagination/snapshot, retrieval of relevant obligations, incremental truth maintenance. There is not yet a distributed backend, a concurrent query service evaluated at billions of facts or a complete automatic policy for evicting active memory.

- Dictionary encoding of concepts, fields and entities, compact numeric keys in the backend (SOP remains the public representation). At the density of this benchmark, 1 billion would mean approximately 457 GB decimal for the SQLite file alone; this is raw linear extrapolation, without WAL, replication or distribution differences, not a measurement.
- Partitioning by domain/entity or key, selective composite indexes, cardinality statistics, join pushdown and coherent snapshots. Local filtering must not materialize all candidates from a common bucket. For negation, rules and coverage, scope semantics are required; approximate filtering cannot certify exhaustiveness.
- Retaining the necessary evidence, not all facts read; bounded cache with versions, unification on IDs, incremental inference on the delta. A predicate with high cardinality + free variables may require an outer join; even a perfect index does not make enumerating an enormous result cheap.
- Incremental durable journal (events/deltas), periodic compact checkpoints, CAS, checksum, and atomic transaction for the pending operation. Today v4 checkpoints retain a full snapshot; `execution.report="summary"` does not change this limit. Do not remove fsync before effects solely for speed.
- For large plans: lazy grounding based on bindings and types, relaxed-plan heuristics, full tabling, or a specialized planner behind the same interface. A* does not solve the fundamental complexity of planning. Collections require a generic macro with item identity, budget, and coverage checking; universal `map` iteration, contingent planning, and general aggregations in rules are not implemented in this revision.

**Engineering target:** the agent must not need to see a billion wires; it must be able to access exactly the useful facts from a billion, including justified context expansion. Performance measured at one million supports this direction for selective lookup. It does not demonstrate scaling to billions or low latency for all request classes.

## 4. Compatibility and reporting

All descriptions and public data remain SOP. The upstream semantic-goal schema has not changed. [Nominal guide](../guides/native-domain.md) explains the domain interfaces and the authoring shortcut. The `semantic-goal.preference` vocabulary now has 39 options; `execution.report` may require `summary` (explicit reduced report, not an empty knowledge base). The internal fact-reading API returns frozen values; mutation requires an explicit copy. Old checkpoints are accepted in the 3 format profile with the same input identity; no exhaustive migration of historical checkpoints from other versions was performed.

Tests and regeneration are recorded in [runner output](../../runs/review-v4/test-run.txt).
