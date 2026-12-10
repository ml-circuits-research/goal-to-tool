# Independent source and relation retrieval experiment

The frozen phrase-focused candidate tied the released Simple Wikipedia search
at every held-out recall cutoff. It avoided one named decoy and exchanged one
correct top result for one incorrect top result. It missed the preregistered
minimum of three additional correct top results. The released search remains
in use. [Protocol](PROTOCOL.md) · [Candidate selection](SELECTION.md)

| Panel and metric | Release | Phrase-focused candidate |
| --- | ---: | ---: |
| Development source and relation at 1 / 5 / 10 | 7 / 10 / 10 of 12 | 8 / 11 / 11 of 12 |
| Held-out source and relation at 1 / 5 / 10 | 20 / 28 / 29 of 32 | 20 / 28 / 29 of 32 |
| Held-out wrong article at rank one | 12 of 32 | 12 of 32 |
| Held-out named decoy at rank one | 1 | 0 |
| Exact-title controls at 1 / 5 / 10 | 7 / 8 / 8 of 8 | 7 / 8 / 8 of 8 |
| Unsupported controls with the same-topic article first | 3 of 4 | 3 of 4 |

A hit required the frozen canonical article and its lead to contain the
relation evidence anchors. This is a passage retrieval metric. A useful
different article can still fail the canonical-source criterion, and a
same-topic hit for an unsupported relation supplies no evidence for it.

The positive top-one change was a causal space-debris paraphrase that raised
*Kessler Syndrome* above the general *Space debris* article. A question about
earlier names for celluloid lost its top-one hit. The candidate displaced
the explicit galaxy distractor in a question about the Crab Nebula, while
the intended article stayed third. All 32 intended leads contained the
annotated evidence in the archived corpus. The released candidate generator
surfaced 29 at rank ten; ordering within that set accounts for nine further
top-one misses on this panel.

| Held-out footprint | Release median / p95 | Candidate median / p95 |
| --- | ---: | ---: |
| Compressed bytes read, including manifest | 2.161 / 2.391 MB | 2.167 / 2.380 MB |
| Local elapsed time | 39.21 / 66.42 ms | 38.76 / 64.73 ms |
| Budgeted posting and record shards | 32 / 32 | 32 / 32 |
| Postings examined | 28,315 / 82,730 | 23,264 / 82,730 |
| Search completed without exhausting a budget | 5 of 32 | 9 of 32 |

Timing is three repetitions per held-out query on a DGX Spark CPU via Node
v22, with rotated variant order and a new logical loader cache for each
query. The filesystem cache remained available. The byte counts describe
the exact compressed assets read by the loader. They exclude network
latency and transport overhead.

## Independence and source credit

The 56 questions were newly authored against the pinned Simple English
Wikipedia leads. Development and held-out article sets were disjoint, and
candidate selection preceded the held-out run. A subsequent exact overlap
check removed accents and punctuation, case-folded, and compared the question
strings alone against 350,357 NQ-Open, CoQA and SQuAD 2.0 train and development
questions. No exact normalized overlap occurred. The check accessed only the
question fields for comparison. Independently written paraphrases can still
share facts with published datasets.

The annotated article numbers in [the frozen probes](probes.sop) link to
Simple English Wikipedia contributors through the source's article histories.
The lead archive and the short source snippets in evaluation labels preserve
the pinned snapshot's CC BY-SA 3.0 terms. [Source snapshot and contributor credit](../passage-search/README.md) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

## Reproduce

Run from the repository root. The comparator loads the release search module
and applies only the selected scoring changes in memory. It receives the
question and the existing lead index. The separate evaluator uses the frozen
IDs and evidence anchors for scoring.

```sh
node skills/passage-retrieval-eval/evaluate.mjs --panel=dev release focus phrases saturation
node skills/passage-retrieval-eval/evaluate.mjs --panel=held release phrases > /tmp/passage-retrieval-held.json
```

The comparator was frozen at `3b195c1`, and the unchanged baseline search
module last changed at `15b9d19`.
