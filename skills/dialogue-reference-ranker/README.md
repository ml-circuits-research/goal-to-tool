# Verified-antecedent ranker

Research-only feasibility prototype for ranking recent observations from one active source. Given structured features for the question and actual earlier receipts, a 133-parameter network returns candidate scores. It does not read raw prose, have model knowledge of any entity, or generate an answer. The host must supply source-local entity IDs and verified observations, and a separate verifier must establish the proposed link and the new answer. The proxy verifier in this experiment uses the generated story ledger and cannot serve that role in live chat.

## Frozen simulation

[Protocol](PROTOCOL.md) was committed before data generation. [Generator](synthetic.mjs) and [fit + evaluation](fit-evaluate.mjs) were committed before fitting. The experiment used original synthetic data only, with separate story domains, entity vocabularies, and utterance templates across splits. The scorer consumes only canonical features derived in the simulator, so these splits test transfer of scoring under unchanged feature distributions. Nothing here measures parsing unfamiliar grammar.

| Ranker | Top correct before abstention, of 1,032 | Correct after gate, of 1,032 | Wrong positive proposals | False control proposals, of 504 | All abstentions, of 1,536 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recency | 369 | 0 | 0 | 0 | 1,536 |
| Equal-weight compatibility | 906 | 38 | 0 | 0 | 1,498 |
| Equal-weight compatibility plus recency | 889 | 243 | 0 | 13 | 1,280 |
| Learned | 948 | 196 | 0 | 1 | 1,339 |
| Learned without recency | 928 | 162 | 0 | 0 | 1,374 |

All 1,032 positive groups contained an eligible true candidate. Overall 1,285 groups contained at least one eligible candidate. Each method used only calibration to choose its score and margin thresholds. Recency calibrated to abstain everywhere. Equal-weight compatibility plus recency exceeded the 2% control false-acceptance target on held-out data (13/504, 2.58%). Learned scored 196/1,032 correct after the gate (19.0%) and had one control false proposal (0.20%). It gained 34 accepted positives over its own no-recency variant and still left 836 positives unanswered. The simulator’s independent acceptance step rejected every false proposal. The learned miss was in the absent-source-link class. It made no proposals on the 122 ambiguous, 129 wrong-source, or 122 missing-receipt controls.

The last three control results are partly built into the experiment. Ambiguous controls share the same features, so an exact score tie can establish uncertainty. The missing-receipt and wrong-source controls explicitly name the intended referent, which makes the other names ineligible. Incorrect from-source links with skewed cue combinations and natural ambiguous pronouns can be harder. Equal-weight compatibility plus recency has higher raw yield at lower control precision; the synthetic evidence does not establish that the learned scorer is preferable in a live system.

Training uses 12 shuffled passes of deterministic JavaScript stochastic gradient updates on eligible training candidates, with a 12-unit tanh hidden layer, logistic output, and a learning rate of 0.035. Two fitted checkpoints together serialize in 5,463 bytes of uncompressed JSON. The importable JS scorer is 2,769 bytes as measured after the frozen run. On the run host the learned scorer took 1.421 μs on average per bounded held-out group in Node after warmup. Plain module inference also passed over local HTTP in headless Chromium 154.0.8037.92, taking 2.08 μs per six-candidate group over 100,000 warmed iterations. The Node run used v22.23.2. These timings exclude parsing and evidence verification.

## Independent live receipt audit

The [ten original stories](natural-panel.mjs) were frozen before fitting. The pinned demo at `8d0ebc3` ran brainVSS with spelling enabled, each supplied passage and its complete two-question history. The evaluator matched the returned answers against the original source intervals and checked the actual tool call and observation. Gold antecedents and answers stayed outside the pipeline.

| Measure | Observed |
| --- | ---: |
| Verified answers in the two-turn histories | 19/20 |
| Conversations with two verified history answers | 9/10 |
| Positives with the intended antecedent in a verified receipt | 7/7 |
| Positives with the intended antecedent and two verified history answers | 6/7 |
| Exact baseline answers on positive follow-ups | 3/7 |
| Verified baseline spans that missed the expected follow-up answer | 2/7 |
| Controls with a verified final span | 0/3 |

Four positive baseline misses have the intended antecedent present. This is headroom for a conditional strategy, not evidence that the scorer recovers any of them. The actual host has no generic extractor for the multi-receipt role, frame, focus and topic fields this model expects, or a verifier for arbitrary selected links. The audit therefore evaluates receipt availability only. No model input in this panel was prepared from reference features. Keep the prototype isolated pending a generic verified feature adapter and a broad paired evaluation.

## Reproduce

```sh
node skills/dialogue-reference-ranker/fit-evaluate.mjs /tmp/dialogue-reference-model.json
node --test skills/dialogue-reference-ranker/ranker.test.mjs
node skills/dialogue-reference-ranker/audit-receipts.mjs /path/to/pinned-nlu-demo
```

The browser-compatible `index.mjs` uses no platform-specific APIs. Use a fitted model object with `scoreCandidate(model, input)` as the scorer passed to `rankCandidates({query,candidates,score})`. With the measured configuration, `suggestCandidate(ranked,{score:0.65,gap:0})` returns a candidate ID and score or abstains. The score is an experimental classifier output, with no calibrated interpretation as the probability of a true answer. A proposed ID alone cannot establish a new answer. No release currently calls this module.
