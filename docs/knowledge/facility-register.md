# Facility register: unit conversion and estimate reuse

The [examples/facility-register](../../examples/facility-register/manifest.sop) package adds five facts into an isolated SQLite store: two equipment items, one procedure, and two budgets. It reuses the maintenance catalog without modifying a single byte and imports the existing implementation `createMaintenanceInvoker`. The engine, the inference rule, the scope sense, and the tool adapters remain the same.

## Source contract and mapping

The three original CSV exports are kept in [source/equipment.csv](../../examples/facility-register/source/equipment.csv), [source/procedures.csv](../../examples/facility-register/source/procedures.csv), and [source/budgets.csv](../../examples/facility-register/source/budgets.csv). The requirement of this example establishes `source="facility-register"` and `observedAt=1796803200000` for each export. All five statements preserve these values after import and after reopening the database. The data is synthetic; the URI and the license description in the manifest are metadata, without authenticating the origin or asserting rights over an external source.

| Field or source value | Canonical interpretation |
|---|---|
| `ExternalID` of the equipment | `equipment.equipmentId`; the current state key. |
| `ExternalID` of the budget | `service-budget.equipmentId`; the same equipment identity. |
| `FAN-63`, `FAN-64` | Explicit aliases for `fan-63` and `fan-64`, respectively, in both mappings. |
| `Model` of the equipment | `equipment.modelId`; `F-300` is preserved exactly. |
| `Model` of the procedure | `procedure.modelId`; the key and the binding value `F-300`. |
| `SERVICE_DUE`, `OK` | Explicit conversion to `service-needed` and `ready`, respectively. |
| `Minutes` of the procedure | `procedure.minutes=75`; the entire value must represent an integer. |
| `HourlyEUR=110.50` | `procedure.rateCentsPerHour=11050`; euro cents per hour. |
| `LimitEUR=150.00` | `service-budget.maxCents=15000`; euro cents. |

[The preparation adaptor](../../examples/facility-register/prepare.mjs) uses `parseCsv`, `parseKnowledgePackage`, and `convertKnowledgeDataset` from the engine. Sum conversion takes place before the conversion declared at the integer type: the adaptor separates the decimal digits and uses `BigInt` arithmetic, without binary floating-point multiplication. It accepts nonnegative sums in euros, with at most two decimal digits, and rejects additional precision, exponential notation, the decimal comma, extra text, negative values, and integer results that cannot be represented exactly. The catalog separately verifies the range of type `EuroCents`.

Identifier and enumerated value dictionaries are declared via `knowledge.value` in the manifest. An unknown label or alias produces rejection; identity is not deduced by changing uppercase to lowercase or by semantic similarity. The manifest mappings are executable entries for the preparation adapter. The package's regular loader consumes the resulting SOP datasets, each with `kb.evidence` explicit; it does not itself perform the conversion from euros to euro cents.

[The preparation report](../../examples/facility-register/preparation.sop) records the SHA-256 hashes of each raw export and canonical SOP dataset. The package digest identifies the manifest, catalog, and imported SOP datasets. Source hashes allow verification of the bytes used, without by themselves authenticating their origin. Preparation validates the entire normalized package before writing the datasets, including conflicts between duplicate canonical identities.

## The semantic-goal circuit and the observable result

Both requests use the existing sense `quote-service` and the preference for access to the external store. They differ only in the value of `theme`:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="fan-63" given=$external
@external semantic-goal.preference concept="knowledge" property="store" theme="external"
```

The goal requires an observed `quote-report` for the requested equipment. The existing rule `needs-service-with-known-procedure` links the `service-needed` state to the model procedure and derives `service-eligible`. This conclusion permits `service.calculate`; the observed quote and the imported budget permit `budget.compare`; the quote and the observed decision permit `quote.render`. Eligibility, estimates, decisions and reports are not imported as source assertions.

| Request | Actual calls | Observed result |
|---|---|---|
| [fan-63](../../examples/facility-register/requests/quote-fan-63.sop) | `service.calculate` → `budget.compare` → `quote.render` | `solved`; `quote-report` with `cents=13813`, `withinBudget=true`. |
| [fan-64](../../examples/facility-register/requests/quote-fan-64.sop) | No calls. | `blocked`; eligibility, quote, decision or report are not fabricated. |

The existing calculation rounds up to a whole euro cent: `ceil(75 × 11050 / 60) = 13813`, i.e. 138,13 €. The amount is within the 150,00 € cap. The `ready` state of `fan-64` does not satisfy the premise `service-needed`. None of the requests executes or authorizes a repair; all reused adapters are pure computation or quote presentation operations.

The executable checks inspect the calls and actual arguments, their order, the derived eligibility and the final fact containing the quote. They also confirm that the external store retains the five assertions and the same generation after the quote is computed.

## Reproducing the import and the demonstration

From the project root:

```sh
node examples/facility-register/prepare.mjs
node scripts/facility-register-demo.mjs
```

The second command creates a new directory under `runs/facility-register-*`, keeps the SQLite staging base and prints the path together with an SOP summary. An optional argument selects an empty staging directory. An already imported base is not reset. The delivered execution evidence is kept in [runs/facility-register/summary.sop](../../runs/facility-register/summary.sop). The original attempt base remained in the isolated validation environment; the script creates a new base when you reproduce the demonstration.

The script actually runs the CLI sequence below, reads the SOP reports and passes to the import exactly the digest and snapshot from the preview. For a manual run, replace the values `SNAPSHOT_FROM_PREVIEW` and `DIGEST_FROM_PREVIEW` with those obtained from the report:

```sh
node scripts/knowledge.mjs validate examples/facility-register/manifest.sop
node scripts/knowledge.mjs preview examples/facility-register/manifest.sop --db NEW_STAGING.sqlite
node scripts/knowledge.mjs import examples/facility-register/manifest.sop --db NEW_STAGING.sqlite --snapshot 'SNAPSHOT_FROM_PREVIEW' --digest 'DIGEST_FROM_PREVIEW'
node scripts/knowledge.mjs check examples/facility-register/manifest.sop --db NEW_STAGING.sqlite
```

The first preview identified five insertions, no updates, refreshes or rejections; the preview itself did not insert facts. The import saved five assertions at generation 1. The five checks on the stored facts passed, with full traversal of their selectors. Replaying the package produced five `unchanged` decisions and zero imported facts, without changing the generation. These checks concern the stored knowledge; the later checks with `runAgent` demonstrate the behavior separately.

## Executed checks and evidence

[The demonstration script](../../scripts/facility-register-demo.mjs) keeps SOP reports for validation, preview, import, import replay, checks, rejections and the executed semantic-goal circuits. [The dedicated tests](../../tests/facility-register.test.mjs) also verify exact amount conversion, quoted CSV fields, aliases and unknown labels, wrong scalar types, out-of-range amounts and canonical identity conflicts.

```sh
node --test tests/facility-register.test.mjs tests/v5-knowledge-demo.test.mjs tests/v5-knowledge.test.mjs tests/v5-store.test.mjs
node scripts/verify-package.mjs
```

In the initial isolated attempt, on Node v24.22.3 and Linux x64, **25 focused tests passed, with no failures**. This is the historical result of the skill attempt, not the total number of v5 tests. The authoritative result of the final integrated suite is in [runs/review-v5/test-run.txt](../../runs/review-v5/test-run.txt). The demonstration uses the fixed clock `1796889600000` and keeps the source-provided observation time, without fabricating freshness.

Update regressions reject a wrong digest, a stale base snapshot, an older conflicting observation from `facility-register` and a newer conflicting observation from another source. The last two use isolated test packages with the `same-source-newer` policy; facts, provenance and generation remain unchanged. The main package keeps the `reject-conflict` policy.

In that same initial attempt the overall consistency check also passed: generated schemas, upstream semantic-goal schema integrity, SOP parsing, progress circuits and links from the documentation. The first invocation encountered a documentation page still in progress; the check was successfully repeated once those files became available. The results of that attempt are recorded in [verification.sop](../../runs/facility-register/verification.sop).

The demonstration verifies import and composition for a synthetic snapshot of five facts. It does not add an execution operator, automatic ontology alignment, provenance authentication, precedence between sources beyond the declared policy, or performance evidence at production scale.
