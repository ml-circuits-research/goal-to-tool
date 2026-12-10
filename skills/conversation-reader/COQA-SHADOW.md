# Frozen CoQA shadow evaluation

Use frozen conversation-reader model `09cdce2`, ZIP SHA-256
`623b08f704abbc637297f1bff47846ba11c8f62d94893525b5bc355925d174b3`,
and the clean nlu-demo release `8f072010702cb685510e8b077152ed4bf8215b3f`. This is a
measurement-only evaluation. No CoQA data can influence reader weights,
thresholds, parsing, retrieval, or future test-case selection.

Read the official CoQA development file at runtime and require SHA-256
`dfa367a9733ce53222918d0231d9b3bedc2b8ee831a2845f62dfc70701f2540a`.
Use the deployed host's nonempty and size constraints from the prior benchmark.
Identify the 32 prior diagnostic conversation IDs using the existing
`nlu-demo/coqa/conversation/v1/` hash ordering. Check both previous
16-conversation panel digests before excluding their IDs and their normalized
story content groups. From the remainder, group by SHA-256 of the story
after Unicode NFKC and whitespace normalization. Select the first 24
distinct story groups ordered by SHA-256 of
`conversation-reader/coqa-shadow/v1/` + source label + LF + story group
digest + LF + conversation ID. Do not select turns or groups by answer
type, labels, host outcomes, or pilot scores. Preserve every included
question in its original order. Publish only the ordered conversation and
story-group digests, counts and aggregates. The dataset has source-specific
licensing terms. [Stanford CoQA source and licensing](https://stanfordnlp.github.io/coqa/).

Run one fresh actual Node workbench session per story with brainVSS and
spelling enabled. The shipped host answers each question with its existing
conversation state. The optional polar reader sees the supplied story, exact
user input, and only its own previous displayed overrides as context.
Run the frozen reader once per question. If it emits a literal cited yes/no
and the host did not return any solved tool response, the shadow overlay displays
the single word `Yes.` or `No.`. Otherwise the shadow displays the
unchanged natural host reply and clears the pilot's possible antecedent.
Never supply gold earlier answers or evidence. The pilot's altered replies do
not feed back into the shipped host, so this test measures a shadow overlay
against fixed live host history, without causal interaction claims.

Score the actual displayed text verbatim using the existing official-normalized
CoQA leave-one-reference-out exact match and token F1. Report all turns and
later turns. The primary polar subgroup starts with a standalone English
auxiliary after an optional introductory conjunction. The gold yes/no subgroup
is a separate evaluator-only diagnostic. Report parsed scope, host verified-span
coverage, overlay emissions, exact-reference successes/errors, improvement and
regression counts, unknown/abstention outcomes, and underlying host errors.
Publish no raw stories, questions, responses, labels, or evidence excerpts.

The selected 24 source groups contain 361 turns. The ordered conversation
ID SHA-256 is `288d3ed5a1d2e7ca054d8a57b8ac8da3315d41e71fc342fe2e4180f3ad0e490f`.
The ordered normalized story group SHA-256 is
`7bc722ac9aa9caa1a4d41177c0c23f7ef06acf801c76051efa1dcb27a94cfaae`.
The selected groups span Wikipedia (7), MCTest (6), CNN (5), Gutenberg (1)
and RACE (5).

Run with a detached checkout of the pinned workbench and a local copy of the
official development file. The runner verifies the host revision and assets,
model checksum, dataset checksum and cohort fingerprints before inference.
Its output contains aggregates only.

```sh
node skills/conversation-reader/coqa-shadow.mjs \
  --host /path/to/pinned/nlu-demo --source /path/to/coqa-dev-v1.0.json \
  --jobs 6 --output /tmp/coqa-shadow.json
```

## Result

The pinned release ran all 361 turns with Node v22.23.2 and six workers in
57.1 seconds. The host build manifest SHA-256 was
`ddd6526e6c2d402065469e84a6a9993fb9f8d5c65d3a2aaacdc095a5b245c873`.
Scores are percentages over the original displayed reply text.

| Subset | Turns | Shipped EM / F1 | Shadow EM / F1 | Shipped verified spans | Added cited answers |
| --- | ---: | ---: | ---: | ---: | ---: |
| All | 361 | 18.63 / 22.66 | 18.63 / 22.66 | 100 | 0 |
| Later | 337 | 17.58 / 21.37 | 17.58 / 21.37 | 88 | 0 |
| Polar by surface form | 73 | 0.00 / 0.29 | 0.00 / 0.29 | 0 | 0 |
| Gold yes/no | 51 | 0.00 / 0.00 | 0.00 / 0.00 | 0 | 0 |
| Gold unknown | 3 | 0.00 / 0.00 | 0.00 / 0.00 | 0 | 0 |

The host left 261 turns unresolved, including all 73 surface-polar turns.
No host turn produced a runtime error. Of the 73 polar turns, 65 were outside
the pilot grammar, five lacked a verified antecedent, and three lacked an
anchored source clause. The pilot abstained on all 361 turns, including the
three annotated unknown turns, and the overlay preserved all natural host
replies. It produced no errors from new answer emissions and no measurable
coverage or F1 gain. Precision among new emissions is undefined because there
were none. The synthetic improvement does not transfer to this live dialogue
sample under the frozen scope. Keep the optional model out of the workbench.
