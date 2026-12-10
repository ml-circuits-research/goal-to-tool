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
