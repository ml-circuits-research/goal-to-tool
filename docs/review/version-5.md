# Review v5 — knowledge added through a verifiable procedure

## Result of this iteration

V5 turns knowledge addition into an implemented flow: SOP manifest, sources and explicit mappings, validation, simulation of changes, atomic import conditional on snapshot and content, query checks, and engine-driven usage testing. The [SOP Knowledge Authoring](../../skills/sop-add-knowledge/SKILL.md) skill instructs a coding agent to follow this flow and to extend rules/contracts as well when data alone is not sufficient.

| Problem verified in v4 | Change in v5 | Remaining boundary |
|---|---|---|
| The ingestion procedure was left to the adapter | Package and CLI `validate`, `preview`, `import`, `check` | CSV/SOP are implemented; SQL/RDF/OWL require explicit preparation adapters. |
| Overwritten identities without evidence comparison | Import verified with `reject-conflict` and `same-source-newer`, per-fact metadata, and replay without changes | There is no automatic arbitration between sources or full history of alternative evidence. |
| Preview with no mandatory link to application | CAS snapshot in a transaction, digest of the loaded content, and private compiled copy | The digest does not authenticate the source; the local workspace is host-controlled. |
| A valid schema could appear as evidence of utility | Query checks distinct from tests `runAgent`; example with 7 requests and composition in 3 calls | Domain modeling correctness requires adequate tests/adapters for each source. |
| A small page could examine very many candidates | SQL window limited before residual filters, cursor for partial pages even empty | The candidate limit does not preempt all SQL or I/O instructions. |
| A tool could remain pending without a deadline | `execution.call-timeout`, `AbortSignal`, ignoring the delayed response, preserving the uncertain effect | Cancellation is cooperative; synchronous CPU, callbacks, and the journal require additional host control. |
| Lack of a coherent operational guide | [Import, ownership, timeout, recovery, backup, and migration](../operations/README.md) | Incremental journaling, full compaction, and multi-worker coordination are not implemented. |

## 1. What actually runs

[The maintenance example](../knowledge/walkthrough.md) imports the equipment register, procedures, and budgets into a SQLite database, reopens it, and executes queries. All use the same catalog and the same five algorithms exposed as tools. The adapter does not receive the scenario identifier.

Verified: a knowledge response, a conclusion derived via join, a quote via calculation → comparison → formulation, a quote over budget, two queries without sufficient premises, and a new entity added only via data. Negative results have zero calls. A repeated import changes zero facts; stale update and source conflict are rejected atomically. See [the SOP results](../../runs/knowledge-authoring/summary.sop).

```sh
node scripts/knowledge-demo.mjs
node --test tests/v5-knowledge-demo.test.mjs
```

The package query tests do not execute rules or tools. They verify the facts actually stored and distinguish an already demonstrated lower bound from an upper bound requiring full traversal. An exhausted budget without sufficient evidence is `inconclusive`, not success.

## 2. Schema and controls

The upstream semantic-goal schema is preserved. V5 adds two generated authoring profiles: [packages](../../schemas/knowledge-package.sop) and [knowledge reports](../../schemas/knowledge-reports.sop). Demonstration results have their own [schema](../../schemas/knowledge-demo.sop). The register has 41 executed preferences, including the two new ones for deadline and candidate examination.

Packages are limited by default to 10.000 facts and 16 MiB. This is an atomic, verifiable unit of work; a large corpus is prepared in deterministic packages. The pipeline does not materialize a billion facts in an agent's memory and does not promise an atomic transaction across all packages.

## 3. Verification and evidence limits

[The suite log](../../runs/review-v5/test-run.txt) records **222 tests passed, zero failures, and zero skipped tests**, in approximately 2,6 seconds for this suite run (not the latency of a query). The new tests verify sources/mappings, provenance preservation, conflicts, CAS, compiled package identity, bounded pages, deadline/cancellation, and agent use of knowledge. [The distribution verifier](../../scripts/verify-package.mjs) verifies generated schemas, SOP circuits, progress circuits, documentation links, and the absence of public JSON files.

The environment for this revision is Node 24.22.3, Linux x64, CPU. The v4 runs in [the previous review](version-4.md) remain historical evidence on a different Node version; they are not remeasured and must not be presented as v5 performance. A corpus of one billion facts has not been measured and no comparison with an LLM was performed.

## 4. Next implementation boundary

This revision consolidates the addition and consumption of knowledge, as well as two concrete operational limits. It preserves full checkpoints; it does not introduce distributed inference, execution leases, automatic ontology migration, universal `map`, or contingent planning. For a pilot, use the domain, adapters, and measurable criteria from [the operating guide](../operations/README.md).


## 5. Skill used on a new source

The skill was applied in a separate context, using different column names, different identities, and amounts in euros with decimals. The agent prepared the exact conversion to euro cents and the explicit mappings, then used the existing catalog and handlers. [The facility-register integration](../knowledge/facility-register.md) contains the sources, the preparation adapter, the package, and the resulting tests.

Five imported facts allow the quote for `fan-63`: 13.813 euro cents via three calls, within the budget of 15.000. For `fan-64`, the `ready` state does not justify intervention; the engine stops with zero calls. The catalog remained identical. This is an independent exercise of skill usage on a new source; it is not a statistical estimate of its success on any domain.

The independent review also found an insufficient verification at the external store boundary: a checker could count rows from outside the pattern or from different snapshots. V5 now verifies the schema, matching, the actual snapshot, cursor advancement, and duplicates before certifying the result count. The package digest is also preserved in rejected import reports. Regression tests reproduce these cases.
