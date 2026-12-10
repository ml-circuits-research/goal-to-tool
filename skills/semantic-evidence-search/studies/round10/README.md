# Native corroboration in complete conversations

Fifteen previously reserved CoQA conversations from the demo's round 10 contain 257 turns. Each arm ran the ordinary automatic reader in Node with the same source and tool budgets and carried its own previous replies. The experimental arm could submit a second abstract read intent after an unresolved nonpolar question. Its native dependencies ranked sentences, asked the packaged span reader to corroborate an absolute range in two different windows, and checked the range against the selected source. It displayed the result as a suggestion and stored its epistemic status as a candidate. The next turn received only genuine verified ranges as retrieval receipts. Each immutable passage was formalized with the frozen rVSS reader before the timed comparison. The per-turn times below exclude that preprocessing.

Both arms used demo host `d2cb9b8` and toolkit `97fb050` from the local integration trial. Their merged equivalents are demo `2c093c3` and toolkit `7a883e0`. The inputs were the 257 original questions in round 10 of the checked-in CoQA manifest. Baseline predictions were frozen at SHA-256 `a09b5cab5d89ce36b4c575b90a6b07330ff9726aaaa1150885dff789d48df55c`; the experimental arm at `1a4fc4f64ff60ca20f875e749471c49fa62c88a95a933e2ab993c5f0ee42371b`. No model was fitted on this panel.

| Measure | Ordinary workspace | With corroboration |
| --- | ---: | ---: |
| Official whole-reply exact match | 18.29 | 18.29 |
| Official whole-reply token F1 | 22.12 | 22.26 |
| Acceptable replies, local judge | 57 | 63 |
| Useful partial | 2 | 2 |
| Plausible wrong | 6 | 7 |
| Obviously wrong | 1 | 1 |
| Unanswered | 191 | 184 |
| Uncertain | 0 | 0 |
| Measured Node turn p50 / p95 during parallel evaluation | 525 / 1,420 ms | 582 / 1,545 ms |

Seven visible replies changed. Review using the passage and preceding questions accepted five: the organizers of a celebration, a city's diverse economy, employment, population and the identity of a captured suspect. The candidate confused a person being greeted with the speaker and returned a food when the question asked about an action in a later event. Both errors passed agreement of span offsets in two windows. A matching citation authenticates text but cannot by itself verify the intended participant or event. All seven replaced previously unanswered turns. One unchanged reply received a different label in the two grading runs, so the whole-panel acceptable difference exceeds the five clearly attributable gains.

The independent Qwen judge used eight local batches per arm, each containing complete passages and conversations. All eight batches on both arms accepted a unit-conversion paraphrase and identified a wrong entity and a wrong answer type in the calibration controls. The experimental arm had 15 acceptable alternatives beyond normalized exact aliases. The official metric scored the entire visible reply, including the qualification around candidate answers. The earlier round 9 result was a shadow substitution using fixed baseline history. The round 10 result measures the complete optional path with its real output format. Their deltas should be interpreted separately.

## Source ranking and polarity

On round 9, the source-ranking control found the sentence with greatest overlap with the annotator's rationale in the first three for 148 of 265 turns with valid offsets. Adding semantic roles and an earlier verified source receipt raised that to 168. The first choice improved from 98 to 114. An independently fitted QuAC ranker did not beat the strongest lexical baseline on its fresh 675-answerable-turn QuAC panel. Its learned adjustments remain experimental.

A separate fixed polarity control scored the top three candidate sentences and their neighborhoods using the same independent QuAC/BoolQ checkpoint in both rounds. It required confidence of at least 0.90 in both views, rejected confident opposing evidence, and checked for a prediction from empty evidence. Six additional labels agreed with a reference on round 9 and one did so on round 10. Some citations required wider context and one of the round 9 predictions omitted a conditional. These were shadow decisions. The default workspace still requires independent verification to make a polarity assertion.
