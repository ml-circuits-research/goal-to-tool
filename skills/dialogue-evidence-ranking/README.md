# Dialogue evidence ranking experiment

Keep learned ranking out of the default reader. The bounded residual improved its history-only base on a fresh QuAC panel, but the simpler current-question lexical ranker remained ahead. History-weighted lexical ranking helped substantially on the independently frozen CoQA panel and can be used as an optional candidate-proposal strategy behind a real source verifier.

## Frozen panels

The first model used 9,977 QuAC v0.2 training questions and 42,328 same-passage preference pairs. Training took 5.68 seconds on an aarch64 CPU in Node. Identical cross-split paragraphs were excluded. The sampled fitting and scored held partitions contain 2,304 and 415 normalized article titles respectively, with zero title overlap. The 1,000 initial held follow-ups yielded 854 usable annotated source rationales. CoQA round eight contributed 159 original follow-up questions from 16 conversations. Of those questions, 158 had a usable annotated rationale and 153 had at least one normalized nonpolar alias in a sentence. CoQA did not enter training or model selection. Round eight rankings were frozen before reference scoring and remain development evidence for any future iteration. Round nine was never inspected.

| Ranking method | Held QuAC rationale R@1 | R@3 | CoQA R8 rationale R@1 | R@3 | CoQA alias hits @1 / @3 (of 153) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current question lexical | 20.96% | 39.58% | 34.18% | 48.73% | 57 / 82 |
| Last lexical-proposal proximity only | 10.07% | 28.10% | 19.62% | 41.77% | 35 / 73 |
| Current + previous user questions lexical | 20.96% | 39.11% | 42.41% | 60.13% | 72 / 104 |
| Fitted without temporal features | 13.11% | 30.33% | 17.09% | 38.61% | 36 / 75 |
| Fitted full model | 12.30% | 31.38% | 12.66% | 32.28% | 31 / 69 |

All readers ranked original sentences up to the corpus-agnostic source budget. A rationale label required overlap with the annotated span after local offset validation, with multiple positive sentences permitted when overlap was at least half that of the maximum. This measures sentence retrieval. An alias elsewhere in a sentence or a partial rationale is weaker evidence than an independent checked answer. The ranking diagnostic including all methods ran in 0.20/0.36 ms p50/p95 on QuAC and 0.13/0.19 ms on CoQA, excluding corpus loading. These are local Node measurements, without browser transport or native planner cost.

## Objective and candidate audit

On 845 QuAC training-side article-disjoint development questions, the original pairwise fit reduced mean hard-negative logistic loss from 0.689 for current lexical to 0.590. Full-list recall nonetheless fell from 185/348 hits at top 1/top 3 to 116/272. The mined top hard negative had mean current lexical score 0.382 against 0.214 for the positive. Positive and hardest lexical-negative spans averaged 164 and 134 characters. Whole-passage lexical scores tied in 181 of 845 groups, and all selectors resolve ties in source offset order. Candidate lists are identical across methods. Record IDs seed the deterministic training negative and dataset sample only; IDs are absent from ranking features. On initial held QuAC, the original model selected average top-1 span length 231 characters, versus 136 for current lexical. On CoQA the corresponding lengths were 202 and 104. The original model overweights broad sentences and discounts lexical matches disproportionately in the deliberately hard mined pairs. Matching sampled loss to full-list recall matters more than that loss alone.

The residual trained in 5.16 seconds on 9,994 eligible QuAC fit questions with the history lexical score held fixed. Standardized features were clipped to ±3 and the entire adjustment limited to ±0.12 per sentence. The training-side development history score improved from loss 0.701 and 176/340 top 1/top 3 hits to 0.676 and 197/365 with the residual. The new panel excluded every article present among the first 1,000 QuAC held rows. It contains 853 follow-up turns from 130 articles, with 675 usable rationales.

| Fresh article-disjoint QuAC ranker | R@1 | R@3 |
| --- | ---: | ---: |
| Current question lexical | 23.11% | 44.44% |
| Current + history lexical | 21.93% | 42.67% |
| Original fitted model | 11.26% | 27.70% |
| Original fitted without temporal features | 13.19% | 29.19% |
| Bounded residual over history | 22.22% | 43.85% |

Neither learned model meets the frozen replacement objective. Temporal proximity alone performed worse than current lexical, and adding a learned chronology term to the first model made external transfer worse. The coherent improvement on CoQA belongs to the unfitted lexical-history comparator. Its QuAC regressions and lack of live answer verification prevent a general deployment claim.

## Optional evidence proposal

Import `createDialogueEvidenceTool({strategy:'lexical-history'})` from `tool.mjs` and explicitly register the returned read definition with a `ThinkingSession`; `strategy:'lexical'` provides the current-question fallback. Input has the original question and exact active `sourceId`. The caller supplies `context.readingSource` and optionally `context.priorUserQuestions(sourceId)` for verified request history in that source. The tool validates its source before and after any asynchronous context lookup. The proposed candidates retain original UTF-16 offsets and literal text with scores that rank sentences only. Output epistemic status is `candidate`. A separate reading and verification operation must establish any answer. The tool never returns yes/no or an extracted answer. Direct portable scoring uses `proposeDialogueEvidence(...)` in `index.mjs`, with the 25-weight array from `weights.mjs` only for the experimental learned strategy. The frozen residual weights and score are available separately for reproduction.

## Provenance and reproduction

QuAC v0.2 training was released by Eunsol Choi and collaborators under CC BY-SA 4.0. This experiment retains weights and aggregate counts; it packages no corpus, question, annotated answer or benchmark output. CoQA v1.0 is the original Stanford evaluation release, used locally for scoring only. [QuAC source and authors](https://quac.ai/) · [CoQA source and authors](https://stanfordnlp.github.io/coqa/).

Run from this skill directory with Node 22. The freeze step writes model-ranked sentence indices and UTF-16 coordinates; the scoring step reads that completed artifact.

```sh
node train.mjs "$quac_train" model.json
node evaluate.mjs freeze "$quac_train" "$coqa_dev" "$coqa_rounds" model.json rankings.json
node evaluate.mjs score "$quac_train" "$coqa_dev" "$coqa_rounds" rankings.json results.json
node residual.mjs fit "$quac_train" - residual.json
node residual.mjs freeze "$quac_train" residual.json residual-ranks.json
node residual.mjs score "$quac_train" residual-ranks.json residual-results.json
node --test ranking.test.mjs
```

QuAC training input SHA-256 is `ff5cca5a2e4b4d1cb5b5ced68b9fce88394ef6d93117426d6d4baafbcc05c56a`. CoQA dev input SHA-256 is `dfa367a9733ce53222918d0231d9b3bedc2b8ee831a2845f62dfc70701f2540a`. The sealed round-eight panel SHA-256 is `3e8e8af5fe4bd3ce304576aae7b263dddfa7eea6d6ac1b93cc64474dff185b40`. Frozen prediction SHA-256 values are `14cf202075e1329a1cb60d12f9ae5da5376064e61823ed0dcfaea311f54222f5` (first run, includes observed latency) and `522dd230e4cb886ae9d2c70fa5d64e5500867845b97178066d1eff7faba35775` (fresh residual run). Neither experiment changed a released tool. The earlier direct span-reader comparison remains at `/tmp/span-depth-transfer/README.md`.
