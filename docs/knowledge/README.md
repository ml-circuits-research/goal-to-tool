# Adding tool knowledge and semantics

This guide describes an executable procedure: sources → explicit mappings → canonical SOP facts → import verification → usage tests via `semantic-goal` and tools. Adding data does not automatically teach the meaning of an operation; the catalog declares the links the engine can use.

## What to read and what to run

| Purpose | Document or command |
|---|---|
| I instruct a coding agent for this work | [The recommended Skill and task](skill-guide.md) |
| I add a source, a rule, or a capability | [The working procedure](workflow.md) |
| I write the manifest, the mappings, and the verifications | [Package schema](package-schema.md) |
| Explain why the information permits a call | [Semantics and bindings](semantics.md) |
| Prepare SQL, RDF, SKOS, OWL, or many batches | [Sources and bulk import](sources.md) |
| Use the skill on a new source, with different units | [Facility register: standalone use](facility-register.md) |
| Integrate ordinary JavaScript functions and compose an English response | [Availability: normalization, selection, and response](availability/README.md) |
| Follow a complete demonstration | [Maintenance: from CSV to response](walkthrough.md) |

From the project root:

```sh
node scripts/knowledge.mjs validate examples/knowledge-authoring/manifest.sop
node scripts/knowledge-demo.mjs
node --test tests/v5-knowledge-demo.test.mjs tests/v5-knowledge.test.mjs tests/v5-store.test.mjs
```

The first command validates data, types, and mappings. The second creates a temporary SQLite store, imports and reopens the database, runs seven queries, checks two conflicting imports, and writes the [generated traces](../../runs/knowledge-authoring/summary.sop). It does not modify an existing database. Tests verify the pipeline, import decisions, and tool composition separately.

## Four distinct changes

| Change | Representation | Required check |
|---|---|---|
| New entities and states | `kb.fact`, `kb.evidence`, `knowledge.dataset` | Types, identity, source, time, conflicts, and control query. |
| New deductive relation | `rule.spec`, `rule.when`, `rule.then`, guards | Correct conclusion, counterexample, and support retraction. |
| Executable sense of a query | `goal.intent`, `goal.want`, `query.role` | A semantic-goal query produces the goal and the expected bindings. |
| New capability | `tool.spec`, parameters, preconditions, results, adapter | Adapter behavior matches the contract, including errors and uncertain effects. |

A package can provide data and a complete catalog containing these declarations. Importing data into SQLite does not automatically change the catalog of a running execution. The host explicitly supplies the appropriate catalog at `runAgent`.

## Verification boundary

`validate` verifies representation and static contracts. `preview` compares a batch against a snapshot of the base. `import` atomically applies that batch, after verifying the digest of the files and of the snapshot. `check` verifies the number of stored facts that satisfy declared patterns. None of these commands replaces a test that executes a request with `runAgent` and observes the resulting calls.

Public contract and report files are SOP. CSV input is an accepted source format. There is no universal ontology importer, crawler, or rule-induction mechanism in this pipeline.
