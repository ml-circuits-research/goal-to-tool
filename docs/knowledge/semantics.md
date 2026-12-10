# How knowledge becomes useful for planning

The engine does not read descriptions to guess a plan. It looks for a declared end condition, traces its producers and links variables from facts, rules and observations. This document traces the links in the [executable maintenance catalog](../../examples/knowledge-authoring/catalog.sop).

## 1. The fact, the key and the source have different responsibilities

```sop
@equipment fact.spec concept="equipment" mode="state"
@equipment_id fact.slot fact=$equipment role="equipmentId" datatype="string" required=true
@equipment_model fact.slot fact=$equipment role="modelId" datatype="string" required=true
@equipment_condition fact.slot fact=$equipment role="condition" datatype="MaintenanceCondition" required=true
@equipment_key fact.key fact=$equipment role="equipmentId" order=1
```

This is the schema fragment; the type `MaintenanceCondition`, defined in the catalog, admits `service-needed` and `ready`. The canonical fact is:

```sop
@pump kb.fact concept="equipment" equipmentId="pump-17" modelId="P-100" condition="service-needed"
@evidence kb.evidence fact=$pump observedAt=1796803200000 source="asset-registry"
```

`equipmentId` identifies the resource. `modelId` is a relation to the model for which a procedure exists; it does not identify the same entity. `source` indicates where the statement comes from and does not change the identity of the equipment. Two sources with the same `equipmentId` can conflict; they do not become two independent states just because they come from different sources.

At import, `PUMP-A` is explicitly equated with `pump-17`. This conversion is performed before storage. Tools must not know the local variants of the ID. The semantics of the equivalence remain the responsibility of the author of the mapping, and the tests must include collisions and similar identifiers that represent different objects.

## 2. A rule declares a verifiable relation

In this domain, a piece of equipment is eligible for quote calculation if it needs maintenance and a procedure exists for its model:

```sop
@eligibility_rule rule.spec name="needs-service-with-known-procedure"
@equipment_needs_service kb.pattern concept="equipment" equipmentId=?equipment modelId=?model condition="service-needed"
@known_procedure kb.pattern concept="procedure" modelId=?model
@eligible_result kb.pattern concept="service-eligible" equipmentId=?equipment modelId=?model
@eligible_when_equipment rule.when rule=$eligibility_rule order=1 pattern=$equipment_needs_service
@eligible_when_procedure rule.when rule=$eligibility_rule order=2 pattern=$known_procedure
@eligible_then rule.then rule=$eligibility_rule pattern=$eligible_result
```

The schemas of the three concepts are in the catalog; `service-eligible` has `mode="derived"`. For the equipment above, the first premise links `?equipment="pump-17"` and `?model="P-100"`. The second premise becomes a precise query for the procedure of `P-100`. The registry fact and the one from the procedure catalog come from distinct sources, but they use the same canonical value for `modelId`.

This rule does not authorize a repair and does not prove that the equipment is safe. It defines the limited eligibility of the instance. If the rule is too weak for the real domain, it is completed with the relevant premises; no additional conditions are assumed from `description`.

The conclusion retains the support of the premises. A new state that retracts `service-needed` invalidates the justification. Directly importing a `service-eligible` would lose this relation; the package pipeline rejects the import of declared `derived` concepts.

## 3. The goal states what must exist

```sop
@quote_intent goal.intent concept="quote-service"
@quote_wanted kb.pattern concept="quote-report" equipmentId=?theme
@quote_goal goal.want intent=$quote_intent order=1 pattern=$quote_wanted
```

For the task with `theme="pump-17"`, the condition becomes the existence of a `quote-report` for that ID. A list of three calls is not written in the request. The binding of `?theme` is declared through the meaning of the task.

A query uses the semantic-goal roles and the explicit mappings to nominal fields:

```sop
@equipment_id_projection query.role concept="equipment" semantic="theme" field="equipmentId"
@equipment_condition_projection query.role concept="equipment" semantic="property" field="condition"
```

In the [state request](../../examples/knowledge-authoring/requests/01-known-condition.sop), `theme="pump-17"` restricts the equipment, and `query.binding concept="equipment" role="condition"` declares the returned field when no explicit role `asked` appears. The upstream slot `property` accepts strings and references, not the atom `asked`; `property="asked"` would be a literal value, not an unknown. Query resolution links the canonical value and passes it to the response rendering tool.

## 4. Contracts bind the goal to calculations

| Tool | Confirmed data requested | Produced fact |
|---|---|---|
| `service.calculate` | Eligibility; the minutes and the rate of the model's procedure | `service-estimate` with `cents`. |
| `budget.compare` | Quote and the ceiling for the same equipment | `service-decision` with `withinBudget`. |
| `quote.render` | Quote and decision for the same equipment | `quote-report` with values and controlled text. |

`quote.render` can produce the condition required by the goal. Its premises require the quote and the decision. The decision needs the quote and budget. The quote needs eligibility and procedure. Regression discovers this dependency through `tool.provide` and `tool.need`; retrieval analysis traces the same links in order to request only the necessary facts.

Unification keeps the same variable `?equipment` between premises. It is not sufficient for an arbitrary quote and an arbitrary budget to exist. They must refer exactly to the equipment for which the response is being built.

The computation of `ceil(minutes × rateCentsPerHour / 60)` is executed in the adapter. The rule engine does not invent the 12.000 value beforehand. The contract declares an output port `cents`, which becomes known after observation. Composition works the same way when that adapter contains a far more complex algorithm, as long as we declare its conditions and results correctly.

## 5. The call circuit keeps the unknowns

[The first generated plan](../../runs/knowledge-authoring/03-composed-quote/plan-1.sop) contains three calls. Only the computation is `selected=true`. The `cents` argument of the comparison refers to the output port of the computation, not to an assumed number. After the observation confirms the sum, the executor replans and produces a call with fully determined arguments.

The actual observation of the computation is:

```sop
@observation kb.observation operation="knowledge_03-composed-quote_operation_1" tool="service.calculate" outcome="ok"
@fact_1 kb.fact concept="service-estimate" equipmentId="pump-17" cents=12000 polarity="positive"
```

The contract verifies the operation, the tool, the equipment identity, the type, and the presence of the promised result. Plan composition alone does not prove that the sum is correct; the [domain test](../../tests/v5-knowledge-demo.test.mjs) verifies it independently against the input data. For a complex external solver, a separate verifier can produce the required proof before continuation.

## 6. What current executable knowledge can express

Rules have positive premises matching facts, a conclusion, and engine-supported guards. The conclusion and guard variables originate from the premises. Explicit negation can appear as a fact with `polarity="negative"`; the absence of a fact does not become negation. In this sense, the fragment is Horn-type with variables restricted to premises, without generating new entities from the conclusion.

Comparisons and list membership can restrict a rule. General computations, optimization, aggregations, and the construction of new objects are exposed as tools. A `description` field does not extend these mechanisms. If an ontology uses a stronger semantics, the uncovered axioms are kept separate or a reasoner is invoked with an explicit contract; they are not declared to have been imported correctly merely because they became SOP strings.
