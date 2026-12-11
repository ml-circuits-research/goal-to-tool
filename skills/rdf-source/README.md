# Source-scoped RDF reads

This is an opt-in Node skill with no automatic host activation. It reads
the compact SQLite artifacts derived from the canonical RDF SOP import.
A release administrator supplies the expected SHA-256 for
`release.sop`, plus the names of every required component. A complete
YAGO installation must include schema, taxonomy, facts, labels, and
metadata. Component manifests must describe complete source members,
and the database metadata must match the source document and both
SOP and logical occurrence digests. This verifies agreement with the
sealed manifests. It does not hash an entire database on every open,
so install trusted, read-only local database files.

```js
import {openRdfSource} from './skills/rdf-source/store.mjs';
import {createRdfMeasurementTools} from './skills/rdf-source/measurement.mjs';
```

Use `resolveIdentity(selector, {languages, requiredClass})` for indexed
labels and `readPredicate(identity, predicateIRI)` for exact RDF objects.
Resolution deduplicates exact IRIs across components and languages and
retains ambiguity and truncation. An independently asserted type or
bounded subclass path can satisfy a type requirement after unique
resolution, so a type requirement deliberately does not disambiguate
multiple exact aliases. A path retains its exact type and subclass
occurrences and annotations. Time or other scope annotations leave that
path unresolved unless their semantics were explicitly declared neutral
by the caller. Property presence never chooses among identities. Ordinary
labels, comments, literal fields and relation objects use the same
predicate operation.

The read returns asserted occurrences with archived source, document,
ordinal, exact typed lexical terms and separate quoted annotations.
Annotations match the exact RDF triple, including lexical datatype and
document-specific blank identity. A quoted-only statement does not become
an assertion. Unknown scope or a bounded incomplete result remains
visible.

The `civil-year` projection requires the declared unit `year`. Profiles
declare their own dimension, basis, source predicate and subject type.
A profile may explicitly declare source-supported neutral annotations for
the measured assertion or its type proof separately. The YAGO profile
declares neither.

The optional `yago-birth.sop` profile supplies an independent provider
advertising the existing typed measurement effect. Install the tool
definitions next to other registered sources and pass the opened store
as session context `rdfSource`. The unchanged comparison intent selects
providers through their contracts. The adapter can project supported
positive-era lexical dates to their **recorded civil birth year** and
preserves exact source precision, dates, types and qualifiers in its
observation. Different people recorded in one year remain unordered.
Unresolved qualifiers and non-unique values remain unsupported. This
adapter does not infer age today, convert calendars, or treat a
release revision as an observation date.

The independent property provider uses `createRdfPropertySource` with a
source-owned SOP profile and an installed directory plus manifest digest.
The Node workspace accepts the descriptor as
`rdfPropertyRelease: { directory, manifestSha256, profilePath }`.
Omit `profilePath` for the included YAGO 4.6 profile, which requires all
five published components including the annotation component. A
pipeline opens its release only when invoked and closes it with the
pipeline. The common named-property intent stays the same across
installed providers.

A field can resolve from exact ontology aliases and asserted SHACL
paths or an explicit source-owned field declaration. A property path and
a labelled IRI count as one candidate only when the asserted path proves
their identity. Subject equality is established independently, and a
predicate's presence on a subject never resolves an alias ambiguity.
For observed scalar responses the `verified-source-property` fact
carries optional `typedValues`. All recorded RDF values also have a
`sourced-rdf-values` observation with source identity, exact predicate,
annotations and an explicit enumeration-completeness flag. Partial
enumeration, multiple scalar candidates and qualified assertions stay
open as answers while retaining this evidence. A qualifier's presence
never implies the unqualified claim. The profile's explicit English
description mapping uses `rdfs:comment`, and returns a miss if the
source records no matching comments.

When complete lookup yields competing source identities, the provider
records labelled candidates with their exact source attestations. The
existing native observed-choice protocol can refine the original request
with an offered source identity. Choices are tied to the role, original
selector and release manifest, and the provider revalidates the offered
identity against that release after each reply. Up to four choices are
shown and up to eight candidates are retained in a receipt. Any truncated
set is identified as limited. Predicates without a verified ontology
path or property type remain unresolved, and property values never
select a subject or predicate.

With Node `typedComparisons` enabled, the default YAGO installation also
loads its civil-year measurement profile. An installation can supply
`measurementProfilePaths` on the release descriptor to select its own
SOP profiles or pass an empty list. Custom property installations must
declare any measurement profiles explicitly. Property and measurement
tools share one lazy read-only release handle. Measurement profiles
advertise the same typed effect as other installed sources, and the
planner binds each operand through its declared prerequisites.

Closed ontology profiles can add an offline applicability sidecar. Build
it from the complete installed release and its exact profile:

```sh
node skills/rdf-source/build-field-capabilities.mjs PROFILE_SOP RELEASE_DIR RELEASE_SHA256 OUTPUT_SOP
```

Set `fieldCapabilitiesPath` and `fieldCapabilitiesSha256` on the Node
release descriptor. The sidecar enumerates source-defined field aliases
and paths or property declarations, including known datatype ranges.
The planner requires a matching source-scoped field capability before
calling that provider. A declaration authorizes a lookup. The read tool
still checks the requested identity, exact alias, qualifiers and whether
the source has an applicable record. Open providers remain eligible
through their own contracts. A configured sidecar that is missing or
fails its checks makes only that property provider unavailable. The Node
workspace can still use other providers and ordinary tools.

## Exact identity links and release coverage

The optional Node descriptor accepts `coverage: "complete"` or `coverage: "positive-subset"`.
Use `coverage: "complete"` with the full YAGO `release.sop` hash and its default five-component
`yago-property.sop` profile. To use exact Wikidata identity links, set
`identityBridgePath` to `yago-wikidata-identity.sop`. Without that bridge, the complete
source can resolve its own labels. For the positive subset, set `coverage: "positive-subset"`,
supply its `positive-scope.sop` hash and `yago-positive-property.sop`, and install the same
identity bridge. For existing descriptors, omitting coverage selects the complete manifest
when no bridge is present and the positive-subset manifest when a bridge is present. The
store checks the manifest's declared coverage and exposes its included and omitted components.
For a bridged configuration, install
an independent provider of `public-source-entity(name, source, identity)`. For Wikidata5M, the existing
Node options `graphDatabasePath` and `graphRelationalQueries: true` install that provider. All providers
run under the original property goal. Without an independently established identity for the same selector,
there is no RDF subject read. The default `yago-property.sop` still expects all five components.

The positive subset directory contains a hash-pinned `positive-scope.sop`. Its header is
`rdf-source.release` with `coverage="positive-subset"` and explicitly listed `component` and `omission`
references. Each component points to a directory containing its complete importer manifest and read-only
SQLite index. Each `rdf-source.omission` names an omitted component and records its complete census JSON
filename and SHA-256 digest. Use the full parser census over the pinned original archive, including counts,
entry and archive digests, and quoted-term count.

The bridge queries an exact declared external identifier term and preserves every matched assertion,
including duplicate witnesses and qualifiers, inside the bounded query result. It supplies a linked
subject only when a single RDF IRI is established under the declared component scope. Additional identities,
qualified or truncated links, and absent links leave the subject unresolved. The archived graph identity
and source assertion receipts are available in the native trace. RDF property facts retain exact lexical
forms, datatype and language, source row citations and annotations. If an omitted component contains the
predicate, or can contain RDF-star qualifiers, a positive result from the included components is partial.
The source does not establish global absence, complete descriptions, unique names, or world-level counts.
A positive scope installs no measurement profile by default. Explicit `measurementProfilePaths` can
install a civil-year provider. It uses the same linked identity, an independently established source class,
and a complete, compatible date observation.

To derive the YAGO positive scope from a verified intake, the four completed importer components and
the complete census, run this command with an unused output directory on the same filesystem as the
component databases.

```sh
node tools/knowledge-import/prepare-yago-positive-scope.mjs \
  YAGO_SOURCE_DIR COMPLETED_BUILD_DIR CENSUS_DIR NEW_OUTPUT_DIR SOPLANG_SCHEMA_MODULE
```

The command validates each pinned archive identity against its census, compares included occurrence
counts with complete import manifests, and opens the resulting scope to check the actual SQLite
metadata. It writes the scope SOP, omission census, and `inventory.json` with all digests and counts.
It hard-links the existing databases and makes no duplicate database copies. Treat both directories'
database files as immutable. The command leaves the full-release builder and its outputs alone.

RDF composition is an additional Node opt-in on a bridged descriptor in either coverage mode. Set
`rdfPropertyRelease.compositional: true` to let the installed source participate in the existing
compositional query goals. Typed terminal literals retain lexical spelling and datatype. Only a single
supported IRI binds the next entity. Graph identities from a preceding observation still require
the same exact RDF identity link. The adapter retains scoped source observations for incomplete
results in the trace.

A source can opt into recorded relation sets by supplying `compositionFramesPath`, with one
`rdf-source.composition-frame` declaration per supported semantic frame. The declaration identifies
the semantic relation and roles, recorded predicate and direction, and the source for that mapping.
A source without those declarations does not advertise recorded relation sets. No RDF composition
provider certifies world closure, supplies a class-filter decision, or binds a literal as an entity.

The named-property goal can also carry an open event or participant request. An RDF property profile
may explicitly reference a `rdf-source.composition-frame` with its `related_frame` slot. The relation
and both original participant roles must match before the adapter reads the declared predicate in
the indicated direction. Those reads return related evidence with the original circuit and its
pending scope. They do not verify the requested participant, event time, class, or count. A label
or SHACL path alone does not authorize this event mapping.

To opt into tolerant RDF relation hypotheses, supply the same fixed property-hypothesis assets used
by the graph strategy and set `rdfPropertyRelease.hypothesisPredicatesPath` and
`hypothesisPredicatesSha256`. A bridge and an independently available identity provider are required in either coverage mode. Scoped RDF and graph probes can compete in the same native search.
The original verified property goal remains open after a hypothesis-only observation.

Build the pack from a sealed YAGO release or positive scope, the complete predicate censuses and the
archived Wikidata directClaim export. The output is bound to that specific manifest.

```sh
node tools/knowledge-import/build-yago-property-hypotheses.mjs \
  RELEASE_DIRECTORY CENSUS_DIRECTORY DIRECT_CLAIMS_JSON DIRECT_CLAIMS_SHA256 NEW_OUTPUT [positive-subset|complete]
```

The pack inventories asserted, annotation and declared predicates, including undocumented and
unjoined entries. Only source-attested SHACL path and directClaim joins enter the unchanged global
Wikidata retrieval neighborhood. Each candidate probe retains all archived origin/path witnesses for
its predicate and carries exact RDF terms, source rows, and qualifiers. A vocabulary entry, absent
assertion, or truncated result does not establish a relationship, count, or rejection of a fact.

## Typed collection obligations

Node can install the same four typed-obligation providers over a complete RDF
release. Set `typedObligations.rdfRelease` to an object with `directory`,
`manifestSha256` and `profilePath`, and set `typedObligations.vocabularyText`
to the independent semantic vocabulary for the intended relation, class and
date. The release component list in the profile must match the complete
manifest. The source name and revision come from the verified manifest.
The pipeline owns one read-only handle for this optional adapter and closes it.

A profile declares allowed label languages, a bounded edge limit, exact
relation IRIs and orientations, class IRIs, and date predicates. Write the
profile against [typed-obligations-schema.sop](typed-obligations-schema.sop).
The source advertises these combinations as catalog facts. The planner checks
them as ordinary provider prerequisites before a relation, class, or date
read. The profile fingerprint scopes them to the corresponding capability
declaration. These facts say which inputs the source accepts. They do not
predict whether a row exists.

Identity requires one result from the indexed labels in the declared
languages. An ambiguous result records cited candidate identities and leaves
the requested collection open. The relation provider preserves full IRI
identities up to the store's 2,048-character limit. It enumerates asserted
edges in the declared orientation and deduplicates members while retaining
occurrence citations. Cutoffs or unrepresentable members can make enumeration
incomplete. Qualified edges and unread annotations leave relation scope open,
even if all recorded members were enumerated. The receipt preserves unresolved
edge and qualifier terms with their occurrence locators. A zero-row result can establish an empty recorded collection only
after an exhaustive indexed lookup for the declared relation in the complete
release and an independent asserted resource witness for that exact anchor.

Class membership requires unqualified asserted type or subclass evidence.
Missing or qualified membership evidence leaves the class unknown. The
date provider accepts one distinct unqualified exact `xsd:date` lexical day
in the declared Gregorian civil basis. It leaves missing, conflicting,
qualified, timezone-bearing, BCE and coarser values unknown. Neither the
collection nor the resulting extremum claims world completeness.

### Complete YAGO release smoke

The optional [YAGO birth collection profile](yago-birth-collection.sop)
installs the exact source predicates used below. It does not declare a semantic
frame or load a release on its own.

A bounded Node smoke used all five local YAGO 4.6.0 components and six authored,
checked circuits. The vocabulary expressed inverse `schema:birthPlace`
for a place, independently checked `schema:Person`, and compared exact
`schema:birthDate` days after 1800. No authorship or publication mapping was
used. Each anchor came from the first indexed birth-place occurrence in a
4,096-row window. Window starts were determined by the first eight hexadecimal
digits of SHA-256 over `rdf-corpus-extrema-typed-v1:` plus the indices 0–5,
reduced modulo the facts occurrence count minus 4,096, then incremented by
one. Selection did not use dates, class evidence, or answers.

The normal Node pipeline returned one verified answer with six checked
birth-place, class-path and date citations. It returned two cited partials
under the search budget and returned three cited identity ambiguities before
relation reads. A separate indexed read replayed all six exact citations for the full
answer. This tests real archive access and the visible evidence lifecycle
under correct authored semantic circuits.

The class and date receipts retain an unresolved entry for each affected
member. The entry records whether the source returned no rows, returned
qualified or unusable evidence, or hit a row, annotation, or type traversal
limit. A missing membership path leaves membership unknown. The receipt
includes original RDF terms, qualifiers and occurrence citations up to 64
rows and 32 KiB of row data per detail read, and marks omitted row samples.
These observations stay in the receipt. The planner receives the same
class and date facts as before.
