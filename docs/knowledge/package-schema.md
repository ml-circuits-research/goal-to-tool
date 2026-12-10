# The knowledge package schema

The executable definitions are `packageSchemas` and `knowledgeReportSchemas` in [knowledge-package.mjs](../../knowledge/knowledge-package.mjs). The Node loader is [knowledge-node.mjs](../../knowledge/knowledge-node.mjs); it adds local file access, digest and SQLite operations. The parser and normalization in the first module use portable ES Modules. The browser must supply the file texts; it does not import the Node module.

## Manifest

| Wire type | Fields | Interpretation |
|---|---|---|
| `knowledge.package` | `name`, `version`, `catalog`, `policy`; optional `description` | Exactly one wire. The catalog is a relative local path. The policy is `reject-conflict` or `same-source-newer`. |
| `knowledge.source` | `name`, `uri`, `license` | The canonical identity of the source and its metadata. It does not authenticate the source. |
| `knowledge.dataset` | `source=$ref`, `path`, `format`; optionally `mapping=$ref`, `observedAt`, `delimiter` | A local CSV or SOP file. CSV requires mapping; SOP does not accept CSV mapping. |
| `knowledge.mapping` | `concept` | The canonical concept declared in the catalog. |
| `knowledge.field` | `mapping=$ref`, `column`, `role`, `datatype`; optional `trim` | Project a column into a field. Conversion types are `string`, `integer`, `number`, `boolean`. |
| `knowledge.constant` | `mapping=$ref`, `role`, `value` | A fixed scalar added to every row. |
| `knowledge.value` | `mapping=$ref`, `role`, `from`, `to` | Explicit value conversion dictionary for a mapped field. |
| `kb.pattern` | `concept` and the concept fields | Selector for a check; uses scalars and variables, not references to other wires. |
| `knowledge.check` | `name`, `pattern=$ref`, `min`; optionally `max` | Limits on the number of stored matches. Each package has at least one. |

Structural fields are closed: an unknown field produces an error. The open fields of `kb.pattern` are then checked against `fact.spec` and `fact.slot` from the catalog. References must point to the correct wire type. `../`, absolute paths, or symbolic links leading outside the package directory are not accepted.

## An effective mapping

This is a fragment from the [full manifest](../../examples/knowledge-authoring/manifest.sop); all fragment references are defined here:

```sop
@equipment_mapping knowledge.mapping concept="equipment"
@equipment_condition knowledge.field mapping=$equipment_mapping column="State" role="condition" datatype="string"
@condition_needed knowledge.value mapping=$equipment_mapping role="condition" from="NEEDS_SERVICE" to="service-needed"
@condition_ready knowledge.value mapping=$equipment_mapping role="condition" from="READY" to="ready"
```

The fragment explains a single field; the full executable mapping additionally declares `equipmentId` and `modelId`, which are mandatory in the domain schema. For this field, any value outside the two declared entries is rejected. `BROKEN` is not accidentally retained as a third canonical value, and it is not guessed to mean `service-needed`.

`trim` defaults to `false`. Numeric conversions do not interpret the local decimal separator or units written in the cell. CSV accepts quoted fields, delimiters within fields, and doubled quotes. Duplicate headers, rows with a different number of columns, wrong types, and unmapped required fields are errors. After conversion, the more restrictive types from the catalog are also applied, for example the ranges for `ServiceMinutes` and `EuroCents`.

## SOP facts and provenance

```sop
@budget_a kb.fact concept="service-budget" equipmentId="pump-17" maxCents=15000
@budget_a_evidence kb.evidence fact=$budget_a observedAt=1796803200000 source="budget-office"
```

`kb.evidence` refers to the fact from the same file. The source must match the source declared for the dataset. For a fact without `kb.evidence`, the dataset source is used and, if available, `knowledge.dataset.observedAt`; otherwise the time remains unknown. A source declaration is not a cryptographic verification of origin. The package has no right to import conclusions with `mode="derived"`.

## Content checks

```sop
@asset_check kb.pattern concept="equipment" equipmentId="pump-17" condition="service-needed"
@asset_exists knowledge.check name="canonical-asset" pattern=$asset_check min=1 max=1
```

This check requires exactly one stored fact to match. A `min=1` without `max` can pass after finding a witness, without exhausting the source. A maximum or an absence result must be justified by coverage of the selector in the verified snapshot. If the examination or page budget is exhausted before the decision, the result is `inconclusive`, not evidence that the limits are respected. Checks within the same call use the same snapshot; a concurrent change invalidates the check.

These checks concern stored facts. They do not run `rule.when`, do not call tools, and do not demonstrate that the user's task is solvable. For this, acceptance tests with `runAgent` are added.

## Limits and atomicity

The implicit limits are 10.000 facts, 16 MiB of text per package, 100 datasets, 100 checks, and 1.000 CSV columns. The host can provide explicit limits via API. The loader does not read the entire corpus of billions of wires into a single object; a corpus is split into batches, per the [procedure for large volumes](sources.md).

Importing a package is atomic. A sequence of packages does not automatically constitute a common transaction. There is no implicit deletion of facts missing from a new export. There is also no automatic resolution of a conflict between two different sources.

## SOP reports and API

Reports use `knowledge.report`, `knowledge.count`, `knowledge.decision`, `knowledge.notice`, and `knowledge.check-result`. `knowledge.decision.index` indicates the normalized entry, and `identity` identifies the canonical key. The snapshot links the evaluation to the repository state; the digest links the evaluation to the manifest, catalog, and dataset content.

The Node API provides `loadKnowledgePackage`, `previewKnowledgePackage`, `importKnowledgePackage`, and `checkKnowledgePackage`. Import requires `expectedSnapshot` and `expectedDigest`. The portable API provides `prepareKnowledgePackage`, with the manifest, catalog, and dataset texts. The result contains the normalized entries, the compiled catalog, and static observations about usage. The SHA-256 digest is produced by the Node loader; portable import into another backend requires equivalent responsibilities on the host.

The CLI returns code 0 on success, 2 when a preview or check returns `ok=false`, and 1 on validation or import error. The SOP report states the cause. These codes do not separately express all semantic classes; use the report fields for the subsequent decision.
