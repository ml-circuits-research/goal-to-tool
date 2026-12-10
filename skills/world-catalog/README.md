# Published world catalog

This read-only package projects literal scalar and set properties from the
published SOP Knowledge Worlds revision `3b2deebd85aa6ca070b7dc2ce94ff775fc891658`.
The builder audits every `k.*` world and validates the declared wire counts,
shard sizes and selected license headers against that revision. [Source catalog](https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/3b2deebd85aa6ca070b7dc2ce94ff775fc891658/docs/worlds/index.json) · [Attribution and terms](https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/3b2deebd85aa6ca070b7dc2ce94ff775fc891658/docs/worlds/LICENSES.md)

| Published or indexed quantity | Count |
| --- | ---: |
| Published knowledge worlds audited | 37 |
| Published shards and wires | 1,190 / 417,018 |
| Published SOP shard bytes | 58,109,738 |
| Worlds with retained facts | 33 |
| Retained source wires | 32,526 |
| Indexed entity records | 32,331 |
| Recorded value attestations | 154,030 |
| Hand-core / imported value attestations | 109,770 / 44,260 |
| Canonical and declared alias lookup names | 21,122 |
| Compressed catalog size | 3,446,722 bytes |
| Manifest and lazy shard count | 51,803 bytes / 512 shards |
| Largest individual data shard | 11,948 compressed bytes |

This distribution includes shards explicitly tagged CC0-1.0, public domain,
or both. It excludes 360,689 wires outside that profile. Within the selected
profile, the exporter counted 1,712 upstream derivations, 13,037 vocabulary
or other non-entity wires, 8,117 rows without a complete textual lookup
identity, and 937 rows without a supported property. Useful source aliases
are copied into the name index without counting them as fact wires. The
full per-world and per-license inventory is in the manifest and available
through `describe()`.

Values are retained from source declarations without running the upstream
rules. Schema identity components stay distinct, including composite names
such as a city and country. An assertion preserves its source wire, line,
revision, license, named-author marker when present and original credit
references. A scalar conflict is returned as a conflict. Missing, ambiguous,
and over-budget requests have separate statuses. Typed reference graphs,
non-scalar fields and derived assertions fall outside this pack. Catalog
coverage does not imply completeness of any real-world attribute.

## Integration

```js
import {openWorldCatalog, worldCatalogTools, groundWorldCatalogFact}
  from './skills/world-catalog/index.mjs';

let opening;
const worldCatalog = {
  async lookup(input, options) {
    opening ??= openWorldCatalog({
      loadShard: path => fetch(new URL(path, catalogAssetsUrl))
    }).catch(error => {
      opening = undefined;
      throw error;
    });
    return (await opening).lookup(input, options);
  }
};

const plan = await groundWorldCatalogFact(goalSop, {
  text: originalQuestion,
  store: worldCatalog
});
// Register worldCatalogTools and provide context.worldCatalog to the session.
```

Serve the files in `assets/` under one directory. Opening reads just the
manifest. A scoped lookup reads one name bucket and at most one fact bucket,
with integrity checks on both. The optional grounder accepts one complete
unqualified property question expressed with an “of” or possessive phrase.
It checks the semantic circuit and literal entity and attribute strings
before any store call, then requires an unambiguous source-backed result.
For example, the packaged brainVSS reader and grounder resolved
“What is the symbol of the second?” to the unit schema. Reader output that
loses or changes an entity or property remains unmatched.

The `knowledge.lookup-world-catalog` tool accepts
`{entity, attribute, world?, type?}`. Its public result carries source records
in `value.citations`. Use `find(entity, {world?, type?, limit?, signal?})` or
`lookup(input, {limit?, maxBytes?, signal?})` directly when typed data is already
available. The two buckets used to look up Lithuania's capital occupied
13,635 bytes in total, in addition to the once-per-store manifest.

## Reproduce

```sh
node skills/world-catalog/build.mjs ../sop-knowledge-worlds /tmp/world-catalog
diff -qr skills/world-catalog/assets /tmp/world-catalog
node --test skills/world-catalog/catalog.test.mjs
```

The adjacent upstream checkout must be at the pinned revision. The builder
reads its Git objects and requires no network. The tested rebuild produced
identical files. No question corpus, answer labels, or model training data
enters this catalog.
