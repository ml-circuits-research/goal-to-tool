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

IRIs retain their exact namespaces. A configured base IRI is part of
the document fingerprint and source record. Relative IRIs must resolve
through the configured base or a declaration in the source document.
Blank node identities stay scoped
to their archive document. Each RDF occurrence remains separate, including
duplicates. Quoted triples are typed terms. Only asserted occurrences
enter the asserted index. Lexical literals retain datatype and language,
including the source case of the language tag. Typed decimal spelling,
partial dates, timezone offsets and custom unit or currency datatypes are
not converted to JavaScript numbers or timestamps. Original Turtle
prefixes, comments and surface escape choices remain in the pinned source
archives.

SQLite is generated only by decoding the actual emitted SOP shards. Its
compact integer term dictionary interns URI prefixes, language tags, and
datatype references. A SHA-256 digest prefix selects a bucket and SQLite
checks the complete structural term key. A sparse spelling table retains
source language case even where RDF language-tag equality merges those
variants. A literal with an embedded NUL uses an untruncated UTF-8 blob.
Forward and reverse indexes support exact scoped statement lookups. A
clustered label index supports normalized, language-qualified lookup. The RDF-star
quoted subject connects via its structured tuple, without adding the
quoted statement as a fact. SHACL and RDFS are faithfully imported as
source statements. This pass does not evaluate constraints, infer new
facts, choose between qualified claims, or convert calendrical or physical
units.

The English-entity source scope includes multilingual label text as
published. Keep the source archives, generated SOP ZIP parts and derived
databases outside Git. This release is licensed CC BY 4.0 by the YAGO team
at Télécom Paris. [Pinned release and attribution](https://zenodo.org/records/10949648).

## Measured YAGO prefix pilot with the original SQLite layout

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

## Compact SQLite layout

The version 2 database reindexed the **same** SOP ZIP parts in 2m 43s
with a peak RSS of 277 MiB. The canonical SOP output is unchanged.

| Component | Original SQLite bytes | Compact SQLite bytes |
| --- | ---: | ---: |
| Schema | 1,019,904 | 536,576 |
| Taxonomy | 265,093,120 | 144,916,480 |
| Facts | 173,846,528 | 101,908,480 |
| Labels | 270,491,648 | 149,061,632 |
| Metadata | 265,093,120 | 139,821,056 |
| **Total** | **975,544,320** | **536,244,224** |

The indexed SQLite reduction was 45.0%. A separate deterministic sample
checked 348 actual pilot rows, including 123 RDF-star metadata rows.
It reconstructed each term from SQLite and queried each original SOP term
back to the same indexed ID. The prefix-based estimate fell to 40.13 GiB
for both final formats, before scratch. At the time, about 73 GiB was free.
The required 25 GiB reserve left about 7.9 GiB of final headroom, while
the temporary disk bound for the largest source member remained higher.
A full build still needs a verified bounded index-build strategy or more
storage. No full archive was converted beyond the pilot scope.

## Index construction modes

Append `online` after the pilot occurrence cap to create both occurrence
indexes before reading the SOP. The `bulk` mode remains available and
sorts whole-component indexes after ingestion. Normalized labels use
their clustered primary index in both modes.

Online mode keeps SQLite temporary storage in memory and writes the
rollback journal alongside its database on the accounted filesystem.
Each transaction is limited to 4,096 decoded occurrences and 8 MiB of
emitted SOP input. A journal checkpoint can commit earlier. Before
starting a transaction the importer checks for 128 MiB of working
space above the configured filesystem reserve. The 128 MiB allowance
is a capacity check, not a measured maximum journal size for a full
source. The report includes observed database plus journal size and the
largest observed rollback journal. The CLI still limits the import to
the pilot until a separate review approves larger scope.

### Paired online pilot

Both modes indexed the same 4,005,536 occurrences from the same SOP ZIP
parts. A separate SQLite scan verified equality of every stored occurrence,
term, index key, spelling, label, and metadata row. Both modes retained
indexed forward and reverse query plans. The two modes ran sequentially with the component-level order
alternated. The final databases have different page layouts.

| Mode | Final database bytes | Sum of ingestion, index and checks | Largest observed rollback journal |
| --- | ---: | ---: | ---: |
| Bulk | 536,244,224 | 168.8 s | 39,144,464 bytes |
| Online | 555,220,992 | 201.3 s | 27,353,672 bytes |

The largest online database-plus-journal observation was 171,681,288 bytes
in taxonomy. Online metadata reached 170,314,232 bytes including its
journal, compared with a final 144,457,728 bytes. Largest observed online
transactions had 4,096 occurrences and about 1.49 MiB of SOP input.
These peaks combine importer checkpoints with available 25 ms filesystem
samples. Bulk sorter scratch is not included in the database-plus-journal
figures. The largest pilot bulk raw payload reserve was 111,325,184 bytes
for labels, before SQLite built either occurrence index.

The same prefix-based extrapolation projects 41.29 GiB of final SOP and
online SQLite. Adding the 25 GiB reserve and 128 MiB transaction allowance
would consume about 66.41 GiB of the roughly 71.6 GiB then available.
Approximately 5.2 GiB remains for prediction error and other filesystem
use. This is a candidate capacity estimate. The full source has not
been imported or sized at that read density.

### Reproduce the complete YAGO conversion

The complete census runner accepts the frozen toolkit checkout, the
directory containing the prepared `intake.json` and pinned ZIP files,
and a new output directory. Install build dependencies using the
checkout's lockfile. An example using one core is shown below.

```sh
taskset -c 19 node tools/knowledge-import/census-rdf.mjs \
  /path/to/frozen-toolkit /path/to/yago-4.6 /path/to/yago-4.6/complete-census-v1
```

The full release runner captures the exact production build of this
dataset. Copy it as `run.mjs` into a new build directory directly under
the YAGO intake directory. Create a `components` subdirectory. Extract
the Git archive of toolkit commit `4162d991bb05a82e399a47122dd0698fab134bf3`
into its `builder` subdirectory and install its locked dependencies
with `npm ci --ignore-scripts`. Extract `lib/schema.mjs` and
`schemas/core/schema.sop` from soplang-nlu commit
`20d9087b360e84b860b11b8f441cc8b71b1d22c2` into `checker`. Copy
`skills/rdf-source/schema.sop` from toolkit commit
`88c019314cfc371b19981f3e50191e28019d21a5` as `release-schema.sop`.

Run `taskset -c 18,19 node run.mjs` from that build directory, adjusting
the CPU indices to match its machine. The runner builds each component
atomically, validates counts against `complete-census-v1` and only then
creates the complete `release.sop`. It records source, schema and tool
fingerprints, completed components and current progress. Existing
component destinations are preserved if any later phase stops. Run in
a fresh directory and retain the 25 GiB free-space reserve and online
transaction allowance. A census verifies source and shard fit. Its
indexed-size estimate comes from pilot measurements and remains an
estimate until the actual conversion.
