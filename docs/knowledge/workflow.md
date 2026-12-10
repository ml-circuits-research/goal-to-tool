# Procedure: from new knowledge to verified behavior

## 1. Define the result you verify

Write a concrete semantic-goal request and the observable success criterion before import. For the delivered example:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="pump-17" given=$external
@external semantic-goal.preference concept="knowledge" property="store" theme="external"
```

Success means a `quote-report` for `pump-17`, with the sum computed from the declared duration and rate, plus comparison against the budget. It does not mean repairing the equipment. No tool in this catalog performs a repair. The task semantics are declared in [catalog](../../examples/knowledge-authoring/catalog.sop), and the algorithms in [adapters](../../examples/knowledge-authoring/adapters.mjs).

Separate requests that must succeed from those that must remain without a justified solution. Include a new ID, an unknown model, an unmet eligibility condition, and an unmapped source value. These examples prevent confusing memorization of answers with reuse of contracts.

## 2. Identify exactly what is missing

| Observation | Appropriate modification |
|---|---|
| The concept and tools exist; the required equipment is missing | Add a batch of facts without changing the engine. |
| Two sources name the same thing differently | Declare a mapping with justification and collision tests. |
| The required facts exist, but their relationship is not declared | Add a rule in the supported logic fragment. |
| The semantic request uses roles that do not correspond to domain fields | Add `query.role` or the goal semantics via `goal.want`. |
| A calculation or effect is required that has no producer | Add a contract and an adapter; fact import does not invent computation. |
| A required mechanism is missing, for example generic execution over a collection | Design that mechanism or a batch tool; do not hide it in a textual description. |

## 3. Fix the semantics before mapping the columns

For each concept, specify in the catalog and in the domain documentation:

- What an instance represents and what `fact.key` identifies.
- The meaning of each field, the unit, the type, the allowed values, and the policy for absent values.
- Whether it is current state (`state`), historical evidence (`receipt`), or a conclusion computed by rules (`derived`).
- The source authorized to update that fact and the time at which the information was observed.
- What query, rule, or precondition consumes the information.

In the example, `rateCentsPerHour=8000` is a rate of 8.000 euro cents per hour. The number `8000` is not automatically converted from euros, lei, or seconds. A source with different units requires an explicit conversion in the preparation adapter; the delivered CSV mapping does not interpret units.

`observedAt` is a UTC epoch millisecond count. The import moment does not automatically replace the observation moment. For a source that does not provide a justifiable time, keep the time unknown; do not fabricate freshness.

## 4. Build the package and a staging base

A package contains the SOP manifest, the complete catalog, and the local files declared in the manifest. Paths remain within the package directory. There is no JavaScript code indicated by the manifest to be executed automatically. Tool adapters are provided separately by the host application.

Start from the [maintenance package](../../examples/knowledge-authoring/manifest.sop) and change only what the new domain entails. Keep the original sources and the description of the transformations. When a mapping claims that two identifiers name the same entity, record the reason in the package revision; the validator can validate the form of the mapping, not the reality of the equivalence.

```sh
node scripts/knowledge.mjs validate examples/knowledge-authoring/manifest.sop
node scripts/knowledge.mjs preview examples/knowledge-authoring/manifest.sop --db staging.sqlite
```

`validate` does not open a base. `preview` does not modify facts, but can create the base file and its metadata if they do not exist. For isolated evaluation, use a dedicated staging path. Preview produces a digest of the package content, the base snapshot, and the decision for each entry: insert, update, refresh, unchanged, or reject.

## 5. Examine conflicts, then apply exactly the verified batch

The executed policies are:

| Policy | New fact | Same value and source | Different value |
|---|---|---|---|
| `reject-conflict` | Insert. | Can refresh the time; an identical replay does not change the generation. | Reject. |
| `same-source-newer` | Insert. | Keep the best evidence; the replay is unchanged. | Accept only the same source and a strictly newer known time. |

A different source does not automatically win because it has a larger timestamp. A conflict within a batch rejects the entire batch. Different values for the same identity within the same batch are not resolved by line order. Knowledge `derived` is not imported as an already proven result; it imports the premises and lets the rules produce the justification.

The following command is a template: replace the two values between the angle brackets with the exact values from the `preview` report.

```sh
node scripts/knowledge.mjs import examples/knowledge-authoring/manifest.sop --db staging.sqlite --snapshot '<snapshot-din-preview>' --digest '<digest-din-preview>'
node scripts/knowledge.mjs check examples/knowledge-authoring/manifest.sop --db staging.sqlite
```

If the files have changed, you get `stale_package`. If the base has changed, you get `stale_snapshot`. Re-run the preview and re-evaluate the differences. Do not automatically replace tokens in a loop that hides content changes or conflicts.

`check` runs after import and does not undo the import on its own if a check fails. That is why staging and acceptance tests precede application to the database used by the service.

## 6. Prove semantic use

Run at least the following checks, adapted to the change:

| Change type | Positive test | Boundary test |
|---|---|---|
| Data | The query retrieves the canonical value and the provenance. | Unknown alias, old timestamp, conflicting identity. |
| Rule | Premises from distinct sources produce the expected conclusion. | The absence of a premise does not produce the conclusion; withdrawing the support invalidates it. |
| Tool | A goal leads to the correct call, with arguments determined from facts. | Incompatible result, lost precondition, timeout or uncertain effect, depending on the nature of the tool. |
| Goal/query | The semantic-goal roles are projected correctly and the requested value is bound. | Multiple values require clarification; the absence of a value is not filled in by assumption. |

For each case, keep the request, the plans, the observations and the progress trail. Verify the result through a criterion independent of the mere `status="solved"`: the computed sum, an actual state of the adapter, the absence of a forbidden call, or the same identity of the effect after restart. Do not write adapters that respond based on the test case name.

[The delivered test](../../tests/v5-knowledge-demo.test.mjs) checks the sources of the premises, the sum of 12.000 euro cents, the refusal of justification for uncovered cases and the reuse of the same catalog for an entity added later.

## 7. Declare preferences and policies separately

Operational preferences are expressed through `semantic-goal.preference` in the request or context. The [Register of the 41 controls](../../catalog/control-options.sop) and the [preferences guide](../guides/preferences.md) specify what the engine actually interprets. For example, this request uses the external repository and asks for a two-second timeout for a call:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="pump-17" given=$external given=$timeout
@external semantic-goal.preference concept="knowledge" property="store" theme="external"
@timeout semantic-goal.preference concept="execution" property="call-timeout" quantity=2 unit="second"
```

The facts of a source cannot implicitly replace these options. An imported row stating that a piece of equipment is eligible does not cancel the prohibition on executing a tool and does not increase the application's budget. In the catalog, `policy.scope` establishes the categories of tools allowed for query or task, `policy.forbid` expresses a prohibition, and `policy.penalty` adds a cost to an allowed candidate. A penalty does not cancel a prohibition, and the preferences of the request cannot exceed the firm limits of the host.

When you add a business rule, decide whether it describes a derivable fact, a call condition or a usage policy. Do not import preferences as derived factual truths. Test the change in selection behavior and the preservation of prohibitions separately, using the same fact base.

## 8. Publish a reproducible revision

Keep the manifest, source files, catalog, digest, import report, and acceptance results. The package version is a declared identifier; the digest identifies the verified bytes. These serve different purposes.

For an existing database, repeat the preview against the real target and apply only after reviewing the differences. A staging copy does not provide a valid snapshot token for another database. Changing rules and contracts also requires a new catalog in the host; resuming a checkpoint with a different catalog remains rejected by the existing execution identity mechanism.

The report of the agent that adds knowledge must specify: what sources it used, what mappings it introduced, what new behaviors it demonstrated, what cases remain uncovered, and what commands reproduce the verification. The number of imported wires does not substitute for this evidence.
