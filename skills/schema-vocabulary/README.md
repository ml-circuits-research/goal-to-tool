# Schema.org vocabulary reads

The runtime uses the complete Schema.org 30.1 all-HTTPS vocabulary. Canonical
SOP shards and their importer live in the independent knowledge world.
[Canonical world and inventory](https://github.com/ml-circuits-research/sop-knowledge-worlds/tree/614e8ce0c078f95ee4c8a74c7108e382ce89608f/docs/worlds/k.schema-vocabulary)

The pinned official JSON-LD source is 1,523,088 bytes. The importer retains
3,259 graph nodes, including 3,026 Schema.org nodes and 233 external vocabulary
records. By primary representation there are 1,017 classes, 1,696 properties,
and 546 other nodes. All 15,926 node predicates are preserved in 26,898 typed
value wires. The canonical graph includes 11,482 queryable IRI edges and 5,031
shard-local reference anchors. The 76 shards include the full context. Attic
status survives for all three attic records, and 95 records retain their
supersession links. There are 1,539 records with declared domain includes and
1,539 with declared range includes. The release's terms are provided under
CC BY-SA 3.0 with attribution. [Schema.org release](https://schema.org/version/30.1/) · [Vocabulary license](https://schema.org/docs/terms.html)

## Build and runtime

The normal toolkit build obtains the exact pinned world files and verifies
the schema, license, inventory and every shard digest. Maintainers building
offline can set `SOP_SCHEMA_VOCABULARY_WORLD` to the pinned world checkout.
The output is checked against the same canonical SOP digest in either mode.
To build just these data assets:

```sh
node skills/schema-vocabulary/build.mjs OUTPUT [PINNED_WORLD_CHECKOUT]
```

The application build emits an 11,517,952-byte read-only SQLite database,
a 2,034,325-byte lossless gzip of those bytes, a 1,485,203-byte portable SOP ZIP
with schema, inventory and attribution, and the browser reader module.
The browser uses gzip SQLite to avoid reading SOP or building SQL indexes
during a request. Native Node opens the raw database read-only. The explicit
ZIP reader checks and reconstructs the canonical graph and serves export or
inspection. The canonical importer can separately emit an exact compressed
copy of the original JSON-LD source for byte-level verification.

```js
import {openNodeSchemaVocabulary} from './skills/schema-vocabulary/node.mjs';
const vocabulary = openNodeSchemaVocabulary('./dist/schema-vocabulary.sqlite');
try {
    console.log(vocabulary.read({term: 'SoftwareApplication', operation: 'properties'}));
} finally {
    vocabulary.close();
}
```

`openBrowserSchemaVocabulary({database,wasmUrl})` in the browser module
accepts raw or gzip Database bytes. Both backends expose the same `read`,
`accounting` and `close` API. Operations include exact term lookup, declared
class/property ancestry, direct or inherited matching property domains, and
indexed literal reads. Lookup also accepts normalized exact labels. Multiple
label matches return candidates with incomplete status. A graph traversal is
bounded to 128 visits or rows and includes unresolved references where present
in the source. External references are preserved as links. The reader does
not follow them automatically or infer instance facts.

The chat planner receives an abstract `answer.schema-vocabulary` intent and
chooses its registered read provider from the compiled SOP routing policy.
English projection is limited to complete validated requests with original
Schema.org scope and a witnessed term, such as “What is SoftwareApplication in
Schema.org?” and “List properties of SoftwareApplication in Schema.org.”
The ontology opens lazily once per resource owner. General chat never
downloads either ontology distribution merely to ask an unrelated question.

## Verification

Run the built Node suite after `npm run build`:

```sh
node --test skills/schema-vocabulary/tests/built.test.mjs
```

The test compares the raw SQLite digest to the decompressed browser bytes,
compares Node and WASM against all 3,259 term records and 128 distinct sampled
reverse property domains, and verifies the actual query
plans use indexes for identity, labels, directed edges and literals. It
replays the same abstract tool request with an alternate registered provider
and checks the citation and typed range/domain receipt. Timings from that
suite separate gzip decode, native open, browser WASM initialization and
408 repeated queries across a separate 17-probe timing panel. They are local
CPU timings and do not include network
transfer. The complete world validation and source round-trip are owned by
the canonical importer and world tests.
