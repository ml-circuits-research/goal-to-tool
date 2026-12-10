# CANARD named antecedent selection

The frozen scorer is a portable 15-feature logistic model with a 592-byte JavaScript checkpoint. It ranks caller-supplied antecedent IDs using recency, exact name and title overlap, prior turn question form and lexical overlap. In the experimental API, only recent same-source candidates marked verified by the caller can be ranked. A rank is a hypothesis. It does not provide the independent source or semantic-role evidence needed to resolve a conversation identity.

The first training-only experiment used whole-rewrite name co-occurrence as a weak label. Its scorer and the simple title heuristic tied at 576 of 664 raw calibration matches. Local pronoun-slot alignment then reduced spurious labels from names introduced elsewhere in a rewrite and was frozen before evaluation at commit 289c3c5. The 5,111 training and 1,214 calibration follow-ups were article-disjoint from the official test split. The split-level source is CANARD's CC BY-SA 4.0 archived release. Earlier human answers serve as candidate proxies in this study. This setup provides no estimate of how often the released tools actually produce the required observations. [Original release and attribution](https://qanta-org.github.io/research/projects/canard.html) · [Archived dataset](https://doi.org/10.13016/zcop-ns5d)

## Held-out acquisition and ranking

The official test has 5,571 rows. Of 1,156 eligible explicit single-pronoun follow-ups, 1,098 produced a name candidate pool. The reference rewrite supplied a uniquely aligned named candidate on 247. Another 685 had an aligned replacement without an exact named candidate. The remaining 224 lacked a unique aligned replacement under the frozen rule. These counts separate candidate availability and label coverage from ranking accuracy.

| Scorer | Raw correct of 247 covered | Raw correct of 231 with competition | Correct at frozen gate | Proposals among 1,156 |
| --- | ---: | ---: | ---: | ---: |
| Recent candidate | 80 | 64 | 0 | 0 |
| Prefer the article title | 204 | 188 | 0 | 0 |
| Untrained lexical overlap and recency | 78 | 62 | 0 | 0 |
| Learned scorer | 216 | 200 | 1 | 2 |

The calibrated gate used score 0.70 and a strictly positive top-two margin. One of two test proposals passed the alignment certificate. Manual inspection found the other also named the antecedent in the human rewrite, where the question-final pronoun prevented the alignment rule from certifying it. There were no proposals in the 685 aligned-but-unavailable cases. The tiny number of proposals prevents a meaningful precision estimate.

There were 31 raw learned mismatches relative to the aligned label, including 24 with a top-two margin under 0.10. Three of the twelve highest-confidence mismatches were full-name versus surname aliases apparently referring to the same person. The remaining nine included substitutions of the article's named person for a work or organization discussed in the dialogue, a band for an individual member, and a competitor for the participant named by the rewrite. These errors point to missing type, role and alias evidence in the input, even when the correct name is present.

The study supports a small raw ranking gain under human-history proxies and almost no usable proposals. It fails the gate for a host experiment. There were no live answer changes or CoQA runs.

## Reproduction

Use the local original release with train JSON SHA-256 5877563d4258cf40d660cf2ff65935bf1d15573c7cd98e717ca86a0a6d457ed5 and test JSON SHA-256 7b01df7301734d7e76a14970965f0bf71b68f91d2ffd90eed16fef83bbd6a11f. [Study protocol](PROTOCOL.md)

    node --test skills/antecedent-intuition/index.test.mjs
    node skills/antecedent-intuition/study.mjs /local/CANARD_Release /local/output fit
    node skills/antecedent-intuition/study.mjs /local/CANARD_Release /local/output evaluate

Keep the output directory local because the error file includes dialogue IDs and candidate names. The numeric checkpoint is in weights.mjs.
