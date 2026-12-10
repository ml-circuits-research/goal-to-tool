# Simple English Wikipedia passage search

The vendored index covers the first 1,250 characters of each article in the `20231101.simple` snapshot. The builder keeps introductory text, normalizes whitespace, and cuts long excerpts near a sentence boundary. Each passage carries a stable Wikipedia page ID, its original article URL and history URL, contributor credit, the dataset snapshot and revision, and the adaptation notice. The snapshot records article IDs rather than individual edit revision IDs. [Pinned Wikimedia dataset file](https://huggingface.co/datasets/wikimedia/wikipedia/blob/3e1f92c331f318af862b87e2319ed5dc26d80f5d/20231101.simple/train-00000-of-00001.parquet)

The adapted excerpts retain CC BY-SA 3.0. Preserve the article links, contributor attribution, license link, and notice of the lead excerpt when redistributing or displaying passages. The source dataset also records the GFDL among its licenses. [Dataset card at the dataset revision](https://huggingface.co/datasets/wikimedia/wikipedia/raw/3e1f92c331f318af862b87e2319ed5dc26d80f5d/README.md), [Wikimedia reuse terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

## Browser use

Serve the [module](index.mjs) and the complete [asset directory](assets/) from a static site. Retain [ATTRIBUTION.txt](assets/ATTRIBUTION.txt) alongside the shards. The assets are the build output for deployment. Installing or syncing them requires no Parquet download, service key, Python runtime, or model.

```js
import { createPassageSearch } from './index.mjs';

const root = new URL('./assets/', import.meta.url);
const engine = createPassageSearch({ loadShard: path => fetch(new URL(path, root)) });
const result = await engine.search('European river running through Vienna and Budapest', {
  limit: 5,
  maxShards: 32,
  maxPostings: 160_000,
  maxBytes: 8_000_000,
});
console.log(result.passages.map(passage => ({ title: passage.title, url: passage.url })));
```

`loadShard(path)` returns a successful Response, Uint8Array, or ArrayBuffer. The manifest and selected term shards load on demand. The bounded cache retains prior requests within the same engine instance. Query weights use inverse document frequency, saturated within-lead term frequency, and title matches. A short candidate list is then reranked by word order and title phrases.

`examined` counts postings inspected. `bytes` and `shards` count the asset footprint for the query, including cache hits and excluding the small manifest. `complete=false` reports truncation by an explicit query budget. A complete result covers the bounded lexical retrieval profile, which uses a fixed-size phrase reranking shortlist. Passages provide retrieval evidence. A downstream answerer must still establish that the cited words support an answer, and retrieval may return topical distractors.

## Rebuild from source

`build.py` uses Python 3.12, PyArrow 26.0.1, and a fixed gzip timestamp. It verifies SHA-256 `31bded16768a47c286becd292079122f5d7d4397a17b87d4250a00ccd581e6f0` before indexing. If the specified source file is absent, the builder downloads it from the pinned dataset URL.

```sh
python skills/passage-search/build.py /tmp/passage-assets \
  --source /tmp/simple-wiki-20231101.parquet
```

The index is constructed solely from article text and titles. No QA data, labels, or benchmark queries enter the build. [Frozen independent controls](controls.sop) and [evaluation command](evaluate.mjs) exercise a separate passage-retrieval sample.

## Measured retrieval

The release pack contains 241,787 distinct article IDs, 1,457 compressed shards, and 80.92 MB of compressed shard data. The largest shard is 114,043 bytes. Each query in the 16-case positive control set reached its default budget without truncation. Five targets ranked first and 12 appeared among the first five results. All three empty and nonsense controls returned no passages. Cold queries transferred a median of about 1.44 MB including the manifest. The four top-five misses remain in the frozen set, including a title variant and searches where lexical neighbors outranked the intended article.

Run `node skills/passage-search/evaluate.mjs` to repeat the experiment.

A host with a compatible index for another corpus may supply `describeRecord({record, manifest})` to `createPassageSearch`. Return a stable passage ID and source coordinates. The search engine supplies the title, URL, text, score and manifest attribution from disk. The default identifies Simple English Wikipedia leads.

### Optional exact-title lookup

Build the derived title sidecar from an existing passage pack. The output directory must be new.

```sh
node skills/passage-search/build-title-index.mjs skills/passage-search/assets /tmp/passage-titles
SOP_PASSAGE_TITLE_INDEX_DIR=/tmp/passage-titles node --test skills/passage-search/title-index.test.mjs
```

Pass a separate `loadTitleShard` to `createPassageSearch` to enable
`findTitle(title, {limit, maxBytes, maxShards, signal})`. The Node workspace
pipeline accepts the local output path as `passageTitleIndexDirectory`. A
lookup does not change the ordinary full-text ranking.

The sidecar pins the source revision and SHA-256 of the compressed passage
manifest. Its pointers retain every matching record, including title
collisions, and each loaded record shard is checked against its compressed
byte digest. A routine lookup reads one title bucket and up to the configured
number of record shards. The two lazily loaded manifests are outside the
per-request data shard counters. Cached data shards still count toward those
logical limits. A truncated lookup reports known match count when available.
Title equivalence folds case, canonical Unicode composition, whitespace,
and periods on standalone initials. Other punctuation, diacritics, and title
qualifiers remain significant. The match identifies a title in this source
snapshot. A claim about a subject still needs independent verification.
