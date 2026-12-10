# Retrieval-adapted passage QA reader

This experiment further trains the deepset MiniLM SQuAD 2 model on annotated Natural Questions training spans and actual Simple English Wikipedia retrieval decoys. It uses the existing offline browser and Node passage reader, including evidence offsets, source attribution, inference budgets, numeric checks and conflict-based abstention. Only the weights and selected margin change. The experiment has no default tool registration.

## Exposure and fitting

The [protocol](PROTOCOL.md) fixes the split, candidate panels and calibration objective. The input is the original Natural Questions v1.0 simplified training gzip, pinned by SHA-256 `1c76a71a9d5d31f2d15881b202b03241fa56140ffe05d42de5f3124413f92243`. Both evaluation panels reserve 96 questions with article and question groups distinct from fitting. All 144 source articles used in the separate [English passage experiment](../english-passages/README.md) were reserved. No NQ development or test questions or labels were used.

The fitting split selected 2,400 positive and 600 native null rows. Candidate preparation excluded rows or decoys sharing an evaluation article title or normalized passage. It also skipped known-answer decoys that contained the normalized annotated short answer. The exporter retained 2,385 annotated positive pairs after token clipping, 599 annotated null pairs and 5,682 retrieved decoy pairs. The calibration reader additionally excluded eight retrieved passages that overlapped the held-out panel.

The two-epoch fit used AdamW at a peak learning rate of 0.00002 with 8% warmup, 0.01 weight decay, gradient clipping at 1.0, and span cross-entropy with null examples weighted 0.55. Training used seed 3837641, BF16 CUDA autocast, batches of 32 and a token limit of 256. The one-epoch continuation added group-level supervision with weight 0.25. It makes the exact span compete against the other passages from the same retrieved candidate group and the null option. The initial fit and continuation took 64.4 s and 36.5 s on the NVIDIA GB10 using PyTorch 2.14.0+cu130. Maximum allocated GPU memory was 2.27 GB and 2.16 GB, respectively.

| Local input | SHA-256 |
| --- | --- |
| Selected NQ examples | `845335fdc2fbc586aee9ee898d3e8ad764fb29a83e1cf32c41a936ea4d1f7041` |
| Frozen fitting pairs | `0b156fe829fea42c31a16b3307b4446b095149b50897ee8a9c3fee932cf0c6da` |
| Frozen evaluation candidates | `192eaf035bb65839989efb2ff746f7903852c6a2c97ecbc5258a77762858d446` |
| Simple English retrieval manifest | `2cb94b6c4f171b661df6d616cfee91e82b40694edad3cccf11a78786a0d3a820` |

## Reproduce locally

Run the commands from this skill directory. Use Python with CUDA-enabled PyTorch 2.14.0, Transformers 4.57.6, ONNX 1.17.0 and ONNX Runtime 1.22.0. Point the checkpoint arguments at the original deepset MiniLM snapshot from the [baseline passage QA documentation](../passage-qa/README.md). Go through the English passage protocol to recreate the optional reserve lists for the exact run.

```sh
python prepare.py /path/to/simplified-nq-train.jsonl.gz /tmp/open-reader/examples.jsonl \
  --reserve /tmp/nq-holdout.json.gz --reserve /tmp/nq-seen.json.gz
node candidates.mjs /tmp/open-reader/examples.jsonl /tmp/open-reader

python fit.py /path/to/deepset-checkpoint /tmp/open-reader/fitting.jsonl /tmp/open-reader/span-weights
python fit.py /path/to/deepset-checkpoint /tmp/open-reader/fitting.jsonl /tmp/open-reader/ranked-weights \
  --epochs 1 --ranking 0.25 --resume /tmp/open-reader/span-weights

python export_model.py /tmp/open-reader/span-weights /tmp/open-reader/span-export
python export_model.py /tmp/open-reader/ranked-weights /tmp/open-reader/ranked-export
node build.mjs /tmp/open-reader/span-export /tmp/open-reader/span-audit --audit
node build.mjs /tmp/open-reader/ranked-export /tmp/open-reader/ranked-audit --audit
```

Use `evaluate.mjs` for both `calibration` scenarios, `retrieval` and `controlled`, on each audit build. Use `select.mjs` to select one variant and threshold from the four calibration reports. Build the selected variant without `--audit`, passing that threshold as the third argument to `build.mjs`. The audit bundle exposes internal candidate evidence only to the local calibration script, which checks the gate against the ordinary reader at margin 10.

Use `evaluate.mjs` in `held-out` mode to compare the frozen baseline and selected runtime. In the retrieval condition both receive the same top three lexical passages. In the controlled condition the annotated source paragraph is added at a deterministic position, including the annotation-selected page for null examples. Stage one and stage two use the same held-out cases for any reported comparisons. The normalized short-answer string is the exact-match target. Missing strings and native null annotations are scored separately. Alternative valid answers and unsupported aliases can both occur in these automatic labels.

The portable build writes an ordinary `open-qa-reader.mjs` and `open-qa-reader-assets.zip`. The module has the same `openPassageQA({assets})` interface as the original reader. The ZIP includes the int8 ONNX span graph, unchanged vocabulary, WASM CPU runtime and notices. The [frozen browser module](release/open-qa-reader.mjs) and [compressed int8 weights and runtime](release/open-qa-reader-assets.zip) preserve the calibrated research build. Training corpora and optimizer checkpoints stay local. The demo does not load this optional release. See [attribution](ATTRIBUTION.txt) for upstream license and source details.

## First pilot results

Calibration selected the group-loss continuation at margin 14. In calibration it answered none of the retrieval-only cases. With an annotated paragraph inserted, it produced eight exact matches and three wrong spans, with no null accepts. Neither trained variant produced a correct calibration answer on the retrieval-only set at any margin at or above 4.

| Held-out condition | Reader | Alias-supported | Exact | Wrong with alias present | Accepted without alias | Abstained |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Retrieval only | Original MiniLM at 10 | 14/96 | 2 | 4 | 4 | 86 |
| Retrieval only | Adapted at 14 | 14/96 | 0 | 0 | 0 | 96 |
| Controlled | Original MiniLM at 10 | 64/96 | 10 | 19 | 2 | 65 |
| Controlled | Adapted at 14 | 64/96 | 6 | 1 | 1 | 88 |

One of the original reader's four retrieval-only accepts without an alias came from a native NQ null question. The other three came from known-answer questions whose retrieved passages lacked the annotated alias. On the controlled panel, all missing-alias cases were native nulls. The adapted reader's controlled improvement was in precision among returned spans, accompanied by a drop in exact-match coverage. Its retrieval-only result was complete abstention.

The selected continuation exported to a 30,758,846-byte ZIP, SHA-256 `27891ea2deb284a249665c0b4d8045cc90a55180392d80fc8726d558f2632f20`. The normal portable Node build reproduced these results. Neither variant met the criteria for promotion. The source prose and the lexical decoys came from different corpora, which allowed source style to correlate with the training label. A separate protocol tests matched-source supervision on fresh examples.

## Matched-source follow-up

The follow-up used fresh article buckets and reserved 3,336 prior source articles. It assembled 600 annotated positive questions and 96 native nulls in each fresh evaluation pool. In the held-out pool, 15 positives met all three preregistered support criteria: matching normalized article title, one literal alias occurrence, and a matching question term outside the title in the same sentence. The minimum was 24. The selector also found 24 known-answer questions with absent aliases and 24 annotated null questions. The shortfall stopped the follow-up before calibration, fitting or any performance comparison. These counts measure the strict support filter over retrieved passages.

The source style concern from the first pilot was measurable. All 2,386 annotated gold paragraphs had whitespace before punctuation, as did 99.2% of annotated native null paragraphs and 4.8% of retrieved Simple English decoys. The matched-source selector is available locally with the frozen thresholds and exclusions:

```sh
python prepare.py /path/to/simplified-nq-train.jsonl.gz /tmp/open-reader/matched/examples.jsonl \
  --matched --exclude-pilot /tmp/open-reader/examples.jsonl \
  --reserve /tmp/nq-holdout.json.gz --reserve /tmp/nq-seen.json.gz
node matched-candidates.mjs /tmp/open-reader/matched/examples.jsonl /tmp/open-reader/matched
```

The fresh selected-example SHA-256 is `2616c00618a7111ef1d554c4760bf06ea46b60a4ac8051e916d641f366608d39`. The first pilot passed a Chromium evidence-offset smoke with inference network access disabled. Production keeps the pre-existing MiniLM reader.
