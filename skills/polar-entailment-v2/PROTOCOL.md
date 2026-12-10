# Preregistered stronger polar entailment experiment

Evaluate a compact general-text cross-encoder against the previous
caption-trained BERT-Tiny and exact lexical evidence. Use the previously
assessed 84 in-house turns as development, never an untouched test. The
new untouched panel is authorized prose authored from referenced public
sources, grouped by article and underlying topic. No CoQA, SQuAD, NQ,
other QA archives, or historic benchmark errors are training inputs.
Use no fresh panel results to choose weights, conversion, ranks, cutoffs,
or verifier rules.

The first candidate is the Apache-2.0
[cross-encoder/nli-deberta-v3-xsmall](https://huggingface.co/cross-encoder/nli-deberta-v3-xsmall/tree/a150876415327c80daeff35ca6f68f5ed8cf5c24),
trained by its authors on MultiNLI and SNLI, with the
[pinned Xenova int8 ONNX conversion](https://huggingface.co/Xenova/nli-deberta-v3-xsmall/tree/2a4f614a701367a02d51389039afc998faeda637).
Optional independent contrastive training or distillation is allowed only
before the fresh evaluation. If tested, freeze lineage, data generation,
task balancing and both model variants before opening fresh outcomes.

Group the fresh evaluation by subject matter and include temporal order,
attribution/agent reversals, exclusive scope, numerical alternatives,
explicit negatives, partially known claims, and distractors. Embed the
reference evidence verbatim in authored prose. Each turn has one gold
polarity or unknown and a reference declarative hypothesis. Require
a cited answer to match the polarity and contain the exact annotated
evidence as a literal UTF-16 substring of the active passage. Report
conversion accuracy, retrieval availability, calibrated coverage,
precision, per-polarity counts, false assertions and abstention. A
diagnostic with expected claim and evidence measures classifier transfer
without retrieval or question conversion. Keep that diagnostic out of the
actual answer path.

Compare previous lexical and caption-trained models, the new model with
one versus up to three evidence windows, and an asymmetric negative-veto
variant using the same model and data. With the latter, require the other
side of the polarity pair to be inconsistent with the same evidence
before emitting. Any field variant uses only development results to set
threshold (.60, .70, .80, .85, .90, .95 or .98) and variant. Development
selection maximizes cited recall after minimum 95% precision and at least
4 correct citations of each polarity; otherwise use abstention for the
qualified row and report the top diagnostic candidate by polarity
coverage. Use fixed winner margin 0.18 and abstain if a retained opposing
window has a confident prediction above .55. Log agreement and error
counts by natural category.

Before a separate prospective shadow study require at least 36 cited
answers on the fresh panel, 95% exact-evidence precision, 65% recall in
each polarity, and at most one false assertion on unknown. Scope
conflicts count as unknown. Report cold weights transferred, WASM bytes,
cold session load, warm p50/p95 and browser smoke. An 80 MiB cap on
weights and 250 ms p95 local warm CPU is sufficient only for an optional
local model with disclosed cost. A smaller derivative must pass the same
accuracy gate if considered. No production integration.
