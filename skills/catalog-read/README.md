# Indexed source records

The catalog skill compiles a closed SOP policy that associates whole validated semantic questions with a declared source and a public field. An authorized query requests the abstract `answer.source-question` intent. The existing ReAct planner can select the read-only catalog provider and continue to an alternative on a definitive miss. The provider rechecks the original circuit before opening or querying any catalog. Selected passages, tables and proof boards retain their own scopes.

The initial policy exposes the Pantheon 1.0 PERSON table's reported birthplace, occupation and birth year. The world preserves every original field and stable source ID, including unknown and approximate dates and source geography. The read path does not interpret birthplace as citizenship or nationality. Same names require choosing a cited source record; the follow-up is checked against the original name and stable source ID. Absence is attributed to the selected source. [Publisher data](https://pantheon.world/data/datasets) and [CC BY-SA 4.0 terms](https://pantheon.world/data/permissions).

Build the indexed package from the immutable source revision declared in `sources.mjs`. An optional offline worlds checkout is verified by the same inventory and shard digests.

```sh
node skills/catalog-read/build.mjs OUTPUT [WORLD_CHECKOUT]
SOP_PANTHEON_SQLITE=OUTPUT/pantheon-1.sqlite node --test skills/catalog-read/catalog.test.mjs
```

The standard toolkit build includes the policy in `conversation-tools.zip`, exports the portable client module `catalog-facts.mjs`, and publishes separate native SQLite and compressed SQLite assets. Node opens the database read-only. The WASM client decompresses the same indexed SQLite bytes and opens them query-only. Neither backend parses SOP or rebuilds indexes on first use. The app opens the source lazily and reuses a handle per shared resources object.

The first package contains 11,341 entities and 33,508 public source assertions derived from 51 canonical SOP shards. Raw SQLite is 2,265,088 B and gzip transfer is 923,411 B. Two builds generated identical SQLite and gzip digests. These sizes are file sizes.
