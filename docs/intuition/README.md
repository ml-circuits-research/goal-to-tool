# Intuition-relevance: trained model, limited selection, separate verification

Version 7 introduced a CPU-trained neural model that **ranks a batch of candidate premises**. It receives a structured goal and facts/rules with explicit roles. It returns scores and the order of candidates. A score does not add a fact to the agent's memory and does not confirm a conclusion.

| Document | Content |
|---|---|
| [Architecture and scaling](architecture.md) | What the model learns, what the symbolic part computes, Node/browser, and large databases. |
| [Training and results](training.md) | Real data from the first training run, splits, baselines, measurements, and limits. |
| [Collection and retraining](collection.md) | Labels from evidence, unknown data, persistent splits, promotion, and rollback. |
| [Sources and extensions](sources.md) | Primary research, candidate external sources, and their conversion into the project's format. |
| [Executable learning environments](learning-environments.md) | Deterministic feedback, training-only FinQA intake, dataset boundaries and schema-learning curriculum limits. |

## Executable API

The public module is [src/intuition/index.mjs](../../lib/intuition/index.mjs). `loadModel(text)` reads the SOP model. `rankCandidates({goal, candidates, model, limit})` extracts the batch features, runs the network in JavaScript, and returns the ranked candidates. `encodeFeatures` and `encodePool` expose the representation used in training and inference.

The evaluated goals use the concepts `prove`, `route`, or `bound`, with `target`, optionally `start`, `known`, and `maxCost`. Candidates have `id`, `concept`, and `roles`; the examples use `assertion(atom)`, `rule(head, body)`, `edge(from, to, cost)`, and `bound(from, to, offset)`. A domain adapter must preserve these meanings if it uses the trained model. Other forms can receive lexical scores, but they have not been evaluated as learned domains.

The ranking result always includes `complete=false` and `scope="supplied-candidate-pool"`. These fields state that the selection does not certify the exhaustiveness of the source. The default limit is 16 results, from at most 10.000 explicitly provided candidates. The application circuit keeps separate what the verifier subsequently demonstrated.

## Opt-in graph ranker

The browser build emits the standalone `intuition-graph.mjs` module and its trained `intuition-graph.zip` archive. A host can load both when it enables graph ranking:

```js
import {createThinkingSession} from './runtime.mjs';
import {loadGraphZip, rankGraphCandidates} from './intuition-graph.mjs';

const asset = await fetch('./intuition-graph.zip');
if (!asset.ok) throw new Error('Unable to load graph intuition weights');
const model = await loadGraphZip(await asset.arrayBuffer());
const session = createThinkingSession({
    intuitionRanker: request => rankGraphCandidates({...request, model}),
});
```

The Node host can pass bytes from `readFile` into the same ZIP loader. To use an existing v1–v3 model, continue passing `intuitionModel`. A supplied `intuitionRanker` takes precedence for that session.

The callback receives `{goal, candidates, limit, signal}` and may return a promise. It returns a `modelId`, the number of candidates `examined`, and `candidates` in score order as `{candidate, score}` records. Scores must be finite and may be negative. The host preserves candidate identities and assigns the displayed ranks from the returned order. An injected ranker can return only candidates from the supplied pool, up to the requested limit. The graph ranker supports at most 512 candidates and 4,096 premise endpoint incidences.

`intuition-relevance` returns a typed `candidate` receipt with `retrievalComplete: false`. The graph model selects premises for later checking. A separate tool such as `graph.path.verify` checks the concrete witness against the supplied graph. See the [graph experiment protocol](../../skills/intuition-graph/PROTOCOL.md) for more about the model and its evaluation.

## Delivered artifacts

- [SOP neural model](../../models/intuition-relevance/intuition-relevance-v1.sop): 817 parameters, 32 features, a hidden layer of 24 units `tanh`, a sigmoid output.
- [Trained linear baseline](../../models/intuition-relevance/intuition-linear-v1.sop): the same features and the same data.
- [Problems and labels](../../data/intuition/problems.sop): 570 synthetic problems with verifiable evidence.
- [Metrics](../../models/intuition-relevance/metrics.sop), [selection-widening examples](../../models/intuition-relevance/demo.sop), [negative checks](../../models/intuition-relevance/negative-checks.sop), [latency](../../models/intuition-relevance/latency.sop).
- [Tests](../../tests/v7-intuition.test.mjs): data separation, absence of labels from features, proof verification, collection, indexing, promotion and rollback.

The neural model and the linear baseline have the same aggregate results on this iteration's test. The linear model is better on budget validation 12; [the actual promotion decision](../../models/intuition-relevance/promotion-v1.sop) rejects replacing it with the neural model. The neural network remains a selectable experimental model and is run in demonstrations. There is thus a real learning and comparison infrastructure, without the assumption that a network must automatically win.

## Reproducibility

```sh
node scripts/intuition-train.mjs
node scripts/intuition-evaluate.mjs
node scripts/intuition-collect-demo.mjs
node --test tests/v7-intuition.test.mjs
```

Inference uses only the JavaScript modules from the distribution. Training requires Python and NumPy, used only offline. PyTorch, GPU, an LLM or external services are not required. Temporary numeric training tables are deleted; data, models and public reports remain SOP.
