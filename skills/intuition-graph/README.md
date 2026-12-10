# Neural graph premise ranker

An optional 57,841-parameter CPU/browser ranker for a supplied pool of finite
Horn premises, nonnegative edges, or nonnegative bounds. It runs four
message-passing rounds over separate premise and symbol states. Each premise
receives its input symbols and produced symbol. Each symbol receives separate
averages of its producers and consumers. The initial premise features are
the same 38 used by v3. The disconnected ablation keeps these features, the
architecture, and the parameter count, with private endpoint copies per
premise.

A rank is a candidate preference. Continue to call the exact applicable
verifier before claiming a proof. This module accepts at most 512 candidates
and 4,096 incidences. It does not search for missing premises or train in the
browser.

```js
import {loadGraphZip, rankGraphCandidates} from './model.mjs';

const response = await fetch('./intuition-graph.zip');
if (!response.ok) throw new Error('Could not load graph ranker weights');
const model = await loadGraphZip(await response.arrayBuffer());
const ranked = rankGraphCandidates({goal, candidates, model, limit: 12});
// Submit ranked.candidates.map(({candidate}) => candidate) to the verifier.
```

## Verified solves

The [frozen protocol](PROTOCOL.md) selected epoch 18 on 144 validation groups
from topologies absent from the 1,296 training groups. This table reports
288 fresh test groups from another disjoint set of topologies.

| Ranker | Budget 6 | Budget 8 | Budget 12 | Budget 18 |
| --- | ---: | ---: | ---: | ---: |
| Random | 0 | 0 | 0 | 4 |
| Seeded untrained graph | 0 | 0 | 2 | 37 |
| Archived v2 | 0 | 0 | 0 | 4 |
| Released v3 | 173 | 190 | 226 | 281 |
| Equal-feature symbolic | 169 | 189 | 218 | 281 |
| Trained disconnected ablation | 171 | 189 | 214 | 281 |
| Trained graph | 167 | 189 | 244 | 282 |

At budget 12 the graph improved over v3 by 18 verified solves, or 6.25
percentage points. The paired result was 20 wins and two losses, with an
exact two-sided p-value of 0.000121 on this synthetic sample. The gain came
from Horn problems, where the graph solved 52/96 and v3 solved 34/96. Both
solved every path and bound problem at this budget. The graph retrieved
more complete Horn proofs than the disconnected ablation, which solved
22/96. Candidate counts of 6 and 8 favor v3 here.

On the 90 archived v3 test groups, both models solved 60 at budget 12 and
90 at budget 18. At budget 12 the verifier performed 8,412 operations
after graph ranking and 5,052 after v3 ranking on that archive. On fresh
groups the same counts were 19,221 and 16,786. Mean JavaScript ranking
time over fresh pools was about 5.74 ms for the graph and 0.50 ms for v3
on the evaluation host. No ranker allowed verification on any of the
288 independently checked unsolved counterfactual pools.

This supports an opt-in experiment for Horn premise ranking at the tested
budget. The gain is specific to these verified synthetic proof families
and uses more computation. The released ranker remains the inexpensive
choice on the smaller budgets tested here.

## Artifact and reproduction

The model ZIP contains architecture metadata and base64-encoded
little-endian float32 weights. Encoding the same checkpoint produces
identical ZIP bytes. The ZIP is 235,299 bytes and its SHA-256 is
`e4010cee200205765429636f1d706697ef79eb06c8c5ba552540c0916f565dbf`.
The fitting input SHA-256 is
`90f9c0026817289013c88d61aaeee72ca7d655d9735d8640657110767e8fc4f0`.
The held-out test corpus SHA-256 is
`60496bbe978a1ee9f1704736c764f95d2e829cdc6324994b37e7c2af13bfe742`.

The runner verifies candidate and symbol identifier separation and records
all split and architecture digests. Python and Node logits differed by at
most `1.91e-6` on the parity pool. Node and Chromium produced the same
top-12 order from the actual ZIP on a separate validation pool. Training
took 24.5 s for the graph and 28.4 s for the disconnected model, with two
CPU threads per run and the GPU disabled. The initial split audit detected
identifier reuse from the original random sequence. Disjoint hashed
identifiers were applied and training restarted before any evaluation
scores were produced.

```sh
experiment=$(mktemp -d)
node skills/intuition-graph/prepare.mjs "$experiment/train.jsonl"
python skills/intuition-graph/train.py "$experiment/train.jsonl" "$experiment" graph
python skills/intuition-graph/train.py "$experiment/train.jsonl" "$experiment" local
node skills/intuition-graph/evaluate.mjs "$experiment"
node skills/intuition-graph/browser-check.mjs "$experiment/intuition-graph.zip"
node --test skills/intuition-graph/model.test.mjs
```

Training needs Python with PyTorch. Runtime inference uses JavaScript and the
repository's existing ZIP reader. The evaluation emits detailed metrics and
the validation-selected archive in the supplied experiment directory.
