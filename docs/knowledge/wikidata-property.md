# Wikidata property vocabulary

This pack preserves three live Wikidata Query Service exports independently. The pinned source queries contain English labels, aliases and descriptions, datatypes, property classes, subproperties, inverse properties, related properties, stated equivalents, and explicit `wikibase:directClaim` links. The queries ran separately and do not constitute an atomic Wikidata snapshot. The full property constraints query did not complete. The pack contains no complete constraints export, instance-answer dataset or role-equivalence inference.

The publisher is Wikidata Query Service and the intake identifies the data as CC0-1.0. Original input and query digests are pinned in [source-intake.sop](../../knowledge/wikidata-property/source-intake.sop). The generated release retains the full queries, source URLs and available acquisition timestamps. The hashes name the bytes that were actually imported. [Wikidata licensing](https://www.wikidata.org/wiki/Wikidata:Licensing)

## Build the pack

```sh
node knowledge/wikidata-property/build.mjs \
  ../local-data/wikidata-schema/2026-12-11 \
  ../local-data/wikidata-schema/property-pack-new
```

Node requires `node:sqlite` and the upstream SOP checker at the workspace sibling location. Pass the absolute path of the checker module as the third argument for another layout. The source folder must contain the three pinned JSON responses, their query files and both intake manifests. The builder publishes to a new directory only after the on-disk shard, database, digest and source comparisons pass. Keep raw and built assets outside Git.

The canonical distribution is a directory of gzip SOP shards and a release manifest. Each shard has an explicit source digest and publisher, a one-based export row and one typed cell per present binding other than the property IRI held by its row. Unbound variables are represented by absent cells. Present terms retain exact lexical text, RDF term kind, language and datatype. Blank-node terms, if present in another export, retain their source-document scope. Rows that recur across exports remain distinct evidence occurrences. The manifest and every shard are validated by the upstream checker.

SQLite is derived from values decoded from the written SOP shards. It stores the recoverable rows plus separately projected statements and a rebuildable label, alias and description index. Property IDs and `directClaim` IRIs use exact source bindings. The short `P…` ID is only a lookup/display key. Unresolved property references remain exact IRIs in statements. The SQLite file carries the same release ID and carries no WAL dependency.

## Read or propose properties

```js
import { openPropertyVocabulary } from './knowledge/wikidata-property/index.mjs';

const vocabulary = openPropertyVocabulary(pathToDatabase);
try {
  const proposals = vocabulary.search('example field description', {limit: 8});
  const declared = vocabulary.read('P31', {limit: 32});
  const statements = vocabulary.relations('P31', 'http://wikiba.se/ontology#directClaim');
} finally {
  vocabulary.close();
}
```

`search` ranks exact labels or aliases ahead of shared terms when evidence permits, and uses descriptions for weaker cues. The candidate list includes property IRIs, explicit direct-claim IRIs, attributed notes and matched terms. Notes are short previews. Use `read` with the returned `next` cursor for complete underlying bindings, or `relations` for one exact directed metadata predicate. Reverse lookup returns all matching candidates up to the requested limit, including incoming assertions to unresolved IRIs. Limits and the `complete` flag refer to this index search, not the completeness of Wikidata, the requested class, or an answer. Lexical ambiguity remains visible.

Install [propertyVocabularyTools](../../knowledge/wikidata-property/tool.mjs) with `context.propertyVocabulary` to get a native `source-property-candidates` observation. It can satisfy a goal to propose property metadata. It cannot establish an instance fact, certify an event-role equivalence, or choose the user's intended property.

## Verified release coverage

| Measure | Count |
|---|---:|
| Distinct property IRIs | 14,127 |
| Original binding rows across the three exports | 150,323 |
| Canonical SOP wires | 452,521 |
| Canonical gzip shards | 148 |
| Statement occurrences / distinct exact statements | 180,483 / 135,694 |
| Distinct explicit direct-claim IRIs | 14,127 |
| Unresolved referenced property IRIs | 4 |
| Compressed SOP shard bytes | 4,735,450 |
| SQLite bytes | 115,408,896 |

Independent read-only comparison checked all 150,323 archived source bindings against SQLite after import. Two full builds produced byte-identical canonical shards and the same SQLite SHA-256, `2749f5c966c8d96e8efa4fbd721c68daf28b28091640c327aec21fcaae64678b`. A single-core checked build took approximately 15 seconds and peaked at about 414 MiB RSS on the development host. Exact lexical terms, token postings, property pages and reverse-predicate lookups use indexes.

A hash-sampled source-recovery check used 200 original labels and 200 original aliases, with distinct property IDs within each group. First candidate recovery was 200/200 for labels and 193/200 for aliases. All 400 source properties appeared within eight results. Across the 400 warm local lookups, median latency was about 1.2 ms and the 95th percentile about 2.4 ms. These are indexed lexical recovery checks against the same source vocabulary.

## Use in investigation

A planner can request property candidates with the original semantic frame, its anchored participant, asked role and outstanding scope intact. A separate native operation can test the relation direction and expected argument shape on attributed source facts. An alias or stated equivalent is usable for discovering candidates. Neither supplies a missing role mapping by itself. Keep YAGO origins separately if a later importer joins them. A shape that merges source properties may omit a source distinction, and aliases may lead to several different predicates.

For an intuition study, measure candidate recall and ambiguity over held-out property families, inverse directions and aliases derived from source schemas. Then measure how often a separate relation verifier can prove the unchanged goal. Useful features include exact evidence kind, answer datatype, compatible role positions and unresolved qualifiers. Compare against the lexical baseline and separate retrieval errors, source misses and verification failures. No model was trained or connected to ordinary chat in this stage.
