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

### Typed nested property goals

`relational.mjs` exports `graphRelationalTools` and
`graphRelationalRequest({entity, fields})`. With Node, register those tool
definitions, append `relational-goals.sop` to the compiled catalog, and supply
an open graph store as `context.graphStore`. Submit the request to the existing
`ThinkingSession`. For example, the fields `["P50", "P27"]` on subject
`"Q41567"` ask for citizenship of the entity observed as author. The request
contains typed query dependencies. The planner finds providers from their
effects. The next read receives the observed source identity, which includes
the entity ID and both snapshot hashes. A complete terminal result can contain
several cited targets. A missing, truncated, or ambiguous intermediate cannot
supply a unique target. A finite query may revisit a source entity. The
request builder validates the semantic circuit and the planner controls
execution with its existing budgets. The test panel lengths do not limit the
accepted circuit length.

The opt-in `parameterOnly: true` registration mode emits native `tool.param`
ports without a required boxed `input` port. Definitions use
`nativeParameters: true`, SOP-returning bindings, an empty `inputFields` list,
and required typed `parameters`. Optional generated ports and the old
input-correlated convenience dependency descriptors are rejected in this mode.
Native SOP preconditions can still refer to the individual typed ports.
Optional outputs that only materialize for some observations use effect
`outputs` mappings and declared typed output ports. The names `input`,
`status`, `complete`, `usable`, `epistemic`, `value`, `evidence`, and
`summary` are reserved by the receipt envelope. The handler and receipt see a
record assembled from already-bound arguments. Pure, read and write contracts
retain their existing kind and outcome policy. Parameter-only tools participate
through independent SOP goals and effects. They have no automatically
generated tool-name intent that takes a boxed `theme`.

The frozen panel contains four source-generated queries at each length of two,
three and four relations. It was derived using raw indexed rows, outside the
provider and planner, and exercises 36 relation steps and 37 exact edge
receipts against the pinned source. This tests direct semantic goals and source
evidence. The new path has no English formalizer or chat entry integration.

```sh
node skills/knowledge-graph/freeze-relational.mjs /path/to/graph.sqlite /tmp/relational-panel.mjs
cmp skills/knowledge-graph/relational-panel.mjs /tmp/relational-panel.mjs
SOP_WIKIDATA5M_SQLITE=/path/to/graph.sqlite node --test skills/knowledge-graph/relational.test.mjs tests/parameter-only-tools.test.mjs
```

In the Node workbench, set `graphRelationalQueries: true` alongside
`graphDatabasePath` to try nested graph questions. The strategy uses the
ordinary reader's exact semantic ownership circuit and retains it in the
trace. It can render a cited answer when each intermediate relation resolves
to one source identity. A blocked request can show matching IDs and verified
earlier evidence without asserting a terminal answer. Ask a new complete
question to narrow the selection. A standalone ID only continues a pending
single-property clarification. The nested strategy is opt-in and does not
alter the normal graph setting when disabled.

The optional Node strategy also installs a declared investigation for a blocked
entity identity. It preserves the requested name and source and lets the
existing planner acquire a bounded candidate inspection. The graph reports
exact indexed alias matches and any complete source descriptions available on the relation named by
`alias-investigation.sop`. Alias and description citations
describe the candidates. They do not resolve the intended entity or establish
the requested property. The source marks truncated candidate lists.

The general `investigation.spec` declaration pairs a blocked fact pattern and
its unresolved role with a distinct typed discovery fact. A declaration must
retain its grounded scope. The executive considers it after the ordinary
search returns complete but blocked and only executes a read or pure plan
within the existing permission and budget checks. Actual observations may
guide a later independent verification plan. Candidate receipts alone cannot
satisfy the original fact pattern. The assessment records the blocked
obligation, discovery goal, selected proof and estimated cost.

Blocker diagnostics describe the current catalog and explored branches. A
missing-compatible-capability result means this catalog supplied no matching
effect for that obligation. Other catalogs may have a provider. A scoped miss
records an attempted read that did not establish the requested information.
It does not establish absence across sources.
