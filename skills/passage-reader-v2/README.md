# Passage reader v2 experiment

The rescue policy runs the shipped MiniLM over the full supplied passage first. When that reader abstains, it ranks sentences by per-passage inverse-frequency question term coverage, with a smaller contribution from neighbouring sentences. It tests at most two focus sentences. A rescue requires two distinct views of the same focus to recover the same literal answer at the same original coordinates. The reader abstains on conflicting alternatives. Accepted baseline spans are preserved. The caller still owns passage selection and the independent tool-chain verification.

There is also a guarded window policy and an optional int8 TinyRoBERTa reader. Both were compared only during original-prose development. The window reader adds no model assets. The alternate runtime and reconstruction instructions are in [model provenance](ATTRIBUTION.md).

## Results

The independent authored prose was frozen in `0023de7`. The candidate and selection were frozen in `bf0983e` before opening sealed or classic inputs. Neither challenger beat the shipped configuration on the development safety objective. The rescue policy was the conservative window comparator carried forward.

| Evaluation | Answerable cases | Unanswerable cases | Exact answers, shipped → rescue | Positive token F1, shipped → rescue | Wrong accepted positives, shipped → rescue | False accepts on negatives, shipped → rescue |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sealed prose, direct reader | 12 | 6 | 7 → 7 | 65.0% → 65.0% | 1 → 1 | 1 → 1 |
| Sealed prose, actual fresh first turn | 12 | 6 | 7 → 7 | 65.0% → 65.0% | 1 → 1 | 0 → 0 |
| Sealed prose, after an unverified first answer | 6 | 0 | 4 → 4 | 80.0% → 80.0% | 1 → 1 | — |
| Blind classic, direct reader | 48 | 48 | 27 → 29 | 62.0% → 66.2% | 5 → 5 | 0 → 0 |
| Blind classic, actual fresh first turn | 48 | 48 | 20 → 21 | 47.4% → 49.5% | 5 → 5 | 0 → 0 |

The prose first-turn host ran the local reader on 17 of 18 inputs. Its normal supplied-passage gates accounted for the difference from the direct reader on negatives. The candidate added five focused calls and preserved all host results. For the two-turn diagnostic, each conversation asks the last, unanswerable prose question, then asks the first answerable question from the same passage. Both arms had zero verified first answers in all six pairs. The adapter made three focused calls in these conversations and did not change the six measured follow-up outputs. This probes complete questions after a failed prior turn.

The blind classic sample is a balanced 96-question subset of SQuAD 2.0 development, excluding all 192 question IDs from the shipped reader's calibration and held-out samples. Its ordered ID SHA-256 is `1915c4f8711f46ac297fc9275e8f57222b774094b7cbe3a0862bc573f5fb2d91`. Raw overall EM increased from 78.13% to 80.21%, and overall F1 from 81.01% to 83.09%. The two rescued answers were correct, with no exact regressions. Thirty-seven focused calls raised observed raw median latency from 142 to 158 ms and p95 from 246 to 342 ms. [SQuAD 2.0 source and licensing](https://rajpurkar.github.io/SQuAD-explorer/).

The actual classic host reached the extractor on 77 of 96 turns in both arms. Thirty-one focused calls recovered one additional exact answer. Overall EM rose from 70.83% to 71.88%, and overall F1 from 73.72% to 74.76%. No additional control yielded a span, and no baseline exact answer was lost.

Keep the reader experimental. The small classic extraction gain did not show up in the independent prose host conversations. Lexical focus misses paraphrased relations, and agreement between two views of the same model does not independently establish that a span answers the question.

## Use and reproduce

Run `node skills/passage-reader-v2/build.mjs /path/to/static/assets` to create the two browser-loadable JavaScript entries. Pass existing local baseline and focused extractor instances to `createPassageReaderV2({reader, focusedReader})`. In the evaluated configuration both use the same shipped MiniLM archive, with baseline margin 10 and focused margin 8. The output retains the extractor's normal `answer(request,{signal})` interface and provenance offsets. Reuse it wherever the existing search and verification stages accept a local passage reader. Model weights and both policies run with no network.

From the package root, with the shipped passage-reader distribution built and a checksum-pinned TinyRoBERTa archive prepared as above, run:

```sh
node skills/passage-reader-v2/measure.mjs --phase development --roberta /tmp/tinyroberta.zip --output /tmp/reader-v2-dev.json
node skills/passage-reader-v2/measure.mjs --phase sealed --selection /tmp/reader-v2-dev.json --host /path/to/host --output /tmp/reader-v2-prose.json
node skills/passage-reader-v2/measure.mjs --phase sealed --selection /tmp/reader-v2-dev.json --host /path/to/host --noPrior --output /tmp/reader-v2-noprior.json
node skills/passage-reader-v2/measure.mjs --phase classic --selection /tmp/reader-v2-dev.json --source /path/to/dev-v2.0.json --output /tmp/reader-v2-classic.json
```

Add `--host /path/to/host` to the classic command for the paired actual-first-turn measurement. Host measurements require a clean detached checkout of `nlu-demo` at `8f072010702cb685510e8b077152ed4bf8215b3f`. They inject only the reader through the host's existing resource slot and score the same independently verified original passage receipts.
