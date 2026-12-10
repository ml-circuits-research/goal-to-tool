# Learned selection of a symbolic WikiSQL table plan

The gate stayed closed. A 32-feature ranker can sometimes recover a typed projection or count from a complete rVSS reading, but calibration did not find a threshold with 85% plan precision and at least five proposals. Leave this checkpoint offline.

Actual independent portable rVSS generated the original readings for 960 fit, 240 calibration and 320 dev questions. Every sampled question came from a different table. The model ranks public projections and at most one witnessed typed equality. No dev annotation enters candidate acquisition, scoring, lowering or native execution. The selected proposal is encoded as a new canonical executable query. Local predictions retain separate digests for the original reader circuit and projected circuit. The native table tools verify the execution of that projected query against the immutable table version, including row and column witnesses. This establishes the table operation's result. It does not establish that the ranker selected the user's meaning.

## Held-out symbolic provider evaluation

| Method | Verified table results | Exact answer multiset | Wrong answer multiset | Conditional answer precision | Exact answer yield |
| --- | ---:| ---:| ---:| ---:| ---:|
| Existing exact reader-to-table grounding | 0/320 | 0 | 0 | — | 0% |
| Existing optional schema-value binding | 0/320 | 0 | 0 | — | 0% |
| Calibrated learned proposal | 0/320 | 0 | 0 | — | 0% |
| Ungated learned top proposal, offline shadow | 134/320 | 46 | 88 | 34.33% | 14.38% |

The shadow answers are actual results of the registered inspect, filter and read chain. Eight of its exact answers used a different logical plan from the reference. Of the shadow plans, 38 matched the reference and reached a verified result. Twenty-six verified responses were for queries whose reference operator or conditions were outside the pilot's supported scope. There were zero source provenance failures. This experiment does not measure conversation reachability, deployed accuracy or comparative GPT performance.

The reference SQLite database supplied answers, with text compared case-insensitively and answer values compared as an unordered multiset. The independent dev panel contained 248 projections, 27 counts, 20 MAX, 13 MIN, six SUM and six AVG questions. Those four aggregates are absent from the existing table contracts. It contained 40 strict greater-than and 21 strict less-than filters. The provider has inclusive integer ranges, and the experimental candidate space covers equality only. Ninety-one rows had two or more conditions, which the one-filter study left outside its learned plan space even though the symbolic provider can handle a bounded conjunction.

## Where coverage was lost

- 259/320 tables fit the typed source adapter. Sixty had decimals or other unsupported scalar values and one exceeded a table size bound.
- 198 annotated requests fit the pilot operator and filter family. Of those, 171 also had a representable table. The target was in the proposal pool for 66 of those 171 and ranked first for 57.
- The model produced a candidate pool for 174/320 dev questions. Thirty top proposals failed canonical lowering on multiword text literals and ten more stopped at the native provider before returning a verified result.
- Calibration contained 118 representable in-scope requests, of which 47 had the target available and 38 ranked it first. The gate did not qualify any proposals. No retraining was run after freezing this candidate. Improve candidate evidence and source-compatible lowering before changing score thresholds.

## Reproduction and provenance

Use the [frozen protocol](PROTOCOL.md) and the [original Salesforce release and license](https://github.com/salesforce/WikiSQL/tree/cffb423077756d04c1bac5bcd45167c86903fbcb). The original archive and benchmark text stay local. The digest of the frozen ordered indices and table IDs is e31a521e77b853c08405ecc57826437bf2dc1a4d9f1d07d930d2246e65854d64. The fit checkpoint digest is a1e4a1f001a2ad1b8d0beb283156db1d3bc0889f6336ad47b527aea245ae565c. The 320 frozen dev predictions have digest 0017f9d0f44f034baf33f1a2a38dab79ee97a2ce9c6fa0e2534ad766020157ce. Only the final evaluator consumes the dev SQL and database. Stored local predictions contain proposed field/value bindings and complete native result multisets.

    python3 skills/wikisql-intuition/prepare.py /local/WikiSQL/data /local/work
    node skills/wikisql-intuition/read.mjs /local/work /local/pinned-nlu-demo 5
    node skills/wikisql-intuition/study.mjs /local/WikiSQL/data /local/work fit
    node skills/wikisql-intuition/study.mjs /local/WikiSQL/data /local/work predict
    python3 skills/wikisql-intuition/evaluate.py /local/WikiSQL/data /local/work/predictions.local.json
    node --test skills/wikisql-intuition/index.test.mjs
