# General NLI for supplied-passage polar questions

This optional research reader replaces the caption-trained classifier from
[the first experiment](../polar-entailment/README.md) with DeBERTa-v3-xsmall
fine-tuned on two general entailment corpora. It reuses the first reader's
question inversion, literal source-window ranking, scoped pronoun context
and evidence offsets. No classic QA data was accessed.

Three inference modes test one or three ranked windows. The third mode
evaluates each window against the claim and the clausal negation of the
claim. An answer needs evidence for its polarity and evidence against the
other polarity in the same window. For a positive answer, take the minimum
of claim entailment and negated-claim contradiction. For a negative answer,
take the minimum of claim contradiction and negated-claim entailment.
The larger neutral score competes with both. The reader vetoes a sufficiently
strong opposing window, and its unqualified default cutoff abstains.

## Scope and evidence

[The protocol](PROTOCOL.md) sets the frozen transfer conditions. The 84
previously studied items only serve as development. A fresh panel of 72
authored turns spans 12 original source passages and 10 topical groups,
with passage-specific attribution. The questions vary predicate polarity,
attribution, comparison class, quantification and temporal order. Each
passage has its own ordered session. Questions came from authored probes
rather than a probabilistic sample of real user requests. Topic overlap
within the test is reported as grouped, and multiple probes from a given
passage are correlated. The natural panel contains real unknowns; controlled
scope and opposition are also exercised in code tests.

A correct citation requires the expected polarity, an exact same-source
UTF-16 span, and the exact reference evidence inside that span. Independent
evaluation scores also report correct decisions, per-polarity recall and
false assertions. The strict oracle-input diagnostic is separate from runtime:
give DeBERTa the exact evidence and correctly worded proposition to locate
whether the errors originate in the classifier or before it.

## Results

The stronger classifier substantially improved evidence-supported polarity
decisions, but the preregistered transfer gate failed. The selected
dual-polarity configuration at 0.60 scored 60/60 cited answers in the
84 previously inspected development turns, including 40/42 positives and
20/21 negatives. It lost most of its negative recall on the fresh
panel. A lower-cost one-window diagnostic recovered more negatives, but
its citation precision fell short of the required 95%.

| Fresh panel method | Correct decisions / 72 | Exact cited / emitted | Yes recall | No recall | False assertions / 12 unknown | Warm p50 / p95 |
|---|---:|---:|---:|---:|---:|---:|
| Exact lexical | 13 | 1 / 1 | 1 / 29 | 0 / 31 | 0 | 0.08 / 0.09 ms |
| BERT-Tiny v1, fail-closed | 12 | 0 / 0 | 0 / 29 | 0 / 31 | 0 | 0.05 / 0.06 ms |
| BERT-Tiny v1 diagnostic, 0.60 | 31 | 19 / 34 | 19 / 29 | 0 / 31 | 0 | 3.57 / 6.00 ms |
| DeBERTa, selected dual polarity, 0.60 | 51 | 38 / 40 | 27 / 29 | 11 / 31 | 0 | 351 / 788 ms |
| DeBERTa, one-window diagnostic, 0.70 | 61 | 48 / 53 | 26 / 29 | 22 / 31 | 0 | 41 / 108 ms |
| DeBERTa, three-window diagnostic, 0.60 | 58 | 45 / 52 | 25 / 29 | 20 / 31 | 1 | 159 / 195 ms |

Correct decisions count each true yes, true no and explicit abstention on
unknown. Recall requires the supporting citation as well. Selection of the
three diagnostic modes and thresholds used development outcomes exclusively.
The selected row reached 95% cited precision, 38 supported answers and
no false unknowns. It missed the 65% negative-recall requirement
(35.5%) and 250 ms warm p95 constraint. Its 66 MiB archive met the weight
ceiling in isolation. A subsequent [diagnostic CoQA shadow replay](COQA-SHADOW.md) added four correct positive answers and no negative answers. The experimental reader remains outside the host.

With the author's exact proposition and exact support injected into the
evaluator only, DeBERTa recognized 28/29 positive and 26/31 negative
examples. The caption-trained v1 recognized 26/29 positives and 0/31
negatives; it called 20 of those negatives entailed and 11 neutral.
The new encoder fixes much of the first model's genuine contradiction
failure. The remaining gap to end-to-end performance includes the
opposed-evidence filter, evidence selection, and malformed or unsupported
inversions. The selected reader attempted a conversion on 69/72 and
matched 58/72 under a rough text-normalized reference comparison. The
gold evidence was in a candidate window on 58/60 answerable turns.

The opposed mode supported all six explicit-negation probes, but only
five of 13 chronological probes. For example, it abstained when asked
whether the Articles took effect before their adoption, even with both
dates available in one candidate. It incorrectly affirmed that state
delegates could be replaced by a different state while citing a passage
which described replacement by their appointing state. Another answer
correctly rejected identical seed-release mechanisms but cited only the
second part of the two-sentence author reference, causing a strict
citation miss. Thus the precision estimate includes meaningful polarity
errors and exact evidence-boundary misses.

## Reproduce

The pinned Apache-2.0 DeBERTa cross-encoder was trained by its authors on
SNLI and MultiNLI. This experiment used the Xenova browser conversion, the
existing MIT ONNX Runtime WASM vendor, and Apache-2.0 Tokenizers.js 0.2.0.
The model and tokenizer package are fetched separately. No weights or data
from the checkpoint providers are published here. [Original model card](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall/tree/a150876415327c80daeff35ca6f68f5ed8cf5c24) · [Pinned ONNX conversion](https://huggingface.co/Xenova/nli-deberta-v3-xsmall/tree/2a4f614a701367a02d51389039afc998faeda637) · [Tokenizer package](https://github.com/huggingface/tokenizers.js) · [SNLI](https://nlp.stanford.edu/projects/snli/) · [MultiNLI](https://cims.nyu.edu/~sbowman/multinli/)

Run from this directory with the repo npm dependencies installed. Follow
the first experiment to obtain its comparison archive and shared WASM.
Use those paths for `first_model` and `shared_wasm`.

```sh
lab="$(mktemp -d)"
mkdir "$lab/model"
mirror="https://huggingface.co/Xenova/nli-deberta-v3-xsmall/resolve/2a4f614a701367a02d51389039afc998faeda637"
curl -fL "$mirror/onnx/model_quantized.onnx" -o "$lab/model/model.onnx"
curl -fL "$mirror/tokenizer.json" -o "$lab/model/tokenizer.json"
npm install --prefix "$lab/tokenizer" @huggingface/tokenizers@0.2.0
tokenizer="$lab/tokenizer/node_modules/@huggingface/tokenizers/dist/tokenizers.mjs"
node pack.mjs "$lab/model" "$lab/assets.zip"
node --test reader.test.mjs
node evaluate.mjs "$lab/assets.zip" "$first_model" "$shared_wasm" "$tokenizer" "$lab/results.json"
```

| Reproducibility marker | SHA-256 |
|---|---|
| Frozen test SOP | `f6328a87f2f1c8b8185e143f15ae3a39a30a30dd1b079b1ea1bcad1762959f1e` |
| Prior natural SOP used for development | `79a82ae237b15a6a5a6206f61687991c86e917551ed13d4b95bd78af8bb2b84a` |
| Packed ONNX and tokenizer ZIP | `1ca4ce6b8ad28cbecfc70daf494672866de71a3dce31fe54331e23368934a965` |
| ORT WASM | `71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4` |

The archive is 68,607,062 bytes and the shared WASM is 11,210,254 bytes.
The standalone bundled runtime plus Tokenizers.js is about 205 KiB before
compression. Chromium 154 opened the local ZIP and WASM and inferred three
illustrative cases. Cold local file fetch and initialization took 4.28 s in
Chromium. Node initialization took 3.34 s excluding reading the assets,
and the browser and Node agreed on all three classes and all probabilities
within 2e-18. This is a browser compatibility smoke; the cohort timings
use single-threaded WASM in Node while other workspace runs were active.
