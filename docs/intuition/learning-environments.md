# Executable feedback for schema learning

The goal is a learning loop with a fast deterministic outcome check. The agent
receives a goal, observations and a permitted catalog, takes one action, observes
the result and replans. Any independently valid solution can succeed. A reference
call sequence is a demonstration, not the only accepted method.

Keep three interfaces separate:

1. **Demonstrations:** training-only programs or independently checked native
   executions can teach operation/dependency structure. They may expose the
   reference method to the offline learner, never to the inference agent.
2. **Planner episodes:** give the original goal, initial observations and actual
   tool contracts. Hide the witness plan, terminal answer and simulator state
   that the agent has not observed. Check the final state/value independently.
3. **Language transfer:** evaluate the original text through the ordinary reader
   and chat. A successful teacher-program replay does not demonstrate English
   interpretation, missing-decomposition discovery or public QA improvement.

Systematic search remains the baseline. Schemes and a future neural intuition
ranker can prioritize compatible decompositions. They do not add facts, establish
goal satisfaction or remove unassisted alternatives. Source misses, timeouts and
unselected but possibly valid branches are not negative planning labels.

## FinQA training intake

The official [FinQA repository](https://github.com/czyssrs/FinQA/tree/0f16e2867befa6840783e58be38c9efb9229d742)
provides questions, report text/tables, annotated programs and execution answers.
Only `dataset/train.json` was downloaded at revision
`0f16e2867befa6840783e58be38c9efb9229d742`. Development, test and private-test
splits remain absent. The source and inspected evaluator are pinned in the
[intake and audit circuit](finqa-train-intake.sop). Raw data stays outside repositories
under `local-data/learning/finqa/REVISION/`; it is not installed in chat knowledge,
model assets or inference configuration.

The [replayable audit](../../tools/learning/audit-finqa.py) verifies the pinned
file identities, extracts four inspected import-free evaluator functions into
an isolated builtin scope, and executes each training reference program. It
does not import the upstream module, install its model dependencies or call an
LLM. This is annotation consistency, not an independent semantic proof that the
program answers its English question.

| Intake observation | Count |
| --- | ---: |
| Training rows / unique IDs | 6,251 / 6,251 |
| Programs matching annotated execution answers | 6,251 |
| Parse, execution or answer disagreements | 0 |
| Declared operation kinds present | 10 |
| Ordered operation/reference skeletons | 382 |
| Skeletons with at least ten examples | 36 |
| One-operation programs | 3,717 |
| Two-operation programs | 2,013 |
| Three-operation programs | 331 |
| Four- to six-operation programs | 190 |

The ten operations are arithmetic, numeric comparison and table-row aggregation.
The largest three skeletons account for 4,127 examples, so raw row count
overstates structural diversity. Skeletons preserve operation order, previous
result references and declared constant markers while hiding concrete numbers
and row labels. They are not the same as checked native proof schemata.
[Machine-readable audit](finqa-train-intake.sop), checked against the closed
[corpus report schema](../../schemas/learning-corpus.sop).

The measured evaluator loop took about 0.05 seconds on the local machine,
excluding corpus parsing and all agent/planner work. This shows that this
oracle can be inexpensive. It is not episode or planner throughput.

To reproduce after preparing the pinned files listed in the manifest:

```sh
python3 tools/learning/audit-finqa.py /path/to/training-only-intake --output /path/to/report.json
node tools/learning/export-finqa-audit.mjs /path/to/training-only-intake/intake.json /path/to/report.json /path/to/new-report.sop
```

## Information boundaries and unresolved work

An eventual inference adapter may expose only the original `qa.question`,
`pre_text`, `post_text` and table. Do not pass the entire `qa` record or the
retrieval-augmented source object. In particular, `program`, `program_re`,
`steps`, `exe_ans`, `answer`, `gold_inds`, annotation row selections,
`model_input` and the supplied retrieval predictions stay on the offline
teacher/evaluator side. The upstream README records an earlier retrieval
label-leak bug; copying its preselected inputs would not test our acquisition.

The program's repeated numeric literals do not establish shared source-cell
identity. A literal can occur in several cells or sentences. Preserve explicit
previous-result references; keep uncertain source bindings unresolved. Do not
merge equal values into role equalities or choose the first matching cell.

Before fitting a ranker, mechanically convert supported demonstrations into
typed operation graphs and validate source bindings, units, constants and all
requirements. Do not feed the annotated operation graph as the held-out goal.
If a task lacks a formal outcome predicate independent of its answer, classify
it as supervised demonstration data until a faithful episode interface exists.

Outcome-only checking can reward a coincidental number. Type/unit and source
checks, changed-input tests and metamorphic controls should distinguish a
reusable method from an accidental match. Exact program comparison can reject
valid alternatives, as the [FinQA paper](https://aclanthology.org/2021.emnlp-main.300/)
discusses. Keep result accuracy, evidence soundness and program similarity as
different measurements.

Use provider, source, entity and structural-family splits. Retain censored
failures separately and record achievable solutions with an independent
verifier. The existing Horn/path generators and episode collector can supply
closed, exact-feedback controls; their relevance-ranking labels are separate
from the native tool-plan scorer. Reuse each only where its verifier applies.

No new model has been trained on this intake. It does not yet run through the
agent. The next integration stage must preserve the above boundaries and
measure independently verified ordinary ReAct outcomes before any promotion.
