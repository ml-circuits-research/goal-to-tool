# V2 shadow replay on CoQA round 3

This measurement uses the already inspected round 3 diagnostic panel of 16 complete conversations and 265 turns. Round 4 is reserved and excluded. Run the frozen opposed policy at threshold 0.60 with its original source retrieval and conversion, single-threaded WASM, and the exact published archive. No changes to the policy or its admission after looking at outcomes.

Replay the released brainVSS host with spelling enabled. Both arms receive the same selected story and every original question in sequence. The host runs as shipped and sees its own prior replies. The isolated shadow also keeps its own recent source-bound subject, and the policy only carries it after its own cited polarity receipt on the immediately preceding turn. No automatic transfer of arbitrary previous answer spans. Shadow replies do not modify the released host's archive, so this is a shadow overlay rather than a live intervention.

Admission requires a supported surface form for an explicit polar question, an active selected passage, and no solved or already substantive polar host reply. Exclude actual host failures and detected unread parts. Give the frozen policy the original question and the host's primary syntax only when exactly one circuit was reported. Otherwise its pre-existing literal subject anchor can apply. Gold aliases never enter the candidate policies. Require exact same-source offsets for any new answer.

Count admission and abstention, reference-polarity coverage and baseline/shadow gain or loss on the panel. A reference polarity requires more than half of the official references to begin with the same explicit yes/no. Review all new emissions against the complete source and exact attached window, distinguishing correct support, plausible error, and obvious error. Evidence offsets only establish quotation integrity. Keep ambiguous and unauditable outputs distinct from supported answers. No general transfer or deployment conclusion follows from a previously inspected diagnostic panel alone.

## Results

Node v22.23.2 replayed all 265 turns in 154.5 seconds after DeBERTa initialization. The baseline reproduced the archived official scores and verified-span count. The shadow changed four clarification-only replies, three on later turns. All four new replies were `Yes.` and agreed with all human references. It preserved every other host response.

| Subset | Turns | Baseline EM / F1 | Shadow EM / F1 | New polar answers |
| --- | ---: | ---: | ---: | ---: |
| All | 265 | 16.04 / 19.32 | 17.55 / 20.83 | 4 |
| Later turns | 249 | 14.76 / 18.12 | 15.96 / 19.32 | 3 |
| Explicit polar surface form | 40 | 0.00 / 0.17 | 10.00 / 10.17 | 4 |
| Admitted | 39 | 0.00 / 0.17 | 10.26 / 10.43 | 4 |
| Majority reference yes/no | 37 | 0.00 / 0.18 | 10.81 / 11.00 | 4 |

The historical replay counted 89 clarification turns without tool calls. The live stage trace describes all 89 as `needs_input`. Of those, 39 met this run's explicit-question gate and 36 had a majority yes/no reference. On the whole panel, one of the 40 explicit polar prompts already had a verified nonpolar answer conveying no and was preserved. Two majority-yes prompts lacked the final question mark and remained outside admission.

| Result among admissions | Majority yes | Majority no | No majority yes/no | Total |
| --- | ---: | ---: | ---: | ---: |
| Unsupported conversion | 10 | 9 | 4 | 23 |
| No anchored window | 1 | 1 | 0 | 2 |
| Uncertain entailment | 5 | 4 | 1 | 10 |
| Asserted yes | 4 | 0 | 0 | 4 |
| Asserted no | 0 | 0 | 0 | 0 |
| Total | 20 | 14 | 5 | 39 |

All four new emissions passed same-source and offset checks. Manual review found four substantively correct polarities, zero plausible errors, zero obvious errors, no unsupported emissions on the five admitted turns without majority polarity, and no older answers overwritten. Three quoted windows were self-sufficient. One window described Chan Buddhism reaching Vietnam and used the Japanese name Zen elsewhere in the same sentence. An earlier sentence supplied the explicit identity connecting the terms. That answer is correct in the complete story, with an incomplete standalone witness. The recovered turns are 7/18, 8/9, 13/1 and 13/10 using one-based panel-conversation and turn indices. The incomplete citation is 7/18. No admitted result used a subject from a previous shadow receipt.

Fourteen admissions reached NLI. Their warm observation p50/p95 durations were 284/618 ms with nearest-rank quantiles. Across all 39 admissions including quick abstentions they were 0.29/488 ms. The model ZIP remains 66 MiB. The earlier [small conversation-reader shadow](../conversation-reader/COQA-SHADOW.md) emitted zero answers on its separate 361-turn panel. This run establishes some positive coverage from the general DeBERTa model. The different panels, host versions and gates prevent a head-to-head effect estimate. Four positive answers, zero negative answers and no demonstrated contextual carryover leave the existing no-integration decision in place.

## Reproduce

Use the existing V2 archive and tokenizer installation documented in [the model README](README.md), the official [CoQA development file](https://stanfordnlp.github.io/coqa/), and a detached checkout of nlu-demo at `8d0ebc399101c1bd6ec0990da73ecd13c5905ef8`. Provide a second demo checkout containing the preexisting round manifest, trace equivalences and official scoring port. Run from the repository root.

```sh
node skills/polar-entailment-v2/coqa-shadow.mjs \
  /path/to/round-3-host /path/to/nlu-demo /path/to/coqa-dev-v1.0.json \
  /path/to/assets.zip /path/to/ort.wasm /path/to/tokenizers.mjs /tmp/v2-coqa-shadow.json
```

The output is local review material and includes literal evidence excerpts only on new emissions. This report distributes no corpus text. The host build manifest SHA-256 is `3be4d8d3a89c0c68d1ddf6425b76c6a065891fe9ad07acc82670669a2d30f754`; the ordered cohort SHA-256 is `f4aade5fbb223603ee4d717ad8c72cd836d20bc7e8f4d90b2e6d1c713e0ad026`.

## Frozen confirmation on round 4

Use the same host revision, model digest, threshold, polar question gate, evidence checks, context and reference masking. The preexisting disjoint round contains 17 whole conversations and 274 turns with ordered ID SHA-256 `28e90cbad818e3898029802eb5892b9a99691b60d79f7c4422034fff7579a79d`. Append the positional argument `4` after the output path to run it. The visible whole-panel score is paired. Independently review every changed answer against its source and citation. Preserve all misses, audit contradictory or unsupported emissions and distinguish contextual from self-contained receipts. A repeated positive gain can justify an opt-in prototype with no asset load on unsupported turns. Sparse coverage, uncorrected false answers, cold cost and lack of negative transfer constrain what the prototype can support.

Node v22.23.2 replayed all 274 turns in 175.5 seconds after model initialization. The baseline had 78 verified spans, 107 tool stops and 89 clarifications without tool calls. All four changed replies occurred on later turns that had produced clarifications. The other 270 final replies were identical.

| Subset | Turns | Baseline EM / F1 | Shadow EM / F1 | New polar answers |
| --- | ---: | ---: | ---: | ---: |
| All | 274 | 18.34 / 22.60 | 19.43 / 23.69 | 4 |
| Later turns | 257 | 16.15 / 20.29 | 17.32 / 21.45 | 4 |
| Explicit polar form and admitted | 56 | 0.00 / 0.00 | 5.36 / 5.36 | 4 |
| Majority reference yes/no | 55 | 0.00 / 0.00 | 5.45 / 5.45 | 4 |

| Result among admissions | Majority yes | Majority no | No majority yes/no | Total |
| --- | ---: | ---: | ---: | ---: |
| Unsupported conversion | 17 | 20 | 2 | 39 |
| No anchored window | 0 | 2 | 0 | 2 |
| Uncertain entailment | 4 | 4 | 3 | 11 |
| Asserted yes | 3 | 1 | 0 | 4 |
| Asserted no | 0 | 0 | 0 | 0 |
| Total | 24 | 27 | 5 | 56 |

All four new citations passed literal same-source offset checks. Two matched a faithfully converted question and supported the answer on their own. A third answer agreed with the references, and the wider story supported it, but its malformed proposition incorrectly separated the possessive modifier from its noun. The evaluator credits the visible answer under CoQA scoring while the request integrity audit fails it. The fourth answer was plainly wrong. Its cited evidence denied a general preference and then gave one exception, while the model affirmed the general preference. No new answer was marked plausible but wrong. The four changed turns are 4/7, 7/2, 14/5 and 17/6 using one-based conversation and turn indices. The malformed proposition is 7/2, and the contradicted reply is 14/5. No admitted result used a previous shadow receipt.

The 15 decisions that reached NLI took 359 ms p50 and 542 ms p95 with nearest-rank quantiles. Across all 56 admitted attempts these were 0.036 ms and 423 ms. The 66 MiB archive remained unchanged. The standalone browser compatibility test reported 4.28 s locally for cold loading and initialization. This run did not install the model into the browser chat.

Round 4 confirmed a small gain in visible exact matches and exposed a false positive even with a literal citation. Across both panels, the shadow emitted eight answers, seven matched the majority answer, and it supplied zero correct negative answers. The confirmation panel returned a clearly contradicted response on one of four emissions and an incorrectly signed question on another. A separate check of exact source identity and offsets did not prevent either problem. Keep the model as optional research. No host change, lazy-loading prototype or deployment followed this result.
