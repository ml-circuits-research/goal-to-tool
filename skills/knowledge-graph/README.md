# Local Wikidata5M graph

The optional Node graph reads the complete raw Wikidata5M relation list
and both published alias members. Each edge retains its Q/P/Q IDs and
original one-based row number. Each alias retains its original member
row, cell ordinal and text. Alias order is supplied by the upstream file
and does not establish a canonical or preferred label. [Dataset format and downloads](https://deepgraphlearning.github.io/project/wikidata5m)

The validated import contains 21,354,359 edge rows. It retains 4,813,491
entity alias rows with 24,021,703 cells and 825 property alias rows with
3,589 cells. Explicit IDs still work when an alias is absent. The local
SQLite artifact is approximately 4.1 GiB and is not tracked or shipped to
the browser.

This is a historical source snapshot. Its raw format has no qualifiers,
statement ranks, dates or independent verification of current truth.
Lookups report observed relationships in the snapshot. They preserve
multiple matching values within the declared bound and distinguish
incomplete results, missing edges, and ambiguous entity or relation
aliases. The reader does not resolve a name ambiguity by looking for an
edge matching the requested property. The selected graph carries no
training or benchmark inputs.

## Build and inspect

Use the raw graph gzip and the two-member alias tarball. The expected
digests below pin the exact input bytes. The build verifies digests,
source rows, SQL accounting and integrity before atomic publication. It
stages temporary files next to the requested database. An exception or
supported abort removes its own staging directory. A forcibly killed
process may leave an unpublished staging directory.

```sh
node skills/knowledge-graph/build.mjs GRAPH_GZIP ALIASES_TAR_GZIP OUTPUT_SQLITE \
  a7ee770df8df494e92fc9b9ebdbf446663e3b2c30674fd3e4bf38616a1d8bacc \
  0330f580c9f7a57cbad949ac380835fdd2a2e14d96cc0f13fc435401d6b463a8
node skills/knowledge-graph/export.mjs OUTPUT_SQLITE NEW_SOP_DIRECTORY
```

The export projects all edges, alias owners and alias cells into
deterministic, bounded SOP shards with at most 2,000 data wires apiece.
Each shard embeds the same source header with the graph and alias hashes.
The inventory lists shard digests and row counts. The SQLite database is
the ordinary runtime input. The optional SOP export is much larger.

The library entry points are `openGraphStore`, `graphTools`,
`groundGraphProperty`, and `goal.sop`. The optional integrated workspace
Node entry accepts `createWorkspacePipeline({graphDatabasePath})` and lazily
opens the graph on the first eligible read. Its provider advertises the
shared verified-property effect and contributes exact source row citations.
Without an explicit path this graph is not opened. The graph is not
consulted in selected private passage, proof, or table scopes.

The Node graph option also registers the existing factual snapshot and world
catalog as independent providers of the same named-property goal. Each
structured provider must resolve the complete checked semantic query and
cite its own asserted record. A shared name across datasets does not link
their record identities. Graph ambiguity removes only that provider attempt
from the proof. If the other sources cannot establish the property, the
conversation can show the graph's alternatives with their IDs.

When the native planner exhausts a property read and the graph reports two or
more exact alias matches, the session can ask for one listed ID or its number.
If both the entity and relation need clarification, it asks in succession.
Each reply adds a typed input binding while preserving the original semantic
goal and previously selected bindings. The graph checks that the selected ID
matches the unresolved alias in the same graph and alias snapshots before it
reads the property. The resulting answer uses the selected graph record's
available labels and row citations. Replying with an unlisted value leaves the
question pending. Use Cancel to discard it and ask a new question.

The shared mechanism accepts an `observed-input-ambiguity` fact only from a
contract-checked read whose continuing miss declares that exact optional input
binding. Options are data records and display labels. They carry no executable
plan. Once the user selects one, the planner searches again with the remaining
step and cost budgets and considers only read contracts that support the
selected bindings.
