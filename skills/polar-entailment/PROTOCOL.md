# Independent polar entailment experiment

The optional reader tests English affirmative polar questions about one
selected document. Convert the question into a truth-valued proposition,
rank literal source windows, score three-way inference, and abstain when
conversion, evidence, confidence or consistency fails. Evidence provenance
is an exact UTF-16 window in the active source. A learned entailment judgment
does not certify truth or a formal proof.

## Training

Use only the MIT Hugging Face port of Google's pretrained BERT-Tiny
at revision `6f75de8b60a9f8a2fdf7b69cbd86d9e64bcb3837` and the licensed
Stanford SNLI training partition at HF mirror revision
`cdb5c3d5eed6ead6e5a341c8e56e669bb666725b`. BERT-Tiny supplies a
masked-language encoder; initialize a new three-way classification head.
Use at most 72,000 balanced, hash-selected clean NLI pairs with premise
groups separated from a 3,000-pair SNLI train-only diagnostic. Freeze two
training epochs, sequence length 112, learning rate 5e-5 and RNG seed
79151. Export int8 ONNX for the existing portable WASM runtime. SNLI
premises are captions rather than long-form factual passages.
[Base checkpoint](https://huggingface.co/prajjwal1/bert-tiny),
[SNLI authors and CC BY-SA 4.0 terms](https://nlp.stanford.edu/projects/snli/).

Do not use CoQA, NQ, SQuAD, or other QA archives, their questions,
training splits, labels, prior failure records, or results for model
selection, question conversion, scorer development or calibration.

## Independent natural evaluation

Freeze source groups, English questions, target propositions, expected
polarity and credited exact evidence before scoring. The documents are
original long-form prose adapted from public-domain agency sources.
Use separate source/topic groups for calibration and the untouched test.
Include both true and false questions with lexical overlap and plausible
contradictory edits, unresolved temporal/role claims, multi-clause evidence,
changed antecedents, and hard unrelated distractors. Explicitly identify
follow-ups and score the reader with actual earlier outcomes.

Check proposition conversion independently against evaluator-authored
references. Rank one/two sentence source windows with query overlap, an
anchor and a bounded candidate budget. Compare overlap ranking with its
entailment rerank and verify actual source offsets and evidence on every
emission. Compare with the previous optional lexical and learned polar
pilot, and the genuine released Node workbench using its own natural
responses. Do not feed any benchmark gold responses back to a reader.
Report counts, accuracy, precision, recall, abstention and errors by
label, including prototype zero-coverage cases and actual host failures.

Choose a confidence cutoff on the separate natural calibration split
from {.60, .70, .80, .85, .9, .95, .98}, with fixed 0.18 winner
margin and opposite-polarity veto on competing evidence. Prefer at
least 95% exact-evidence precision among emissions, then maximize
correct decisions including unknown. If no setting meets the gate, use
a fail-closed cutoff and report diagnostic throughput and development
results.

## Transfer gate

Open no classic QA dataset for this experiment unless the untouched
natural long-form test has at least 40 cited emissions, at least 95%
exact-evidence precision, at least 70% answerable coverage, no more
than one false emission on unknown/conflict cases, and a gain of at
least ten percentage points in correct polar turns over the best of
the lexical, old pilot and live-host comparators. Additionally require
median warm local inference at or below 100 ms with a bounded candidate
window and a browser classifier archive below 8 MiB excluding the existing
shared WASM runtime. These are experimental criteria conditional on the
sample. Failure means retaining an optional research component with no
host integration and no classic-data access.
