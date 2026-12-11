# Schema-conditioned intuition opportunity

The study is offline and uses the [pinned Wikidata property vocabulary](../../docs/knowledge/wikidata-property.md). It measures whether a generative shortlist contains a checkable property-binding hypothesis, and whether the available plan features distinguish the hypothesis from the other branches. These are metadata results. No model was fitted, no public question panel was used, and no runtime changed.

## Data and lexical baseline

All 14,127 source property identities form 12,290 components under directly recorded inverse and subproperty links plus exact normalized label or alias overlap. Train contains 10,380 properties, calibration 1,281 and held-out 2,466. The largest component has 1,405 properties and belongs to train. The study uses 720 train, 240 calibration and 360 held-out formulations. Each property is selected at most once across the formulations. These correspond to 612, 237 and 356 distinct components. The dataset stores anonymous groups, expected schema role, a datatype-presence bit, 11 numeric features and source-verification status. It has no property IDs, provider IDs, raw queries or text metadata in training rows.

The full-index condition uses the published lexical index with its source terms. The masked baseline removes the selected exact wording and, for a fragment, its originating description before the posting cutoff, token statistics and scoring. The source verifier can subsequently read the original independent metadata. A description fragment omits terms by fixed position. It is a separate deterministic deformation, not a human or model paraphrase.

| Held-out formulation | Full top 1 / 12 | Masked top 1 / 5 / 12 |
|---|---:|---:|
| Label, 90 | 90 / 90 | 10 / 21 / 27 |
| Alias, 90 | 89 / 89 | 39 / 57 / 58 |
| Description, 90 | 55 / 80 | 26 / 47 / 52 |
| Description fragment, 90 | 24 / 51 | 29 / 51 / 60 |
| Total, 360 | 258 / 310 | 104 / 176 / 197 |

These counts recover the originating property ID. The two retrieval policies use different lexical indexes and posting logic, so the difference is not a causal estimate of the exact mask alone. In particular, the masked offline selector can do better than the published index on altered descriptions. Six masked held-out tasks produced no candidates. The posting and output caps were reached on 343 held-out tasks. A bounded miss does not imply no candidate exists in the source.

The released experiment artifact contains 15,405 anonymous pairs. Held-out records contribute 197 source-attested pairs, 344 explicit datatype conflicts and 3,635 unknown pairs. Train contributes 425, 887 and 7,056 respectively, and calibration contributes 152, 241 and 2,468. Typing is an explicit source-derived criterion on 187 of the held-out tasks. An unavailable type or unmatched term is unknown. Only a single established incompatible datatype counts as a conflict.

## Checked first-action oracle

We selected 48 masked held-out tasks by a separate hash, 12 per formulation. The existing planner enumerated same-cost read alternatives under an inert structural scorer. This deliberately exposes ties and is separate from ordinary planner time and policy. A branch's source proof was replayed with only that eligible adapter executable and the same native goal and scope. Each successful branch had to produce an actual observed metadata-binding fact. Unknown branches executed without supplying that fact.

| Measure | Result |
|---|---:|
| Shortlisted branches | 552 |
| Planner-eligible branches | 542 |
| Datatype conflicts excluded by native prerequisites | 10 |
| Independently source-attested executions | 21 |
| Eligible executions with no matching source proof | 521 |
| Same-cost native first action verified | 1 / 48 |
| Lexical first eligible action verified | 13 / 48 |
| Verified among the first five lexical eligible actions | 20 / 48 |
| Any verified eligible action in the bounded pool | 21 / 48 |

All 21 groups containing both backed and unknown branches tied on the current six plan features. In each of those 21 groups at least one backed branch had an anonymous metadata feature vector distinct from the unknown vectors. That establishes a necessary separability condition, not a learned decision boundary. The controlled closed datatype conflict and unsupported event-time role failed before any read. Removing actual source evidence left one eligible action unknown. Supplying the already established fact solved without a call.

The 163/360 masked held-out tasks without the originating property in the 12-candidate pool bound the value of reranking. Among admitted native branches there is measurable first-action headroom beyond the lexical baseline, but the remaining 521 unknown outcomes are not negatives for a calibrated classifier. Before fitting, the next controlled comparison should use independent source-backed role or datatype constraints with genuine verified contradictions, or a positive/unlabeled ranking objective reported as such. Existing graph composition carries entity identities, while event time, durations and other literal outputs require registered typed-value effects. A missing compatible effect cannot be fixed by increasing the ranker's size.

## Reproduce

Use the checked property SQLite file. The commands use Node SQLite, run on CPU and do not open a model server.

```sh
node skills/schema-intuition-study/dataset.mjs /path/to/properties.sqlite /tmp/schema-intuition-v1-data.json
node skills/schema-intuition-study/audit.mjs /path/to/properties.sqlite /tmp/schema-intuition-v1-audit.json
node --test skills/schema-intuition-study/masking.test.mjs
```

The existing plan ranker uses six structural counts. The existing small intuition models were trained for proof relevance. Offline WordNet source materials and local MiniLM checkpoints are available for later experiments, but neither was used to create labels here. WordNet could propose unseen formulations and MiniLM could score candidate descriptions if a separate fit is authorized. The established [provider-free Ploinky Worker workflow](../sop-train-intuition/references/pworker-v3.md) can record bounded CPU generation and evaluation, without accessing any existing proxy configuration, account or keys. A future model still needs separate checks against actual native branches and an untouched test family split.
