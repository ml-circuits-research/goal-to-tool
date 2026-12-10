# Dialogue reference ranker experiment

We will test whether a small supervised ranker can select the correct antecedent among several independently checked, recent observations from one reading source. The model scores observed candidates. It cannot create a name, event, question, source, or answer. A subsequent symbolic verifier must independently check the selected antecedent before any contextual query executes. The experiment has no release integration.

## Data and splits

Generate fresh, unlexicalized dialogue records from original synthetic stories. Each record defines a source ID, distinct question and evidence turns, grammatical construal, entity or event candidates, source-local mention IDs, number agreement, prior role, topical continuity, and answer-slot coverage. Create true links through story ownership first and then add realistic decoys. Do not use CoQA, Natural Questions, SQuAD, CANARD, or previous project diagnostic cases. Candidate positions are randomized and recency is deliberately imperfect.

Separate training, calibration, and held-out panels by independent seeds and disjoint entity vocabularies, story domains, and surface grammar templates. Keep the typed input vocabulary constant. These are annotated structured grammar splits, not evidence that a live parser correctly extracts the same features from unfamiliar syntax. Include recent incompatible distractors, same-type competing candidates, absent witnesses, wrong-source evidence, and a witnessed antecedent with no support for the new question. Include distant true links and controls with a shared literal answer elsewhere.

- Train 4,096 story groups from seed 314159.
- Calibrate on 768 separate story groups from seed 271828.
- Report once on 1,536 held-out story groups from seed 161803.
- Use fixed independent story units, not individual candidate rows, for statistics.
- Freeze a separate small human-authored natural transfer panel before model fitting if practical. Report its actual receipt coverage separately. A caller receiving hand-authored features is a diagnostic and not end-to-end transfer.

## Comparators and outcomes

Compare newest eligible receipt, an equal-weight typed compatibility ranker, a small learned candidate scorer, and that learned scorer without recency. Apply the same deterministic eligible-candidate, prior receipt and current source checks in all arms. Apply explicit ambiguity guards for indistinguishable candidates. Calibrate each arm's score and gap thresholds solely on calibration at up to 2% false acceptance on negative controls, reserving thresholds that only abstain if none meet this budget. Report eligible coverage, rank accuracy before abstention, verified recall on answerable groups, wrong selection, control false acceptance, abstention, and counts of chance shortcuts. Report parameter/serialized size and warmed plain-JavaScript runtime.

In the synthetic experiment, a separate simulated symbolic verifier uses exact typed source links to check each result. Report raw rank outcomes and verifier-rejected cases distinctly. Never use the simulation as live evidence. Failure to outperform deterministic typed checking, or lack of independent live transfer, keeps this research-only. No results justify main deployment without broader paired, teacher-free host evaluation.

The ten independently written stories in `natural-panel.mjs` are sealed before fitting. Run the released host with exactly each supplied passage and its two previous questions. A prior opportunity exists only if the intended antecedent is an exact span, allowing ordinary leading or trailing punctuation, in a real successful verifier receipt with matching source offsets. A live reader's own complete history stands in both arms. This first audit counts opportunities and baseline outcomes. The experimental ranker needs verified role features and an independent verifier for end-to-end transfer. In their absence, report that dependency rather than supplying gold features to the scoring loop.
