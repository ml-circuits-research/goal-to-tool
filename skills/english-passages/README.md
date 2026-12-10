# English Wikipedia passages

An optional, local passage index of 47,463 distinct English Wikipedia pages, using one annotated prose excerpt per article from the [Natural Questions v1.0 simplified training release](https://ai.google.com/research/NaturalQuestions/download). It shares the Simple English index's lexical engine and posting format. Each result identifies its exact English Wikipedia revision, contributor history, original Natural Questions example ID, end-exclusive source token offsets, and the SHA-256 of the emitted text. When a preceding heading exists, the result includes that section. The offset range addresses tokens in the simplified Natural Questions source, including source markup.

## Build and load

From the project root, run `node skills/english-passages/build.mjs /path/to/output` to emit `english-passages.mjs` and the `english-passages/` static shard directory. This verifies the bundled ZIP and individual shard digests. The checked-in ZIP contains 883 shard files, a manifest and attribution. It is 25,038,211 bytes including ZIP overhead. It contains the passage text and index, without training questions or short-answer annotations.

```js
import {createEnglishPassageSearch} from './english-passages.mjs';

const search = createEnglishPassageSearch({
    loadShard: name => fetch(new URL('./english-passages/' + name, import.meta.url))
});
const {passages} = await search.search(question, {limit: 4, signal});
```

In Node, use `fs.readFile` as the shard loader. Retrieval fetches only the required static shards from the supplied loader. The bundle passed revision and coordinate smoke tests in Node and Chromium.

## Source and reproduction

The upstream Google Storage download returned HTTP 403 during this build. The input was the original simplified training gzip from the [pinned mirror](https://huggingface.co/datasets/artefactory/natural-questions/tree/749c02daef3e3124c440559868183e6495e41ff5/data), SHA-256 `1c76a71a9d5d31f2d15881b202b03241fa56140ffe05d42de5f3124413f92243`. The exporter checks the digest and counts 307,373 input records. The adaptation selects prose from annotated long spans, removes markup, normalizes whitespace and bounds length. The dataset and derived excerpts redistribute under CC BY-SA 3.0. See [attribution](ATTRIBUTION.txt), the [Google dataset terms](https://ai.google.com/research/NaturalQuestions/download) and [Wikimedia reuse terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content).

From this skill directory, with the pinned source downloaded to a local path:

```sh
python3 build.py --source /path/to/simplified-nq-train.jsonl.gz --holdout /tmp/nq-holdout.json.gz /tmp/nq-passages
python3 pack.py /tmp/nq-passages /tmp/english-passages.zip
node evaluate.mjs /tmp/nq-passages /tmp/nq-holdout.json.gz
python3 seen.py /path/to/simplified-nq-train.jsonl.gz /tmp/nq-passages /tmp/nq-seen.json.gz
node evaluate.mjs /tmp/nq-passages /tmp/nq-seen.json.gz --seen
```

Evaluation uses the default built passage QA artifacts under `../passage-qa/dist/`. Use `node ../passage-qa/build.mjs` first. No development or test rows were used. The evaluation questions and short answers remain local. The [protocol](PROTOCOL.md) documents preregistration and the partition rules.

## Measured results

Both corpora used the same search settings and the frozen MiniLM reader at its default margin of 10. The table reports the presence of the annotated answer string in lexical results, then the reader's normalized exact matches and other outcomes.

| Panel | Corpus | Alias at 1 | Alias at 4 | Exact | Wrong | Abstained |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Disjoint articles, 96 questions | Simple English leads | 16 | 23 | 4 | 13 | 79 |
| Disjoint articles, 96 questions | English excerpts | 8 | 14 | 0 | 16 | 80 |
| Same revision, disjoint paragraphs, 48 questions | Simple English leads | 9 | 14 | 3 | 9 | 36 |
| Same revision, disjoint paragraphs, 48 questions | English excerpts | 3 | 8 | 0 | 11 | 37 |

The first panel bars retrieval of any English passage from the annotated article, so English can only succeed through corroboration in other articles. The second panel allows the annotated article to appear through a different nonoverlapping paragraph and still shows no extraction gain. The standalone Simple English baseline covers 241,787 articles and occupies 80.9 MB of compressed shards. The English pack covers 47,463 articles and occupies 24.9 MB in shards. Mean bytes touched per query were about 1.03 MB and 0.68 MB respectively. Both completed retrieval on every question. The English pack remains an optional source.

Exact matches allow punctuation and case normalization. Alias presence does not establish textual support, and the annotated answer may omit valid variants. Related articles and paraphrased queries can survive deduplication. The original MiniLM training used a different dataset built from Wikipedia, so article-text overlap with that training remains possible.

- Primary holdout SHA-256 `61c29feee91e6a3312a9ec71cb38477120e9755d836bc737dece523eb7b6ea0c`
- Same-revision holdout SHA-256 `cf12bd302e3a66604f3ac2ac8542daaeb16dbcd7d261373850a8656cde6aac19`
- English manifest SHA-256 `cc74a8ac5b928a81928a65eb3f2d7fe26238482207b3fb4629de5ef8b178ea29`
- Simple English manifest SHA-256 `2cb94b6c4f171b661df6d616cfee91e82b40694edad3cccf11a78786a0d3a820`
