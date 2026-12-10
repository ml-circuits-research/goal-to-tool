# Experience collection and offline retraining

## What becomes a label

The collector separates the observation that a candidate was selected from the observation that it was used in a verified proof. Model choice does not become its own training target. This separation is necessary to avoid reinforcing initial errors.

| Observation | Data retained | Training label |
|---|---|---|
| The candidate batch was retrieved from the index | Goal, roles, identities, conversation group | None |
| The model chose top-k | Chosen identifiers, model version, policy | None |
| The verifier established the goal from a grounding | The grounding premises and the verifier identifier | Positive, for the reverified grounding |
| A candidate was rejected by selection | The candidate remains in the episode | Unknown |
| A limited search failed | Event `unverified` | None |
| A domain-specific verifier confirms a ranking negative | The external certificate and the candidate identity | Negative, only if the verifier confirms it |

A premise missing from one proof may belong to an alternative proof. In the synthetic corpus, the `unused-in-this-verified-proof` label is weak supervision for ranking. In conversations, absence from top-k or from a response is not sufficient for a negative label.

## The collection API

`createEpisodeCollector` in [collection.mjs](../../lib/intuition/collection.mjs) takes a session identifier and, optionally, a synchronous support verification function. By default it uses the bundled Horn/chain verifiers. The default limits are 1.000 episodes, 512 candidates per episode, 10.000 events, and an SOP snapshot of at most 16 MiB.

| Method | Contract |
|---|---|
| `begin` | Takes `id`, `group`, `family`, `goal`, `candidates`. Copy the batch; do not retain mutable references from the application. |
| `select` | Takes the episode identity, `candidateIds`, `modelId`, `policy`. Record the selection and add zero labels. |
| `resolve` | Takes `supportIds`, optionally `negativeIds`, and the verifier name. Re-run verification before adding labels. |
| `exportText` | Emit a complete SOP snapshot, with the collection schema and semantic-goal structured values. Check the byte limit. |
| `loadCollection` | Reload the snapshot and validate the structure; do not turn a stored label into new evidence. |
| `prepareTrainingEpisodes` | Re-verify supports, apply the persistent splits, and exclude unlabeled candidates from the loss function. |

The verification function takes the episode, the proposed support, and the proposed negatives. It must return `solved`, `complete`, `support`, and, if the domain can certify them, `verifiedNegatives`. The collector checks that the returned identities exist in the episode and were requested; an empty support is not recorded as a positive example in this version. The declared verifier name is metadata: authority comes from the function configured by the application.

A callback that always returns success would corrupt the data. This function must be implemented from an independent verifier — a logic interpreter, a solver with a certificate, a result test, or a documented human evaluator. For semantics other than the three evaluated, such a verifier must be added, together with its tests.

The complete, actually generated format is [events.sop](../../data/intuition/collection-demo/events.sop). The header links two value lists, represented by wires `semantic-goal.info` to the concepts `value-list`, `value-record`, `value-field`, and `value-item`. Do not store opaque serialized texts in place of circuits.

```sop
@collection intuition.collection format=1 session="offline_collection_example" sequence=3 episodes=$collection_value_1 events=$collection_value_702
```

This header is a fragment; its references are fully defined in the example file. The closed schema is in [data/intuition/schema.sop](../../data/intuition/schema.sop), and the value representation reuses the project's semantic-goal schema.

The application exports and rotates the collector at the limits. The event limit is checked before modifying the episode; the byte limit is checked at export. The size of the raw candidate fields must be bounded at the input adapter. Snapshots are for application-controlled storage; they are not signed and do not authenticate the author of the facts. Logical re-verification checks the relation between premises and goal, not the authenticity of the premise in the external world.

## Preparing contamination-free sets

A group represents one conversation or a family of nearly identical problems. All episodes of the same group remain in the same split. An SOP registry fixes the choice for subsequent retraining:

```sop
@group_a intuition.group name="conversation_a" split="train"
@group_b intuition.group name="conversation_b" split="validation"
@group_c intuition.group name="conversation_c" split="test"
```

For new groups, `prepareTrainingEpisodes` applies a deterministic 80/10/10 split on the group hash. The frozen registry takes priority. Duplicate episode identifiers are rejected. Reports count episodes and distinct groups separately, and the promotion script uses the number of groups: multiple messages from the same conversation do not become independent samples. For real data, grouping must be done before anonymization and must also gather duplicates or paraphrases of the same problem. A hash does not detect semantic duplicates on its own.

The executable flow for the delivered example is:

```sh
node scripts/intuition-collect-demo.mjs
node scripts/intuition-prepare.mjs data/intuition/prepared-demo data/intuition/collection-demo/events.sop --groups models/intuition-relevance/groups.sop
```

`episodes.sop`, `groups.sop`, and `report.sop` are obtained in the output directory. The example keeps 12 verified premises and 44 unknown candidates. The report deliberately states `readyForBinaryTraining=false`: from a single observed solution we do not invent negatives and we do not have sufficient validation.

Before training, add other conversations or certified synthetic problems, including hard-to-separate candidates: the same subject but different polarity, the correct source but the wrong moment, a matching rule head with an unsatisfied body, a lexically close path that exceeds the cost, and facts that help a different question. Choose the labeling basis explicitly. A ranking negative is not automatically a false statement.

## A new model version

Once the SOP set has distinct and sufficient labeled train, validation, and test:

```sh
node scripts/intuition-train.mjs data/intuition/retraining/episodes.sop models/intuition-relevance-v2 v2
node scripts/intuition-evaluate.mjs data/intuition/retraining/episodes.sop models/intuition-relevance-v2 v2
```

The first script revalidates the positive supports from train/validation and requires both classes in each of these sets. Negative labels from an import remain the responsibility of the verifier and the data adapter that produced them. The script uses only the shipped finite verifiers for rechecking the supports; Lean corpora or other logic require an additional adapter and verifier. The second script requires non-empty validation and test and evaluates the selection with the same verifiers. A new model receives distinct names, e.g. `intuition-relevance-v2`, while the old directories remain available for rollback.

Running with a custom dataset and directory writes the data schema to `MODEL_DIRECTORY/data-schema.sop`, the model schema to `MODEL_DIRECTORY/schema.sop`, then the groups, weights and reports to the same directory. It does not overwrite the input dataset or the distribution `data/intuition/schema.sop`. Dataset validation takes place before any writes. Only the default command, without arguments, regenerates the v1 artifacts at their shipped locations. The offline function `prepareIntuitionTraining` exposes the validation/materialization step without starting Python and is used by the same CLI.

The evaluation report compares the new neural model with the linear baseline trained on the same version. For promotion into the application, compare the candidate and the active model separately on the same frozen validation, at the same budget. The functions `evaluateDataset` and `evaluatePromotion` are available for this orchestration. Do not compare scores obtained on different sets or limits.

`evaluatePromotion` checks the minimum number of groups, recall, full evidence coverage and the absence of reported false acceptances. Latency, memory and per-domain distribution must additionally be verified by the application. The registry `createModelRegistry` keeps the active model, accepts only one decision for that active version, records the change and enables `rollback`. It does not train in the background and does not replace the model by itself after a conversation.

The real gate for v1 is [promotion-v1.sop](../../models/intuition-relevance/promotion-v1.sop) and rejects the neural model. The files `synthetic-policy-decision.sop` and `synthetic-activation-history.sop` in the collection demo separately test the activation/rollback mechanism with metrics explicitly invented for the test. They do not represent a promotion supported by v1 performance.

## Self-learning from problems with solutions

A problem with a given solution can produce data without manual annotation only if the solution is verifiable. Run the solution, extract the certified dependencies, add distractors compatible with the same schema and build new episodes in separate groups. A coding agent can propose a generator, a tool or a rule; the verifier and the tests determine whether they produce valid results.

Unsupervised pretraining of representations can use two views of the same circuit or neighboring subgraphs. It does not by itself provide the label "this fact is necessary for this proof". In v1 there is no such pretraining: synthetic labels from independent verifiers are used. The contrastive extension is described as a proposal in [architecture](architecture.md).
