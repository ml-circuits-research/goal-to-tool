# Factual lookup

The skill projects a scalar `semantic-goal.query` onto a named entity and an attribute. The SQLite store resolves both through declared aliases and returns source-asserted values. The same code handles country and territory facts and chemical elements.

The country snapshot comes from GeoNames `countryInfo.txt` under CC BY 4.0. The adapter removes two historic codes flagged by the source, folds the continent codes into their English labels, and writes only the fields declared in the catalog. It also normalizes calling-code notation and leaves missing values absent. We removed trailing whitespace from the vendored TSV. [GeoNames country information](https://download.geonames.org/export/dump/countryInfo.txt), [GeoNames license](https://download.geonames.org/export/dump/readme.txt).

The element snapshot contains the atomic number, symbol, name, tabulated atomic weight, standard state and group block from the NLM/NCBI PubChem PUG REST export. It retains the source's labels for predicted states and the precision of its tabulated atomic weights. The vendored CSV selects those six columns from the publicly reusable factual data. [PubChem periodic table](https://pubchem.ncbi.nlm.nih.gov/periodic-table/), [PubChem Elements source](https://pubchem.ncbi.nlm.nih.gov/source/PubChem%20Elements), [NLM copyright policy](https://www.nlm.nih.gov/web_policies.html#copyright).

Both snapshots were downloaded on 2026-12-10. Source observation times are unknown. In particular, population is the snapshot estimate. Capital and currency are the entries supplied by the country snapshot, which may list only one value in a country that has multiple seats of government or currencies.

## Build and test

```sh
node skills/factual/build.mjs dist/factual-knowledge.zip
node --test skills/factual/parity.test.mjs
```

The ZIP contains a manifest, catalog and fact datasets in the engine's SOP interchange profiles. The test imports the same archive into native SQLite and the browser SQLite engine. It checks source and unit metadata, ambiguous names, missing values, unsupported historical requests and an actual thinking-session tool call. That call surfaces the evidence source in the response and keeps unresolved lookups incomplete.

## Use

```js
import {loadKnowledgeZip, importKnowledgeZip, openBrowserSqliteFactStore} from 'goal-to-tool/knowledge/browser'
import {answerFactualQuery} from './skills/factual/index.mjs'

const archive = await (await fetch('./factual-knowledge.zip')).arrayBuffer()
const knowledge = await loadKnowledgeZip(archive)
const store = await openBrowserSqliteFactStore({catalog: knowledge.catalog})
await importKnowledgeZip(knowledge, {store})
const answer = await answerFactualQuery(
  '@g semantic-goal.query concept="number" property="atomic" possessor="Tungsten"',
  {store}
)
console.log(answer.summary)
store.close()
```

A tool host can register `factualTools` and provide that SQLite store as `context.factualStore`. The `knowledge.lookup-fact` argument is a semantic-goal circuit. Entity names can be literal or a reference to a nominal wire. The adapter supports noun attributes with modifier roles and an agent in a present-tense use or possession clause. Unsupported questions and ambiguous aliases require a different query or further information.

Add another domain by importing the same three declared fact types with a distinct entity namespace, attribute names, aliases and provenance. New domains use the same lookup code.
