# Demonstration: maintenance registers → controlled response

## Data and reproduction command

The example uses synthetic data, three sources, and a temporary real SQLite database. The tools are deterministic computation and rendering functions; no external services are called and no repairs are performed. [The script](../../scripts/knowledge-demo.mjs) does not pass the case identifier to adapters.

```sh
node scripts/knowledge-demo.mjs
node --test tests/v5-knowledge-demo.test.mjs
```

The script imports eight facts, verifies idempotent re-import, closes and reopens the database, runs six requests, verifies two conflicts, and then adds two facts for a new entity. The last request uses the same catalog and the same functions. The demonstration's injected clock is fixed; timestamps are fixture properties, not information about the current state of real equipment.

## 1. The source has its own terminology

[The CSV registry](../../examples/knowledge-authoring/equipment.csv) contains:

```csv
Asset,Model,State
PUMP-A,P-100,NEEDS_SERVICE
PUMP-B,P-100,NEEDS_SERVICE
PUMP-C,P-100,READY
PUMP-D,P-999,NEEDS_SERVICE
```

[The manifest](../../examples/knowledge-authoring/manifest.sop) projects `Asset` to `equipmentId`, `Model` to `modelId`, and `State` to `condition`. The value dictionaries establish `PUMP-A → pump-17` and `NEEDS_SERVICE → service-needed`. No textual similarity or assumed conversions are used.

The procedure catalog says that `P-100` requires 90 minutes at 8.000 euro cents per hour. The budget office allows 15.000 euro cents for `pump-17` and 10.000 for `pump-18`. The facts have separate sources and are linked by canonical identifiers. [The normalized output](../../runs/knowledge-authoring/canonical-input.sop) includes facts and evidence per fact.

## 2. The import produces an examinable decision

[The preview](../../runs/knowledge-authoring/preview.sop) identifies eight insertions. [The import](../../runs/knowledge-authoring/import.sop) applies the batch. [The repetition](../../runs/knowledge-authoring/repeat-import.sop) modifies zero facts and preserves the generation. [The stored verifications](../../runs/knowledge-authoring/check.sop) confirm the canonical alias, the numeric units, and the budget for the same equipment.

These verifications do not yet compute the estimate. They confirm that the premises entered the knowledge base in the expected form.

## 3. The seven requests

| Case | What they demonstrate | Result | Calls |
|---|---|---|---:|
| `01-known-condition` | Query for the value of an imported fact, then a controlled response. | `The condition is service-needed.` | 1 |
| `02-derived-eligibility` | Join between the register and the procedure catalog, via the eligibility rule. | Explanation for `pump-17` and the `P-100` model. | 1 |
| `03-composed-quote` | Composition of the calculation, the comparison, and the rendering. | 12.000 euro cents, within budget. | 3 |
| `04-over-budget` | The same composition produces an explicit negative conclusion. | 12.000 euro cents, over budget. | 3 |
| `05-not-service-needed` | The `ready` state does not satisfy the `service-needed` premise. | `blocked`, without an invented quote. | 0 |
| `06-missing-procedure` | The `P-999` model has no known procedure. | `blocked`, without an invented estimate. | 0 |
| `07-new-entity` | Two new facts allow using the same catalog for `pump-21`. | 6.000 euro cents, within budget. | 3 |

The results and the number of records retrieved are in [summary.sop](../../runs/knowledge-authoring/summary.sop). Case 3 retrieves three facts: equipment, procedure, budget. Eligibility and tool results are subsequently added to active memory; they are not downloaded from sources as pre-prepared answers.

`blocked` does not mean that impossibility of maintenance has been demonstrated in the real world. It means that there is no justified continuation from the information, rules, and tools of this catalog. The case with `withinBudget=false` is different: there, sufficient data exists to produce a computed negative result, and the execution is `solved`.

## 4. Where the three steps come from

The request for `pump-17` requires `quote-report`. This is produced by `quote.render`, which requires `service-estimate` and `service-decision`. `budget.compare` produces the decision from the quote and budget. `service.calculate` produces the quote from eligibility and procedure. The eligibility rule requires the equipment and the existence of the model's procedure.

After binding `equipmentId="pump-17"`, the same identity is passed to all premises. The `P-100` model binds the procedure to its minutes and rate. The comparison cannot use the budget of `pump-18`, because the shared variable for equipment would have two incompatible values.

The exact initial plan:

```sop
@plan_7 agent.plan execution="knowledge_03-composed-quote" revision=7 beliefRevision=4 complete=true cost=3 reason="achieve_task"
@p7_call_1 agent.call plan=$plan_7 tool="service.calculate" contract="calculate" ready=true selected=true operation="knowledge_03-composed-quote_operation_1"
@p7_call_1_arg_equipmentId agent.argument call=$p7_call_1 name="equipmentId" value="pump-17"
@p7_call_1_arg_minutes agent.argument call=$p7_call_1 name="minutes" value=90
@p7_call_1_arg_rateCentsPerHour agent.argument call=$p7_call_1 name="rateCentsPerHour" value=8000
@p7_call_1_output_cents agent.output call=$p7_call_1 name="cents" datatype="integer"
@p7_call_2 agent.call plan=$plan_7 tool="budget.compare" contract="compare" ready=false selected=false
@p7_call_2_arg_equipmentId agent.argument call=$p7_call_2 name="equipmentId" value="pump-17"
@p7_call_2_arg_cents agent.argument call=$p7_call_2 name="cents" value=$p7_call_1_output_cents
@p7_call_2_arg_maxCents agent.argument call=$p7_call_2 name="maxCents" value=15000
@p7_call_2_output_withinBudget agent.output call=$p7_call_2 name="withinBudget" datatype="boolean"
@p7_call_2_depends_0 agent.dependency before=$p7_call_1 after=$p7_call_2
@p7_call_3 agent.call plan=$plan_7 tool="quote.render" contract="render_quote" ready=false selected=false
@p7_call_3_arg_equipmentId agent.argument call=$p7_call_3 name="equipmentId" value="pump-17"
@p7_call_3_arg_cents agent.argument call=$p7_call_3 name="cents" value=$p7_call_1_output_cents
@p7_call_3_arg_withinBudget agent.argument call=$p7_call_3 name="withinBudget" value=$p7_call_2_output_withinBudget
@p7_call_3_output_text agent.output call=$p7_call_3 name="text" datatype="string"
@p7_call_3_depends_0 agent.dependency before=$p7_call_2 after=$p7_call_3
@p7_call_3_depends_1 agent.dependency before=$p7_call_1 after=$p7_call_3
```

The fragment source is [plan-1.sop](../../runs/knowledge-authoring/03-composed-quote/plan-1.sop). Future arguments refer to ports, not assumed values. The executive calls only the selected node, validates [the computation's observation](../../runs/knowledge-authoring/03-composed-quote/observation-1.sop), updates memory, and emits the next plan. [The progress circuit](../../runs/knowledge-authoring/03-composed-quote/progress.sop) preserves the obligations and the proofs.

## 5. Imports that must be rejected

[The old batch](../../examples/knowledge-authoring/manifest-stale.sop) claims that `pump-17` is `ready`, but with a timestamp prior to the existing observation. [The batch from another source](../../examples/knowledge-authoring/manifest-cross-source.sop) changes both the model and the condition. Policy `same-source-newer` does not authorize either replacement.

The script actually attempts to import both batches and verifies the error, the original value, the provenance, and the unchanged generation. The reports are [rejected-stale.sop](../../runs/knowledge-authoring/rejected-stale.sop) and [rejected-cross-source.sop](../../runs/knowledge-authoring/rejected-cross-source.sop).

## 6. Extension only through data

[The supplementary package](../../examples/knowledge-authoring/manifest-extension.sop) adds equipment `pump-21`, model `P-200`, and the budget of 7.000 euro cents. The procedure for `P-200` was already known: 30 minutes at 12.000 euro cents per hour. Without a new rule or handler, the engine obtains the quote of 6.000 and confirms it is within budget.

This is the concrete meaning of extension through knowledge: new entities and values in an already declared semantics. If effective repair, scheduling of a technician, or optimization of multiple interventions is requested, the contracts and mechanisms required for those goals are added.
