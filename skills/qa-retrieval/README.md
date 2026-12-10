# Offline question retrieval experiment

The index retrieves source-attributed annotations from the 87,925 rows of NQ-Open training data. The local ZIP contains the original training JSONL, its SHA-256 and the attribution notice. The build reads the vendored gzip and runs offline. The archive is 2,649,361 bytes. The dataset is distributed under CC BY-SA 3.0, separately from the source repository's code license. [Pinned training corpus](https://github.com/google-research-datasets/natural-questions/blob/fb26a3073b1fe636c97302890a27b491d6530130/nq_open/NQ-open.train.jsonl), [dataset license statement](https://github.com/google-research-datasets/natural-questions/blob/fb26a3073b1fe636c97302890a27b491d6530130/nq_open/README.md#data-format), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).

Pass a validated standalone semantic query and the full original user input. The exact control normalizes case, Unicode NFC, whitespace and a final question mark. Automatic paraphrases recognize courtesy wrappers and three whole-question forms. Authorship questions must retain the same unqualified title, possessive and “of” questions must retain the same declared attribute and unqualified entity, and adding or removing “in” before “what year” must retain the entire following clause. Date or scope additions, coordination and qualifiers inside an entity prevent an automatic grammar match. Conflicting equivalent annotations produce an ambiguity. The displayed answer cites the source row and identifies the value as an archived annotation.

Other candidates are ranked by squared inverse-document-frequency cosine. Suggestions require two known terms, matching question classes, unchanged numeric, negation and directional markers and the same order of shared content terms. The best question must clear 0.84 and lead another candidate by 0.04. This path returns the related question for confirmation. Its answer stays unavailable until an explicit re-read of the chosen full question.

```sh
node skills/qa-retrieval/build.mjs
node --test skills/qa-retrieval/qa.test.mjs
node skills/qa-retrieval/evaluate.mjs
```

The archive SHA-256 is `cd4a4de1bde866eb13e661d739be7d4be6b9ac43925944056adc13a2b845b8a6`. The unpacked training JSONL SHA-256 is `0c93aaf13b12f855628489665e4ef85ffb8573ad444646f11f4fabdc57a0aabf`.

## Train-derived calibration and holdout

The evaluation script hashes normalized training questions with a fixed salt and uses hash parity to partition source questions. Each class takes the first 40 reproducible examples available after sorting by hash. The swapped-participant class had ten holdout examples. The altered-question classes exclude variants that already have their own answerable exact record. The two partitions share the frozen training knowledge base and compare different source-question groups. This measures transformation fidelity over archived facts.

The calibration objective rewards a related paraphrase that proposes its original question and deducts 0.25 for each other suggestion. The trial grid from 0.68 to 0.84 selected 0.84, with 35 correct suggestions and 49 other suggestions in calibration. The held-out transformation results follow.

| Holdout group | Cases | Correct auto answers | Correct suggestions | Other suggestions |
| --- | ---: | ---: | ---: | ---: |
| Original exact question | 40 | 40 | 0 | 0 |
| Courtesy wrapper | 40 | 40 | 0 | 0 |
| Authorship alternation | 40 | 9 | 13 | 0 |
| Possessive alternation | 40 | 20 | 0 | 0 |
| Year alternation | 40 | 40 | 0 | 0 |
| Other paraphrase | 40 | 0 | 35 | 0 |
| Changed entity | 40 | 0 | 0 | 22 |
| Changed date | 40 | 0 | 0 | 2 |
| Negation | 40 | 0 | 0 | 0 |
| Changed relationship | 40 | 0 | 0 | 26 |
| Added qualifier | 40 | 0 | 0 | 0 |
| Swapped participants | 10 | 0 | 0 | 0 |

There were zero incorrect automatic answers across the 240 positives and 210 contrastive negatives. The 50 related suggestions on negatives still require user confirmation. The held-out counts describe this controlled sample of transformations from training data. They do not measure NQ development or test accuracy, generalization to unseen facts, or the truth or freshness of the archived annotations.

## Host API

`isQuestionCandidate(sop, text)` checks eligibility before loading the ZIP. `loadQuestionIndex(bytes)` validates and indexes a local archive. `createQuestionGrounder(index)(sop, {text})` returns a grounded tool request, a related-question prompt, an ambiguity, or an unmatched result. Register `qaTools` and supply the same loaded index as `context.questionIndex`. An observed receipt includes the match kind, verbatim answer, source question, pinned line citation and record identity.
