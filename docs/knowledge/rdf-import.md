# Streaming RDF knowledge import

The server-side build command accepts pinned Turtle-star archives and emits
schema-checked SOP followed by an indexed SQLite derivative. Runtime chat
does not load the importer or its build-only dependencies.

## Reproduce the bounded YAGO pilot

Install the toolkit development dependencies with `npm ci`. Place the five
original archives beside the independently recorded `intake.json` in the
source directory. Supply the `soplang-nlu` schema checker from a compatible
checkout. The output directory must be new.

```sh
node tools/knowledge-import/import-rdf.mjs \
  ../local-data/yago-4.6 ../local-data/yago-4.6/pilot-sop-sqlite \
  ../soplang-nlu/lib/schema.mjs 1000000
```

The CLI imports the entire schema and at most one million parsed quad
occurrences from each of facts, labels, taxonomy and metadata. It verifies
the full source archive hashes even for prefix-only outputs. The generic
`importRdf` API accepts explicit source descriptors for different pinned
releases. This input profile expects one Turtle-star entry per archive.
Unsupported syntax or out-of-bound entries fail the import without
publishing the staging directory.

Each component contains a `manifest.sop`, ZIP parts of independently
validated SOP shards and a `knowledge.sqlite` file. Parts contain at most
512 shards, each limited to 2,000 wires and 300,000 uncompressed bytes.
A document identity and a one-based parsed occurrence ordinal together
locate a source fact. Turtle collections expand to multiple generated
triples and that ordinal can differ from a physical source line number.
The manifest records complete or prefix coverage and the aggregate digest
of the emitted SOP. The database checks that digest when indexing and
records the same coverage and source identity.

IRIs retain their exact namespaces. Blank node identities stay scoped
to their archive document. Each RDF occurrence remains separate, including
duplicates. Quoted triples are typed terms. Only asserted occurrences
enter the asserted index. Lexical literals retain datatype and language,
including the source case of the language tag. Typed decimal spelling,
partial dates, timezone offsets and custom unit or currency datatypes are
not converted to JavaScript numbers or timestamps. Original Turtle
prefixes, comments and surface escape choices remain in the pinned source
archives.

SQLite is generated only by decoding the actual emitted SOP shards. Its
integer term dictionary uses full SHA-256 keys with exact structural
collision checking. A sparse spelling table retains source language case
even where RDF language-tag equality merges those variants. Forward and
reverse indexes support exact scoped statement lookups, and a separate
label index supports normalized, language-qualified lookup. The RDF-star
quoted subject connects via its structured tuple, without adding the
quoted statement as a fact. SHACL and RDFS are faithfully imported as
source statements. This pass does not evaluate constraints, infer new
facts, choose between qualified claims, or convert calendrical or physical
units.

The English-entity source scope includes multilingual label text as
published. Keep the source archives, generated SOP ZIP parts and derived
databases outside Git. This release is licensed CC BY 4.0 by the YAGO team
at Télécom Paris. [Pinned release and attribution](https://zenodo.org/records/10949648).

## Measured YAGO prefix pilot

The pilot processed 4,005,536 occurrences and emitted 9,290,792 wires
in 4,651 SOP shards. It took 3m 52s with a peak RSS of 343 MiB. Only
the schema row below covers an entire source member.

| Component | Occurrences | Compressed SOP bytes | Indexed SQLite bytes |
| --- | ---: | ---: | ---: |
| Schema | 5,536 | 121,727 | 1,019,904 |
| Taxonomy | 1,000,000 | 27,207,265 | 265,093,120 |
| Facts | 1,000,000 | 27,854,446 | 173,846,528 |
| Labels | 1,000,000 | 27,473,688 | 270,491,648 |
| Metadata | 1,000,000 | 44,971,440 | 265,093,120 |
| **Total** | **4,005,536** | **127,628,566** | **975,544,320** |

Each of the million metadata occurrences in the pilot had a quoted
subject. A separate parser pass metered the uncompressed source bytes
required to reach each prefix. Extrapolating by those per-component
prefix rates suggests about 264 million occurrences and 66.5 GiB of
final SOP and SQLite output before scratch space. The prefixes are
ordered source slices and this is a capacity estimate, not a verified
full-corpus count. The machine then had about 74 GiB free with a 25 GiB
reserve. The full import was therefore deferred. A smaller repeat with
the final code exercised the occurrence digest and stored coverage on
all five actual inputs.
