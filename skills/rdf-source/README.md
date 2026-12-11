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
