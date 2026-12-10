# Source-anchored references in supplied passages

Neither reference variant is enabled in the host. This experiment uses the immediately preceding turn on the same immutable supplied source. The receipt variant requires a verified answer. The topic variant also allows the previous complete question to name a single proper-name topic if that name independently occurs as an explicit subject in the source. Both require a unique local source witness for the current event, reject conflicting names and unsupported scope, and run the existing typed search, extraction, and verification chain on any proposed recovery. The topic rule does not treat the earlier question as proof of its premise. The harness preserves the released dialogue history, so alternate answers do not feed subsequent turns.

The English morphology asset contains the 411 verb-form rows from the CC0 SOP Knowledge Worlds irregular forms shard. It is independent of the dialogues and contains no topic or answer vocabulary. [Pinned source](https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/3b2deebd85aa6ca070b7dc2ce94ff775fc891658/docs/worlds/w.lang.en/shards/irregular-forms.sop)

## Independent diagnostic

The original prose panel was committed as `4018053` before implementation `a58dee8`. Run it with `node skills/selected-reference/evaluate.mjs /path/to/clean/nlu-demo` at demo revision `b35a360`. The runner uses the packaged brainVSS and passage reader, instruments a temporary copy of the pipeline, and checks the passage asset digest. It runs 33 turns across 16 dialogues, with 10 scored positive and seven conservative control follow-ups.

| Arm | Exact positives | Control emissions | New emissions |
| --- | ---: | ---: | ---: |
| Released pipeline | 10 / 10 | 4 / 7 | 0 |
| Verified receipt | 10 / 10 | 5 / 7 | 1 |
| Source-witnessed topic | 10 / 10 | 5 / 7 | 1 |

The added answer in `r9` was “a small atlas.” The frozen annotation called for abstention, but the previous verified answer cited Nolan Voss and the passage explicitly says he bought the atlas. Counting this as a positive gives 10/11 for the released pipeline and 11/11 for either variant, with no new emissions in the remaining six controls. The frozen fixture is unchanged. Conservative control emissions are not necessarily factually incorrect.

## Published third-round replay

The already-published CoQA third round contained 265 turns and 201 without a substantive answer. Observed stops were 111 extraction refusals, 89 generic clarifications before any tool, and one source-subject mismatch. The other 64 turns emitted answers, 56 judged acceptable and eight judged plausibly wrong by the independent rubric. Among the extraction refusals, 110 were surface WH forms, 106 had a literal nonpolar reference alias somewhere in the source, and 64 had overt reference markers. Another 12 unanswered nonpolar turns outside extraction had overt reference markers. These overlapping lexical counts do not establish successful co-reference or uniquely identify its cause. Of the 89 generic clarifications, 41 were surface polar forms. This experiment did not extend earlier polar entailment work.

At released demo revision `8d0ebc399101c1bd6ec0990da73ecd13c5905ef8`, the runner reproduced all 265 published final replies byte for byte. Each reference arm left all 265 unchanged and made no rescue calls. Both reported 185 unmatched turns, eight missing current evidence, and 72 turns preserved without a grounding decision. “Preserved” is a harness disposition, which also covers unavailable or modified baseline readings. The score therefore remains 16.04% exact match and 19.32% F1. We did not open the fourth round.

To replay, materialize a local JSON array in published sample order from the published conversation IDs and source corpus. Each item contains `id`, `story`, and `turns` where each turn contains only `text`. Run the same command with the clean released demo checkout and this manifest as the second argument. For a partitioned run, append the zero-based partition index and number of partitions. Join `events` on `id` and one-based `index` and compare `visible` with the published final answer. The evaluation needs no gold in execution. The published dataset and passage texts are not distributed with this experiment.

### Why the candidate issued no rescue calls

A second replay instrumented rejection branches without changing any policy. Among the 64 reference-cue extraction misses, 60 failed current grammatical or surface checks. The first observed failures were nominal role shape (26), WH, verb, or complement constraints (15), mismatch between surface text and parsed role sequence (9), clause count (6), surface contract (2), query or clause field constraints (1), and unsupported reference role (1). One more turn had an unusable host reading. Only three passed those checks and lacked a usable prior anchor. Sixteen of the 64 had a verified answer on the immediately preceding turn.

Across all 265 turns, eight passed the current grammatical gate and lacked a usable prior anchor. Four had a verified preceding answer. The receipt variant rejected six prior observations at frame admission, one at the source-window overlap check, and one because it could not identify a proper name. The topic variant rejected five previous questions at frame admission and three because it could not admit an explicit proper name. No turn reached current-event witness selection. A ranker over this candidate set would have no candidates to order.

A separate diagnostic generated a rewrite without references or passage text in the rewriter. It used the original current question and prior live question and verified answer if one existed. It substituted one occurrence of `he`, `she`, or `him` only when there was exactly one eligible multiword name and one personal-pronoun occurrence. Two unanswered turns qualified, both polar questions. The released host asked for clarification on both rewrites, so there were zero new verified emissions and zero new extraction opportunities from this particular transformation. Its narrow coverage gives no estimate for a more capable generator.
