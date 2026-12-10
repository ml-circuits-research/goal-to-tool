# Optional world pack audit

The base archive selects CC0 and public-domain shards. This audit examines all 360,689 wires from the remaining licensed shards of the published `k.*` worlds at upstream revision `3b2deebd85aa6ca070b7dc2ce94ff775fc891658`. Run `node skills/world-catalog/optional/audit.mjs /path/to/pinned/sop-knowledge-worlds` for per-license and per-type results. The scanner verifies the published wire count of every inspected shard against the pinned SOP parser. [Pinned upstream sources and notices](https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/3b2deebd85aa6ca070b7dc2ce94ff775fc891658/docs/worlds/LICENSES.md)

72,259 wires (20.03%) have a declared textual entity identity and at least one compatible literal scalar or set attribute. 1,870 (0.52% of all skipped wires) also have a direct factual role and explicit origin. These counts precede alias, identity and value deduplication. Geometry coordinates and lexical sense components can have literal shape and still depend on relationships a generic lookup would lose.

| Native role | Wires |
| --- | ---: |
| Drawing geometry and shape records | 302,590 |
| Lexical senses, frequencies and grammar | 43,615 |
| Graph and navigation relations | 12,048 |
| Direct entity attributes | 1,916 |
| Derived rows | 520 |

| Published shard terms | All wires | Scalar/set shape | Source-ready direct |
| --- | ---: | ---: | ---: |
| CC-BY-SA-4.0 | 177,201 | 27,380 | 143 |
| Apache-2.0 AND Unicode-3.0 | 134,374 | 11,310 | 0 |
| WordNet-3.0 | 41,255 | 31,183 | 247 |
| CC-BY-4.0 | 6,416 | 1,364 | 704 |
| ODbL-1.0 | 1,046 | 728 | 482 |
| MIT | 244 | 141 | 141 |
| Unicode-3.0 | 153 | 153 | 153 |

3,469 wires carry multiple origins. The optional profiles should preserve each origin and its notice, with separate deployment and loading boundaries.

- CC BY-SA ConceptNet has 143 direct `k.attributes.thing` candidates. Preserve original contributors, relations and contextual scope. A commonsense association such as what an object can do supports a source-attributed possibility. It does not establish a universal claim. Keep OpenMoji and Mulberry geometry in drawing profiles with their adaptation notices, and wordfreq data in a lexical statistics profile.
- WordNet offers 247 direct animal, attribute and time candidates. The existing lexicon already carries sourced definitions, so represent additional senses and semantic edges with stable sense IDs and typed relations. The upstream shards identify the WordNet 3.1 dataset with the `WordNet-3.0` license identifier. Retain the full Princeton notice. [Existing lexicon](../../lexicon/README.md) · [Princeton notice](https://wordnet.princeton.edu/license-and-commercial-use)
- The joint Apache/Unicode profile primarily carries Noto Emoji geometry and CLDR naming metadata. A drawing backend should preserve both notices, original source IDs, upstream transformations and ordered points. The separately licensed 153 Unicode currency wires are suitable for direct lookup with the versioned Unicode notice. [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) · [Unicode License v3](https://www.unicode.org/license.txt)
- CC BY has 597 city and 107 attribute candidates, MIT has 141 colour candidates, and ODbL has 482 country candidates. Keep any ODbL database independently licensed and sourced.
