# Optional polar entailment experiment

The model failed the preregistered natural-prose transfer gate. The default cutoff abstains on every question. The workbench configuration and shipped assets were left alone. This experiment accessed no classic QA benchmark data.

The reader in `index.mjs` inverts one affirmative English polar question, retrieves up to five literal one- or two-sentence windows from the selected reading source, then scores entailment, contradiction and neutrality. Every proposed answer includes the original source ID and exact UTF-16 evidence. A follow-up pronoun can inherit the subject only from an immediately preceding supported answer on the same selected source. Source changes and asynchronous invalidation clear that context. Classifier probabilities are estimates of what the passage says. As the results show, the model can cite the right span and infer the wrong polarity.

## Sealed results

[Protocol](PROTOCOL.md) and [authored fixtures](controls.sop) preceded evaluation. Five calibration passages had 20 turns. Sixteen test passages had 64 turns: 32 yes, 16 no and 16 unknown. Each passage has its own ordered session. The authored probes cover prose about energy, water and space, with related topics and some repeated source organizations. They are a small engineering sample, not an independent random sample of either documents or users. The natural suite tests explicit negation and underspecification. An independent test with a mocked classifier also covers the opposing-evidence veto. The natural suite does not establish its reliability on documents with inconsistent testimony.

| Test system | Correct decisions / 64 | Cited correct / emissions | Answerable coverage | False on unknown / 16 | Median / p95 |
|---|---:|---:|---:|---:|---:|
| Released workbench, brainVSS + spelling | 16 | 0 / 0 | 0% | 0 | 524 / 1,143 ms |
| Previous pilot, lexical | 17 | 1 / 1 | 2.1% | 0 | <0.1 / 0.09 ms |
| Previous pilot, learned | 17 | 1 / 1 | 2.1% | 0 | <0.1 / 0.05 ms |
| Exact lexical after inversion | 23 | 7 / 7 | 14.6% | 0 | 0.09 / 0.22 ms |
| New reader, fail-closed | 16 | 0 / 0 | 0% | 0 | 0.07 / 0.18 ms |
| Diagnostic, top lexical window + NLI at 0.60 | 42 | 27 / 43 | 56.3% | 1 | 0.84 / 1.18 ms |
| Diagnostic, five-window NLI rerank at 0.60 | 39 | 26 / 46 | 54.2% | 4 | 3.01 / 5.65 ms |

Decisions include correct unknowns. Coverage requires correct polarity and the exact expected evidence in a valid source span, divided by the 48 answerable turns. Precision is undefined for zero emissions. The prior pilot needed clause shapes rarely present in these passages. The actual released workbench answered none in the required yes/no form and returned no cited nonpolar responses or engine errors. Its unknown counts include clarification prompts, so 16/64 is an evaluator mapping, not 16 explicit assertions of insufficient evidence. The timings exclude model loading and include interactive turn inference for the host. Chromium 154 running the browser ESM bundle from a local file reproduced all nine class probabilities exactly against Node on the same three-pair smoke input. The latency numbers are from Node.

No confidence setting reached 95% on calibration. At 0.60, 9/13 cited answers were correct. At 0.70, 8/11; at 0.80, 5/7; at 0.85, 3/5; and at 0.90, 0.95 and 0.98 there were zero answers. Diagnostic inference at 0.60 is shown to expose the low-confidence behavior. It was not selected for deployment. It recovered the intended proposition on 56/64 test turns and put the exact gold evidence in a candidate window on 47/48 answerable turns. Higher candidate availability did not translate into precise inference. Five-window reranking found only 26/46 supported answers and increased false answers on unknowns from one to four.

The reranker answered yes for 15 of 16 explicit negative examples and never got a negative example right. For example, it marked a claim about turbines burning fuel as true while citing a sentence that explicitly rules that out. Even given the author’s exact proposition and evidence, the int8 model chose entailment for all 32 positive cases and 14 of 16 negatives, and chose neutral for the other two. That oracle-input diagnostic isolates a classifier limitation from retrieval and conversion errors. A separate conversion failure rearranged a past participle in the question about petroleum-derived plastics. These findings support leaving the classifier fail-closed. Neither the test prompts nor their results were used to refit the model, converter or threshold.

## Representation and provenance

The encoder was Google BERT-Tiny in the MIT Hugging Face port by Prajjwal, with a new three-way classification head. The training used 72,000 labelled pairs from the SNLI training partition. The internal audit used a distinct 3,000 pairs by normalized premise group, achieving 2,175/3,000 (72.5%). The 4,386,307-parameter model trained for two epochs on the DGX, with 12.16 seconds measured from the first training epoch through evaluation and saving. SNLI’s captions differ materially from the factual prose and closely contrasting claims used here. The archive was 3,501,035 bytes before the separately supplied WASM dependency. Model and dataset licenses apply to their respective inputs. Credits and references for the original passage rewrites appear per source in `controls.sop`. [Google compact BERT models](https://github.com/google-research/bert#pre-trained-models) · [Pinned MIT BERT-Tiny port](https://huggingface.co/prajjwal1/bert-tiny/tree/6f75de8b60a9f8a2fdf7b69cbd86d9e64bcb3837) · [SNLI by Bowman, Angeli, Potts, and Manning, CC BY-SA 4.0](https://nlp.stanford.edu/projects/snli/) · [Pinned SNLI mirror](https://huggingface.co/datasets/stanfordnlp/snli/tree/cdb5c3d5eed6ead6e5a341c8e56e669bb666725b)

The JavaScript reuses the existing WordPiece implementation and MIT ONNX Runtime WASM vendor bundle. The model archive is local research output, regenerated by the following commands. The recorded checksums pin this run, while fresh GPU fitting and export can yield different model bytes and runtimes.

## Reproduce

Run from this directory with the repo’s npm dependencies installed. Python used PyTorch 2.14, Transformers 4.57.6, PyArrow, ONNX 1.17 and ONNX Runtime 1.22. Set `host` to a checkout of nlu-demo at `8f072010702cb685510e8b077152ed4bf8215b3f` with its release assets built or restored.

```sh
lab="$(mktemp -d)"
mkdir "$lab/base"
base="https://huggingface.co/prajjwal1/bert-tiny/resolve/6f75de8b60a9f8a2fdf7b69cbd86d9e64bcb3837"
snli="https://huggingface.co/datasets/stanfordnlp/snli/resolve/cdb5c3d5eed6ead6e5a341c8e56e669bb666725b"
for file in config.json pytorch_model.bin vocab.txt; do
  curl -fL "$base/$file" -o "$lab/base/$file"
done
curl -fL "$snli/plain_text/train-00000-of-00001.parquet" -o "$lab/snli-train.parquet"
python train.py "$lab/base" "$lab/snli-train.parquet" "$lab/checkpoint" --device cuda
python export.py "$lab/checkpoint" "$lab/export"
node pack.mjs "$lab/export" "$lab/entailment.zip"
unzip -p ../passage-qa/dist/passage-qa-assets.zip ort.wasm > "$lab/ort.wasm"
node --test reader.test.mjs
node evaluate.mjs "$lab/entailment.zip" "$lab/ort.wasm" "$host" "$lab/results.json"
node diagnosed.mjs "$lab/entailment.zip" "$lab/ort.wasm"
```

| Reproducibility marker | SHA-256 |
|---|---|
| Authored SOP | `79a82ae237b15a6a5a6206f61687991c86e917551ed13d4b95bd78af8bb2b84a` |
| SNLI train parquet | `ef9a7b25d97390a62aeda7abe26aec8640600f50b818eaeb9107097d60ac6620` |
| Selected SNLI training pairs | `0bd512c7f42ebbd078fbddceb12ca0900c1d38fc027e798ceeedfac3cbccb132` |
| Model ZIP from this run | `03593e4ac0d62bdece78762d572c707a95b7245f48aca2380fdcea47835879d5` |
| Reused ORT WASM | `71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4` |
