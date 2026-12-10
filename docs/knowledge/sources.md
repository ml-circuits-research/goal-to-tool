# External sources and bulk import

## 1. What is implemented and what is an integration procedure

V5 reads local packages with **CSV and native SOP facts**. Declare the sources, convert scalar types, apply explicit dictionaries, validate schemas and verify replacements in SQLite. It does not automatically download the source URI and does not include an RDF/OWL parser or a generic SQL connector.

| Source | Input available today | Required preparation |
|---|---|---|
| CSV | Directly, via `knowledge.dataset format="csv"`. | Column mapping, canonical values, types and justified timestamp. |
| SOP export | Directly, via `format="sop"`. | Facts conforming to the catalog and, when known, evidence `kb.evidence`. |
| Business SQL database | CSV export or SOP generator in a separate adapter. | Extraction query, stable identity, snapshot and type/unit conversions. |
| RDF/SKOS | Transformation in a separate adapter, then CSV/SOP. | Interpretation of predicates, IRI → canonical ID dictionary and choice of the required relationships. |
| OWL Ontology | Explicit projection into an adapter or an external reasoner. | Classification of supported axioms, justified translations, and evidence of what is not covered. |
| Text documents | Formalization prior to this pipeline. | An agent may propose facts and rules, and these then go through review and the acceptance tests. |

The recipes below describe how we design additional adapters. They do not add functionality to the shipped CLI by default.

## 2. SQL: export meaning and identity

For each selected table or view, establish a mapping to the canonical concepts. Do not automatically use a table's surrogate key as a universal identifier: two databases can hold the same numeric value for different entities. Use a justified business key or a namespaced ID in the identity registry.

A useful example export contains `Asset`, `Model`, `State`, without embedding an entire dump in a text field. The conversion rule `PUMP-A → pump-17` must be stable across revisions. If the source changes its key, keep the historical mapping and explicitly verify entity continuity.

Extract batches from a coherent snapshot or keep the source version. An adapter must distinguish `NULL`, the empty string, the unknown value, and the zero value. The current pipeline does not invent values for mandatory fields: the exporter either produces a justified value, or omits/rejects the record and reports the decision in source preparation.

Treat deletions separately. A smaller export does not prove that the missing objects were deleted from the world. V5 does not perform automatic reconciliation of a source snapshot by deleting all absent facts; a retraction protocol must be designed explicitly before using snapshot-type exports as a source of deletions.

## 3. RDF: preserve identity, normalize vocabulary at the boundary

RDF represents statements through triples; nodes can use IRIs, literals, or blank nodes. IRIs carry the meaning of global identifiers, while blank nodes must not be treated as stable global identifiers across two exports. The normative source is [RDF 1.1 Concepts and Abstract Syntax, sections 1.1–1.3 and 3](https://www.w3.org/TR/rdf11-concepts/).

The proposed procedure for an adapter is:

1. Read the RDF serialization with a parser for that format; do not split the text by spaces.
2. Select the predicates needed by queries, rules, and domain tools.
3. Map each entity to a stable canonical ID and each used predicate to a relation or a field declared in `fact.spec`.
4. Keep the original IRI, the source format, and the mapping in the adapter's provenance/configuration layer. Emit the canonical IDs and concepts into the operational database.
5. Convert literals and units according to the schema; reject values without a justified conversion.
6. Produce SOP/CSV packages and run the same import and acceptance checks as for local data.

A quoting tool does not need to receive a predicate URI. It receives `equipmentId`, `minutes`, and `rateCentsPerHour`. The relationship between the external vocabulary and these fields is an adapter decision, verified before data publication. The URI is not called during planning to automatically obtain the meaning of the predicate.

A unified mapping does not assume that every external predicate becomes a field of the same object. Relations with multiple participants, temporality, and qualifiers may require distinct concepts. Defining these concepts preserves the semantics; removing participants to simplify the shape would change the statement.

## 4. SKOS: do not confuse labels, hierarchy, and identity

SKOS distinguishes lexical labels, hierarchical links, and mappings between schemes. `broader` and `narrower` are not declared transitive; `broaderTransitive` has a different role. `closeMatch` and `exactMatch` are not synonyms for individual identity `owl:sameAs`. `exactMatch` has a correspondence semantics between concepts for retrieval uses, not a general authorization to merge all operational objects. See [SKOS Reference, sections 5, 8.6.6, and 10.6.8](https://www.w3.org/TR/skos-reference/).

In our adapter, keep four separate categories:

| Source information | Canonical domain treatment |
|---|---|
| An alternative label | Lexical alias for finding a concept, without inferring the identity of other entities with the same label. |
| A broader/narrower relation | Directional relation, with own concept and rules only if the domain declares them. |
| A correspondence between schemas | Alignment candidate; verify whether the substitution is valid for the fields consumed by tools. |
| Two keys identifying the same real-world resource | Explicitly accepted identity mapping, tested for collisions. |

Example: „pump” and „equipment” are not two interchangeable values of `modelId`. A category relation may help a classification query, but it does not allow using a pump model's procedure for any equipment. Only a compatibility rule precise enough would allow that substitution.

The `knowledge.value` pipeline is a local field conversion dictionary. It does not by itself implement the entire SKOS system. The adapter can build that dictionary from already accepted equivalences, keeping their justification separate.

## 5. OWL: declare exactly what you translated

OWL provides classes, properties, individuals and axioms with a formal semantics. The absence of an assertion in an ontology is generally not a proof of its falsity. These distinctions are explained in [OWL 2 Primer, sections 2–6](https://www.w3.org/TR/owl2-primer/).

For this engine, inventory the accepted projection axiom by axiom:

| Content | Proposed treatment |
|---|---|
| Concrete assertions about entities | Canonical facts, after identity and type validation. |
| A simple inclusion used for classification | Positive rule between declared concepts, with a test for accepted consequences. |
| A relevant transitive relation | Recursive rules with all conclusion variables bound in premises and with inference budgets. |
| Equality between individuals | Explicit revision of identities and all dependent references; not a simple renaming of a label. |
| Cardinalities, existential or other uncovered constructs | Keep as uncovered or delegate to a reasoner with a tool contract and provenance of conclusions. |

This is a projection plan in a constrained profile, not a full OWL compiler. Do not turn the absence of a triple into `polarity="negative"`. Do not generate a concrete individual just because an axiom says something exists. If an external reasoner provides a conclusion, describe exactly the premises, the ontology version, and what its verification guarantees.

An imported rule must conform to [the fragment executed by the engine](semantics.md): conclusion with variables from premises, supported guards, and a declared derived concept. An agent can help with drafting, but each translation family requires positive examples and counterexamples. Content that cannot be projected faithfully remains declared uncovered; it is not introduced as an approximate rule without a marker.

## 6. Large batches and coherent publications

A v5 package has at most 10.000 facts and 16 MiB of total text by default. Split the corpus into reproducible batches, for example by a stable key or by domain. Maintain a batch registry with the source identifier, version, digest, key range, and import result; this registry belongs to the ingestion process, it is not a new kind of wire executed by the CLI.

The flow for a large corpus is:

1. Extract and normalize a bounded batch.
2. Validate it and compute the preview for the current generation of the database.
3. Apply the batch with the verified digest and snapshot; resume the exact same batch after an interruption and verify the replay decisions.
4. Run the stored verifications and the relevant acceptance tests; record the result.
5. Publish the data version only when the set of batches defining that version is fully verified.

Each batch is atomic, but the entire corpus is not. If executions read the database during imports, the generation changes and traversals started on the old generation may receive `stale_cursor`. For a coherent publication of an entire corpus, the host can prepare a new isolated database and explicitly switch consumers after verification. The publication and switching mechanism is not implemented by these commands; a single `import` is not claimed to perform a distributed migration.

Do not include all imported facts in `contextText` or `domainContextText`. At runtime `knowledgeStore` is provided, and retrieval analysis requires selectors bound to scope and preconditions. Keep indexes and keys useful for real queries. A field without selective constants or a request for very large enumeration can consume the budget even if the final result is small.

## 7. Evidence for accepting a new source

Verify at least one key-based query, one relation-based query, a join between two sources, a repeated update, a conflict, and a semantic-goal request that consumes the new information. Compare the results with an independent set extracted from the source. For rules, add a counterexample and a support retraction. For tools with effects, keep reconciliation and idempotency tests separate.

Scaling is measured on the real key distribution and on real queries, with persistence and concurrency if required by the application. The successful import of one million rows does not by itself demonstrate the efficiency of all combinations of rules and plans.
