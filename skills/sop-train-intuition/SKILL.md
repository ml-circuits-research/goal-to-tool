---
name: sop-train-intuition
description: Prepare verified relevance datasets, train and evaluate the small CPU intuition-relevance model for the SOP symbolic ReAct library, and manage evidence-based promotion and rollback. Use when a coding agent must improve premise selection, adapt a new reasoning domain, import external retrieval or proof data, collect conversation feedback, diagnose ranking failures, or retrain an intuition model offline.
---

# Train SOP intuition from verified experience

Keep relevance selection separate from truth verification. Improve a measured retrieval or ranking bottleneck, retain unknown labels, and promote a model only on a frozen representative validation set. Use SOP for public datasets, manifests, models and reports. Put project documentation under `docs/`.

## Locate the project and inspect the evidence

Find the project by `lib/intuition/index.mjs`, `scripts/intuition-train.mjs` and `docs/intuition/README.md`; do not assume a fixed checkout path. Read the current project's `AGENTS.md`, intuition README, architecture, training and collection documents before changing the feature or data contracts. Use `rg` to find the real exported APIs and existing adapters.

Read the reusable workflow included below for commands, API contracts, source mapping and promotion checks. Use the project's `docs/intuition/sources.md` for primary research and external corpus plans. Confirm exact source releases and licenses before new ingestion.

Inspect a failed or expensive episode. Record the semantic goal, available tool semantics, retrieval query, bounded candidate pool, budget, selected candidates, verifier result and eventual support when known. Classify the bottleneck:

- Missing semantic knowledge or tool: add a tested adapter/rule/tool with the SOP knowledge workflow.
- Relevant premise absent from the retrieved pool: improve index queries or bounded expansion first.
- Relevant premise present but excluded by ranking: add a verified ranking episode.
- Premises sufficient but solver budget exhausted: improve search/progressive control and measure separately.
- Ambiguous goal: preserve candidate interpretations and ask the documented CNL question.

Do not train ranking to conceal a wrong semantic conversion or an unsound verifier.

## Prepare domain semantics and data

Define an explicit source-to-canonical mapping for concepts, roles, identities, polarity, units, time, provenance and quantifier scope. Store external URLs in source manifests. Preserve distinct assertions unless an explicit equivalence rule justifies merging them.

Keep v1's verified domain scope clear: finite positive Horn deduction, nonnegative paths and nonnegative difference-bound chains. The ranker can score other structured records, but that alone does not establish useful learned semantics or valid proof checking for them. Add a domain verifier and tests before claiming a new domain works. Do not flatten Lean formulas or arbitrary tool semantics into Horn atoms without a semantics-preserving adapter.

Generate positives from an independently replayed proof or checked execution. Construct hard candidates using the same retrieval path as the application. Distinguish three states: verified support, explicitly justified negative/unused-in-this-proof supervision, and unknown. Leave unselected candidates unknown. Never use an LLM-generated answer, a model score, a timeout or absence from top-k as the verifier.

Record a versioned SOP source manifest, conversion version, artifact hash, license and label basis. Check source terms in the primary release. Keep code-license and dataset-license decisions separate. Do not claim external data were ingested if only their import was designed.

Group near duplicates, all turns of a conversation, related proof modules and generated variants before splitting. Keep a persistent `intuition.group` registry. Freeze the test set before experimentation. Test features for candidate-ID, label, split, proof and solution leakage; rename entities to expose accidental memorization. Mine hard negatives only within permitted data partitions.

For a local Ploinky Worker run of the frozen v3 experiment, use the [offline workflow reference](references/pworker-v3.md). It runs the repository’s existing generator, trainer, and evaluator in an isolated loopback proxy.

## Collect and prepare offline

Use the actual collector methods `begin`, `select`, `resolve`, `exportText` and the preparation API; inspect their contracts in the project. Configure a trusted synchronous `verifySupport` callback for a new domain. Only its verified support and checked negatives may become labels. Keep group identity stable across rotated logs and corrections.

Bound candidate pools and event counts, export and rotate logs, and limit raw input field sizes in the adapter. Treat collection snapshots as application data, not signed proof of fact authenticity. Reverify labels after corrections or source updates. Exclude unlabelled candidates from the loss.

Use `intuition-prepare.mjs` with frozen groups. If the prepared data have no negatives or no representative validation, add justified examples and groups. Do not fabricate labels to make training run. The delivered collection example intentionally has 12 positives, 44 unknowns and `readyForBinaryTraining=false`.

## Fit, evaluate and report

Train offline into a new versioned directory. Reuse the exact feature encoder for fit and inference. Keep CPU runtime free of training dependencies; Python/NumPy is offline only. Keep old model artifacts and group registries.

Evaluate random, lexical, structural and trained linear baselines using the same bounded candidate pools and budgets. Give the structural baseline the same graph-distance information as the MLP. Report candidate recall before reranking, recall/precision@k, full proof-support coverage, verified solved fraction, negative cases, latency and operation counts. Do not call fewer operations a speedup if success also dropped.

Use validation to select checkpoints and policies. Keep the test frozen and record every test exposure. Use additional seeds and independent application data before making broad generalization claims. Stop changing a model based on its held-out test results; design a new frozen evaluation for later iteration.

Preserve the honest v1 result: the 817-parameter MLP and trained linear model tie on the delivered test aggregates; the linear model is better at validation budget 12; a structural four-hop selector wins that validation. The measured gate rejects MLP promotion. The MLP receives engineered symbolic graph features and does not learn graph semantics from raw language.

## Promote and extend

Compare candidate and incumbent on the same representative validation set, model budget and retrieval policy. Keep hard constraints and proof validation outside the model. Require sufficient groups, no recall/proof-coverage regression, no invalid accepted proof, and application-specific latency/memory limits. Store the decision as SOP.

Use `createModelRegistry` only after a matching accepted decision. Preserve the previous active model and verify rollback. Keep the model fixed during an episode. Do not silently deploy a model, start background self-training or send private conversation data to external services beyond the user's authorization.

If a coding agent adds a tool, deliver its canonical description, implementation, output formalization, semantic preconditions/effects, verifier and positive/negative tests. Then collect relevance examples about its premises or search guidance. Keep tool synthesis and ranker training as separate reviewed changes.

Finish with concrete artifacts and measured findings: source manifests, dataset/groups, training digest, model/version, evaluation, promotion decision, reproducible commands and remaining unsupported domains. Include all explanations in the project's `docs/` and use the user's requested packaging conventions.


---

# Executable workflow and adapter contracts

## Reproduce the delivered v1

Run from the library root:

```sh
node scripts/intuition-train.mjs
node scripts/intuition-evaluate.mjs
node scripts/intuition-collect-demo.mjs
node scripts/intuition-prepare.mjs data/intuition/prepared-demo data/intuition/collection-demo/events.sop --groups models/intuition-relevance/groups.sop
node --test tests/v7-intuition.test.mjs
```

Training needs Python and NumPy. Runtime inference uses the JavaScript module without external dependencies. The default commands regenerate the synthetic v1 artifacts; use new paths/version arguments when extending a retained release.

For a verified new finite-domain corpus:

```sh
node scripts/intuition-train.mjs data/intuition/retraining/episodes.sop models/intuition-relevance-v2 v2
node scripts/intuition-evaluate.mjs data/intuition/retraining/episodes.sop models/intuition-relevance-v2 v2
```

The trainer requires positive and negative labels in train and validation and rechecks positive support before writing artifacts. A custom run writes its generated data schema to `MODEL_DIRECTORY/data-schema.sop`; the model schema, groups, weights and reports also stay under `MODEL_DIRECTORY`. It does not rewrite the input dataset or the shipped `data/intuition/schema.sop`. Only the no-argument default run regenerates the distributed v1 locations. The evaluator requires nonempty validation and test. A custom logic needs its own checker integrated before using these finite-domain scripts. The stock evaluation gate compares the new MLP with the new linear baseline, not automatically with a separately deployed incumbent.

## Native APIs at `lib/intuition/index.mjs`

| API | Required meaning |
|---|---|
| `loadModel(sopText)` | Validate architecture and load SOP numeric weights. |
| `rankCandidates` | Supply `goal`, `candidates`, `model`, `limit`; return selected candidate/score/rank entries, `complete=false` and bounded-pool scope. |
| `encodePool` | Compute one feature matrix over a bounded pool; labels and IDs are not features. |
| `createEpisodeCollector` | Configure session identity and a trusted synchronous support verifier; use begin/select/resolve/exportText. |
| `prepareTrainingEpisodes` | Reverify stored labels; preserve frozen conversation/problem groups; exclude unknowns. |
| `evaluateDataset` | Compare selectors on the same verified episodes, including linear and neural model arguments. |
| `evaluatePromotion` | Check supplied incumbent/candidate validation metrics for sufficient samples, recall, proof coverage and false accepts. |
| `createModelRegistry` | Activate only a matching accepted model decision; retain previous model and rollback history. |

The native goal has `concept`, `target`, optional `start`, `known`, `maxCost`, `entities`, `requestedConcept`. A candidate has `id`, `concept` and `roles`, optionally `source`. Read `features.mjs` to see the supported semantics; do not infer them from field names alone. `assertion(atom)`, `rule(head, body)`, `edge(from, to, cost)` and `bound(from, to, offset)` are the tested candidate forms.

The collector verifier receives `(episode, supportIds, negativeIds)` and returns `solved`, `complete`, `support`, optionally `verifiedNegatives`. Do not trust a caller-supplied verifier name as evidence. A passed synchronous function is the trust boundary; malformed or untrusted callbacks invalidate the data process.

## SOP data and provenance

Use `data/intuition/schema.sop` and the serializer rather than inventing undeclared fields. A minimal checked proof episode has this shape:

```sop
@p intuition.problem name="example" group="conversation_a" split="train" family="horn-chain" seed=1 concept="prove" target="c" known="a"
@a intuition.candidate problem=$p name="a_fact" concept="assertion" atom="a" polarity="positive"
@r intuition.candidate problem=$p name="a_to_c" concept="rule" head="c" body="a" polarity="positive"
@la intuition.label problem=$p candidate=$a relevance=1 basis="verified-proof-support" verifier="finite-positive-horn-v1"
@lr intuition.label problem=$p candidate=$r relevance=1 basis="verified-proof-support" verifier="finite-positive-horn-v1"
```

Keep source manifests separate from frequent facts. `intuition.source` requires name, version, origin, license, artifact, checksum, transform, verification and status. `data/intuition/sources.sop` is the actual synthetic manifest; `docs/intuition/sources.md` contains an explicitly proposed LeanDojo manifest. Compute a real artifact hash after import and retain the source release and conversion version.

| Source type | Canonical mapping | Label/checker required |
|---|---|---|
| Ground finite Horn | Each atom gets a stable identity; a rule has head plus all body atom identities. | Replay finite Horn closure and record actual premise support. |
| Nonnegative graph | Preserve directed endpoints, costs/units and goal bound. | Replay path verification and check cost. |
| Lean/Mizar | Preserve formal AST, scope, accessible premises and library version. | External formal checker; do not pretend a flat string is a Horn proof. |
| Retrieval corpus | Keep query, document, source and original relevance judgment. | Retrieval evaluation; do not treat relevance labels as logical proof. |
| Tool execution | Preserve input versions, preconditions, observed effects and operation identity. | Independently checked result and provenance, plus a domain adapter. |

Candidate external sources: [LeanDojo release v5](https://zenodo.org/records/10114157), [LeanDojo code](https://github.com/lean-dojo/LeanDojo), [DeepMath paper](https://arxiv.org/abs/1606.04442), [BEIR](https://github.com/beir-cellar/beir). Check exact data-release terms before import. LeanDojo's cited release declares CC BY 2.0; BEIR's code license does not determine licenses of its component corpora. No external corpus was used in v1.

## Promotion evidence and failures to inspect

Read these actual artifacts before extending v1:

- `models/intuition-relevance/training.sop`: seed, group counts, data digests and runtime.
- `models/intuition-relevance/metrics.sop`: per-split, per-family and aggregate comparisons.
- `models/intuition-relevance/promotion-v1.sop`: actual rejection of MLP replacement.
- `models/intuition-relevance/demo.sop`: fixed first examples with widening budgets.
- `models/intuition-relevance/negative-checks.sop`: missing-premise checks.
- `models/intuition-relevance/latency.sop`: bounded-pool inference measurements only.

The collection demo's synthetic-policy files test activation and rollback mechanics with invented metrics; never cite them as evidence that v1 passed promotion. The corpus tests depth/configuration shifts within the same generators, not unseen reasoning formalisms. Evaluate a new application's data independently.

For an incumbent comparison, evaluate both models on identical frozen validation episodes through the evaluation API, map their actual metrics to `evaluatePromotion`, retain the SOP decision and model digests, then activate only if policy passes. Include separate application gates for latency, memory, retrieval coverage and semantic validity. Keep a replayable failure trace when rejecting promotion.
