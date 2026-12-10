# Freshness, exhaustiveness, and choice of an answer

Version 3 interprets these requirements from threads `semantic-goal.preference`. The request remains a valid semantic-goal circuit: the main task links them through `given`, and unknown values remain queries. The engine does not introduce timestamps or additional fields into the upstream schema.

## 1. A complete, executable request

The following circuit asks for the complete list of red objects, accepting information about objects observed in the last five seconds:

```sop
@task semantic-goal.task concept="answer" agent=assistant theme=$query given=$complete given=$selection given=$fresh given=$page
@query semantic-goal.query concept="item" property="red" theme=asked
@complete semantic-goal.preference concept="knowledge" property="coverage" theme="complete" topic=$query
@selection semantic-goal.preference concept="query" property="selection" theme="all" topic=$query
@fresh semantic-goal.preference concept="knowledge" property="max-age" quantity=5 unit="second" topic="item"
@page semantic-goal.preference concept="retrieval" property="page-size" quantity=2
```

This is the same semantic-goal grammar used for requests and context. The operational interpretation is in [controls.mjs](../../lib/controls.mjs); [the SOP register](../../catalog/control-options.sop) enumerates all options. `topic=$query` limits the preference to that query; `topic="item"` applies it to a concept; absence of `topic` establishes the general rule.

The `coverage="known"` value allows use of already available confirmed answers. `coverage="complete"` also requires evidence of source coverage. `selection="unique"` requires a single distinct value; `first` picks the first value by deterministic canonical order; `all` produces a typed list. `first` does not mean numeric minimum, best result, or the first row from the server.

## 2. What is a recent observation

A domain fact and its evidence metadata are separate things:

```sop
@item semantic-goal.info concept="item" property="red" theme="old-item"
@evidence semantic-goal.info concept="evidence" theme=$item time="2026-12-08T06:00:00Z" source="inventory"
```

`item` is the information about the world. `evidence` says when it was observed and where it comes from. Without such a thread, the initial information has unknown observation time. It can be used under the default `known` policy, but it does not prove satisfaction of an age limit.

Time is ISO 8601 with explicit timezone. Future timestamps are not eligible; external sources cannot install future metadata as recent evidence. The clock is provided by the host; temporal demonstrations fix it for reproducibility.

After a regular tool, receipt of the observation establishes its time. An adapter that delivers a historical snapshot must declare its real time through the source protocol; reading a cache must not be presented as a new verification of reality. Import into SQLite preserves the fact's time. A simple lookup does not refresh it.

Additional controls are `knowledge.observed-after`, with absolute timestamp, `knowledge.freshness="current-run"`, and `knowledge.source`, with source identity. Request preferences take priority over those from context; within the same provenance, the query-level setting is more specific than the concept-level one, then the global one.

## 3. How freshness influences planning

[FreshnessView](../../lib/freshness.mjs) filters eligible facts before query resolution, inference, planning, and real precondition checking. Expired facts remain in history; they cannot automatically justify a new invocation.

A query may have a more permissive exception than the concept rule. Therefore queries receive candidates from raw memory and verify them directly with their own specific policy; a prior global filtering does not permanently erase their options.

For conclusions produced by rules, the time is the oldest time of the premises, and eligibility respects the premises. A new fresh proof can replace the support of an identical conclusion, keeping the ID. The support index and dependent conclusions are updated; a circular proof is not accepted.

A result computed and observed by a tool has the actual time of the computation. The arguments and preconditions were verified at consumption, including any query exceptions. An age limit is not reapplied retrospectively to each ancestor of such an artifact. Semantic invalidation of supports continues to withdraw dependent results. The provenance of a source can be traced back to the base proofs.

The `progress.sop` trail includes the time and the source of the fact, as well as `agent.evidence` records for introductions and reobservations. These preserve historical metadata; the fields in `agent.fact` describe the final metadata of that identity.

## 4. What a search tool must declare

The complete catalog is [examples/knowledge/catalog.sop](../../examples/knowledge/catalog.sop). The link between scanning and coverage is:

```sop
@scope sg.pattern concept="item" property=?category
@scan_search tool.search tool=$scan pattern=$scope source="inventory" cursor="cursor" pageSize="limit"
```

This is a catalog fragment, in which `$scan` is fully defined. `pattern` describes the surveyed population. Its variables come only from the call inputs. `source` names the concrete authority. `cursor` and `pageSize` indicate typed tool ports; those ports have explicit initial values and do not change the meaning of the selector.

`tool.provide` makes the tool discoverable for an ordinary query. `tool.search` additionally declares the ability to justify exhaustiveness. A read that returns a row without this declaration does not certify a complete search.

## 5. The effective observation of the first page

This is the full response from [the complete execution](../../runs/knowledge/complete/iterations/001.observation.sop):

```sop
@observation semantic-goal.info concept="tool-result" name="knowledge_complete_operation_1" property="ok" agent="inventory.scan" given=$observation_fact_1 given=$observation_fact_2 given=$observation_page
@observation_fact_1 semantic-goal.info concept="item" property="red" theme="drill"
@observation_fact_2 semantic-goal.info concept="item" property="red" theme="hammer"
@observation_page semantic-goal.info concept="search-page" name="inventory-1" property="partial" quantity=2 theme=$observation_value_1 location="start" time="2026-12-09T06:00:00.000Z" source="inventory" destination="2" topic="item"
@observation_value_1 semantic-goal.info concept="value-record" quantity=3 theme=$observation_value_2 theme=$observation_value_3 theme=$observation_value_4
@observation_value_2 semantic-goal.info concept="value-field" property="concept" theme="item"
@observation_value_3 semantic-goal.info concept="value-field" property="property" theme="red"
@observation_value_4 semantic-goal.info concept="value-field" property="polarity" theme="positive"
```

The `search-page` record is protocol metadata, not a business fact and not an executable instruction. `theme` contains the exact selector; `name` identifies the snapshot; `location` is the requested cursor; `destination` is the next cursor; `quantity` counts the rows of this page.

On the final page, `property="complete"` and `destination` are missing. The certificate is accepted only if the traversal started from the initial cursor and continued without skips, in the same snapshot. An isolated final response does not demonstrate that the previous pages were read.

## 6. What the engine checks between pages

[search.mjs](../../lib/search.mjs) simultaneously checks the source identity, the selector, the cursor, the row count, the snapshot, and its time. The rows then continue through the observation contract and the fact schema.

A repeated cursor is rejected. Different values for the same functional identity, in different pages of the same snapshot, are rejected. Identical repetition of a row is allowed.

If the source changes the snapshot in the middle of the traversal, the partial coverage is withdrawn and the tool scan restarts from the beginning, within the budget. A page from an incompatible snapshot is not mixed with the previous prefix. The SQLite client detects an expired cursor through the database generation; the execution stops explicitly with the need for a coherent observation if this traversal can no longer continue.

The coverage proof is not permanent. A confirmed change of a fact in the selector, including the appearance of a new fact after an empty result, withdraws the affected certificate. A reobservation with the same current content updates the metadata without inventing a new object. The page that builds precisely that certificate is treated atomically together with its records.

## 7. Empty list, ambiguity, and insufficient information

| Situation | Result |
|---|---|
| A known distinct value, without an exhaustiveness requirement | Can bind the query |
| Multiple values, `selection="unique"` | `needs_input` |
| The source fully traversed, no result, `selection="all"` | Empty list, then continuing the task |
| The source fully traversed, no result for a scalar value | `not_found` |
| There are matching rows, but all are too old for the request | `needs_observation`, not an empty list |
| There is no tool or store that can certify the required coverage | `needs_coverage` |
| The budget was consumed before exhaustiveness | `budget` |

Failure-based negation is not used to turn the absence of a fact from memory into its inexistence in the world.

## 8. SQLite and derived knowledge

The `knowledge.store="external"` preference selects the store provided by the host. The engine builds relevant selectors through rule regression and preconditions, loads pages, and retains metadata. The browser HTTP client uses the same SOP protocol as Node. The full guide is in [storage.md](../architecture/storage.md).

Coverage of a selector from a fact store does not automatically prove exhaustiveness of all conclusions of a theory. If a concept can be derived through rules, an empty scan of that concept in SQLite is not proof that the rules have no other solutions. The profile rejects this conclusion. For an exhaustively deductive answer, a tool can be declared that fully evaluates the problem and emits the certificate for that selector.

## 9. Executable results

```sh
node examples/knowledge/run.mjs
node --test tests/preferences-knowledge.test.mjs tests/coverage-consistency.test.mjs
```

| Case | Observed result | Calls |
|---|---|---:|
| Existing knowledge | Answer with the known value | 1 |
| Freshness required | Re-observe and answer with `drill` | 2 |
| Complete list | Two pages, then `drill, hammer, saw` | 3 |
| Uniqueness with full coverage | Detect three values; do not choose arbitrarily | 2 |
| Empty population | Confirm no matches and produce the empty list | 2 |
| Snapshot changed | Resume enumeration and include the new object | 5 |
| Certificate omitted | Reject the observation | 1 |
| Cursor repeated | Reject the continuation | 1 |

Results are in [runs/knowledge](../../runs/knowledge/). The tests additionally verify query freshness exceptions, SQLite sources, budgets, prohibitions, future timestamps, and invalidation of exhaustiveness after a write.
