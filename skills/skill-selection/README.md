# Optional skill suggestions

This experiment ranks six local read-only tools from checked semantic-goal circuits. It uses actual tool definitions for labels and descriptions. The 90 first-party prompts were divided before fitting into 40 training, 24 validation, and 26 held-out examples. The [captured circuits](examples.sop) were produced by the packaged brainVSS reader and goal rules. The classifier reads SOP roles and concepts. It does not read the original text.

The CPU trainer fits a seven-class linear softmax model, including an out-of-domain class. Validation chooses the confidence and margin gates. To suggest one action, the runtime must also be able to replace only the root action with its declared canonical action and pass the existing symbolic grounder without dropping any other role. The result includes a confirmation question and any missing argument names. Only the explicit `confirm(suggestion)` call can return a plan. The suggestion object does not carry executable request text, and confirmation is single-use.

| Frozen test | Valid suggestions over 18 supported paraphrases | Wrong in-domain suggestions | False prompts over 8 out-of-domain requests |
|---|---:|---:|---:|
| Unique symbolically admissible action rewrite | 13 | 0 | 1 |
| Learned ranking with validation gates | 12 | 0 | 1 |

Both approaches incorrectly suggested listing tasks for “Remove the tasks.” The frozen circuit preserved the remove verb, and root-action rewriting made the opposite goal structurally executable. Confirmation prevented an unrequested call, but the prompt itself was misleading. On validation both methods suggested the same four correct additional reads and produced no false prompts.

The packaged model has `enabled=false`. It added less coverage than the structural baseline and failed the held-out abstention requirement. The conservative task grounder remains the default. These are small locally authored splits and do not estimate open-domain calibration. The training workflow used no model API or Ploinky Worker calls.

To regenerate the corpus with the adjacent built nlu-demo checkout, run `node skills/skill-selection/observe.mjs`. To retrain against the checked-in corpus and reproduce the [decision and per-case outcomes](evaluation.sop), run `node skills/skill-selection/train.mjs`. The browser build writes `skill-selection.zip`. The tools module exports `loadSkillSelectionZip(bytes)` and `createSkillSuggester({ model, ground })` for offline comparison or explicit host integration.
