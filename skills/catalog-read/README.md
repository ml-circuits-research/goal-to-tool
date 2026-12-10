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

## GeoNames city records

The second declarative policy exposes recorded population, primary country, source elevation in metres, and time zone. It combines the complete official `cities15000` extract with the companion `countryInfo` table from 2026-12-10. The canonical SOP preserves the original city and country fields, the publisher's aliases and stable GeoNames IDs, and the primary and secondary country codes as separate fields. Population and other values refer to the pinned source snapshot. The database does not infer citizenship, distances, current population or the meaning of an unqualified ambiguous name. [GeoNames extract and CC BY 4.0 terms](https://download.geonames.org/export/dump/).

The client and server load only the source selected by the verified question. The city database exposes 107,312 public field values for 34,272 cities. It holds 360,933 normalized name-to-record pairs, representing 345,458 distinct aliases. Ordinary lookup uses the indexed name, exact record and field, with a separate country qualifier check where supplied. An ambiguous name yields cited choices. More than sixteen matches require narrower criteria. A source-qualified miss uses the pinned inventory citation and does not silently discard the requested country.

City SQLite is 16,867,328 B raw and 6,831,298 B gzip. Combined with Pantheon, the packs total 19,132,416 B raw and 7,754,709 B gzip. Runtime requests choose one file per source, using native SQLite or the compressed WASM path. Explicit build commands are reproducible from the pinned world checkout.

```sh
node skills/catalog-read/build.mjs OUTPUT WORLD_CHECKOUT geonames-cities
SOP_GEONAMES_SQLITE=OUTPUT/geonames-cities.sqlite SOP_GEONAMES_RAW=WORLD_CHECKOUT \
  node --test skills/catalog-read/geonames.test.mjs
```

### Native catalog goals

The tool bundle includes [native-goals.sop](native-goals.sop). It declares two
wanted facts independently of provider registration. A named read asks for
`verified-catalog-read` with the original validated request, its entity and its
field. A follow-up asks for `source-field` with the exact selector bound by a
nested `source-focus` query, a field and the current turn. The nested query
constrains the owner, catalog profile and preceding user turn. A complete checked
receipt supplies the record identifier, source revision and source citation.

Each provider declares its own typed parameters and matched effect. Registering
a substitute that provides the same fact is sufficient for planner discovery.
The real SQLite regression registers two differently named providers per
effect and checks that the less costly eligible one is used. It sends identical
turn requirements to a fresh session and after an intervening turn to verify
that absent or stale focus never supplies a record.

The Node integration can test these contracts with
`resources.nativeCatalogGoals = true` and matching tool assets. The follow-up
projection requires a validated reading with a concrete name in the witnessed
reference role and a single matching catalog field. The projection does not
supply a record ID. Selected private sources and strict mode do not use
referential catalog lowering. Unsupported reference forms can still require the
user to name the entity explicitly.
