# Answer–evidence compatibility pilot

Keep the adapted classifier offline. It marginally improved pair ordering on the independent QuAC panel, but regressed on the original authored actor/addressee controls. Neither model met the frozen transfer criterion for accepting unsupported candidates.

## Data and model

The cross-encoder brackets the candidate's literal source occurrence with two existing MiniLM vocabulary tokens. Inputs are the original question plus source sentence and the indicated candidate. No source identity, numerical offset, explicit span length, or prior answer enters the model. Training combines matched-pair logistic loss and a 0.25-weight pointwise classification term. AdamW used learning rate 0.00002, weight decay 0.01, clipping at 1.0, batches of 24 pairs and two epochs of BF16 CUDA autocast. The initial encoder is the unchanged deepset MiniLM SQuAD2 QA checkpoint. For comparison, the baseline uses that checkpoint's exact candidate start/end score against its null score in the identical unmarked sentence. Simpler controls are local question overlap and a preference for the earlier span.

SQuAD 2.0 training titles were divided into 310 fit, 52 calibration and 62 held diagnostic articles, with no normalized title overlap. Of 4,800 training pairs, 4,797 fit the bounded marked input. Both candidates match coarse span type and word count and come from the same paragraph. Most are names, with dates and bare numbers making up the remainder. The 640 QuAC transfer rows cover 489 articles, excluding all matching normalized SQuAD training titles. Some topics may still overlap under different titles, and the MiniLM initializer already learned from SQuAD. Natural negatives are unannotated distractors and can include valid alternate candidates. The author-written contrast panel independently changes the question while preserving both source occurrences and their order. No CoQA data, questions, or scores were used. [Stanford SQuAD 2.0 and CC BY-SA 4.0](https://rajpurkar.github.io/SQuAD-explorer/) · [QuAC and data provenance](https://quac.ai/) · [deepset checkpoint and CC BY 4.0](https://huggingface.co/deepset/minilm-uncased-squad2)

## Results

Pair accuracy asks whether the annotated span outranks the comparable distractor, giving a tie half credit. This does not measure whether untrained candidate retrieval would find the correct span.

| Panel | Earlier-span baseline | Local overlap | Exact MiniLM QA score | Adapted compatibility |
| --- | ---: | ---: | ---: | ---: |
| SQuAD calibration, 640 pairs | 51.6% | 74.8% | 97.5% of 639 | 97.2% |
| Held SQuAD train articles, 640 | 55.5% | 78.4% | 98.6% of 637 | 99.1% |
| Independent QuAC, 640 | 55.9% | 56.6% | 79.8% of 635 | 80.5% |
| Authored same-source counterfactuals, 36 | 50.0% | 61.1% | 88.9% | 86.1% |

On the 635 QuAC pairs scored by both models, the adapted score fixed 49 baseline mistakes and introduced 43. On authored actor/addressee contrasts, unmodified MiniLM ordered 12 of 16 correctly and the adaptation ordered 11. Both got all eight separate-event and twelve time-event comparisons. The baseline got both swapped questions right in 14 of 18 source sentences; the adaptation did so in 13. Source order is balanced by construction for the authored contrasts. The hardest remaining errors involve reversal of participant roles, including passive and prepositional argument structures.

Acceptance thresholds require at least 20% positive coverage and at most 5% weak-negative acceptance on calibration. The fixed unmodified/learned cutoffs were 7.1199 and 0.5179. They respectively accepted 534/603 annotated positives and 31/30 weak negatives in calibration. On held SQuAD they accepted 540/587 positives and 14/16 negatives. On QuAC the baseline accepted 264 positives and 55 negatives and the adaptation accepted 280 positives and 43 negatives. The latter's weak false-accept rate was 6.72%, above the calibration ceiling. On authored contrasts the baseline accepted 30 positives and 6 negatives, while the adaptation accepted 27 positives and 4 negatives. Post hoc requiring both thresholds on the common QuAC pairs retained 195 positives and 27 weak negatives. The conjunction cost and coverage require a new independent check before any host use.

Training took 28.13 s on one NVIDIA GB10 with 2.19 GB peak allocated CUDA memory. Loss was 0.1571 then 0.0341. The additional checkpoint is about 127 MiB. Warm batched QuAC scoring took a median 1.21 ms per pair for the original QA score and 1.24 ms for the adapted score, measured separately on the same CUDA device. A combined check would require both models or an additional pass. These are single-process, batched researcher timings rather than request latency in a deployed service.

## Reproduce locally

Use Python 3.12 with PyTorch 2.14/CUDA, Transformers 4.57 and safetensors. The existing SQuAD and QuAC training JSON releases remain local. Run from the skill directory and use the existing GPU lock when sharing the device.

```sh
python prepare.py fit "$squad_train" /tmp/compat-squad.json
python prepare.py transfer "$squad_train" "$quac_train" /tmp/compat-quac.json
flock -x /tmp/soplang-gpu.lock python train.py --data /tmp/compat-squad.json --checkpoint "$minilm" --out /tmp/compat-model
flock -x /tmp/soplang-gpu.lock python evaluate.py freeze --squad /tmp/compat-squad.json --quac /tmp/compat-quac.json --contrasts contrasts.zip --checkpoint "$minilm" --weights /tmp/compat-model --out /tmp/compat-raw.json
python evaluate.py score --weights /tmp/compat-raw.json --out /tmp/compat-report.json
python -m unittest test_compatibility
```

Pinned SHA-256 identities are SQuAD train `68dcfbb971bd3e96d5b46c7177b16c1a4e7d4bdef19fb204502738552dede002`, QuAC train `ff5cca5a2e4b4d1cb5b5ced68b9fce88394ef6d93117426d6d4baafbcc05c56a`, initializer weights `240478c7251d5e55be35feb47177054b960259b9328af662ea3cee87ce9755a6`, trained checkpoint `9540717b5c8c037d13c56181e1ba3e76c0dd2db17a7d71a62c2329cc27ef2a58`, authored panel `017522d4e6c3e4be43bca66ebe10d3d5eff07679b44c3725c1af26aa9af95588`, frozen scores `ba843a4938266aef05da3f40ac63ddf2b0b32b48052d7422e7440c3b79c97e5f`. The training run also retains a research-only checkpoint ZIP under `local-data/goal-to-tool/models/answer-evidence-compatibility/` in the shared workspace. This experiment adds no browser package, default tool, hosted service, or corpus text to the application.
