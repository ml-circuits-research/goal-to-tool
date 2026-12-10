# Frozen selected-table transfer protocol

The source is the pinned original WikiSQL archive and preparation documented in
the [intuition study](../wikisql-intuition/README.md). No original rows or
questions are checked in. Use the original dev indices and exclude all 320 table
IDs in the earlier study's dev panel. For each remaining table choose its row
with minimum SHA-256 of UTF-8 `wikisql-nominal-graph-v1<TAB>table_id<TAB>index`,
sort the table representatives by that hash, and take the first 240. Indexes are
zero-based. There are 2,310 remaining table IDs. The JSON array of
`{"index":i,"tableId":t}` with compact separators plus one LF hashes to
`7836b8d47ace4c16ce896c2f554b2da5aa46eff79ac4a886b3ecacfe3c113205`.

Develop only from independently authored probes and the training split. Freeze
the code before evaluating any sampled turn. Both arms use the same source
descriptor, unchanged question, tolerant standard selected-table Node chat and
actual portable reader, varying only nominal grounding. Inference receives no
SQL or reference answer. Compare verified visible denotation to the official
SQLite query offline using answer multisets, checking selected source and
version evidence. Report all 240 turns, source descriptor coverage, supported
operator family, answers, abstentions, and paired changes. Retain descriptor
failures and unsupported SQL in the total denominator.

## Frozen replay result

The locally frozen candidate used the server assets from the tested release and Node v22.23.2.
The candidate required complete syntax as corroboration for a validated
semantic circuit. It aligned the read target and one whole equality restriction
against the selected source, then used native inspect, filter and result
providers. The local experiment preserved strict mode and the existing opt-in defaults.
Four independent authored live requests worked, including a two-word projection,
two-word cell values and an explicit table location nested on a possessor.

| Stage | Baseline | Candidate |
| --- | ---: | ---: |
| All originally sampled turns | 240 | 240 |
| Representable source | 205 | 205 |
| Representable source and one-equality projection reference | 114 | 114 |
| Representable source and nominally supported existing SQL family | 124 | 124 |
| Provider attempted | 0 | 1 |
| Visible verified answer and citation | 0 | 0 |
| Correct or incorrect denotation emitted | 0 | 0 |

All 35 unavailable sources had an unsupported scalar. Across all 240 reference
queries, 83 had multiple conditions, 56 had a strict inequality, and 50 used
MAX, MIN, AVG or SUM. These groups overlap. The structural family count of 114
is an upper bound. Exact field wording, original graph roles, unambiguous
binding and the visible row limit can further reduce coverage.

One utterance reached all three existing providers in the candidate. Its
single-cell reading matched multiple rows. The tool stopped and the chat requested
narrowing. This was the only changed visible response. On the other 204 supplied
tables no provider ran. The last reader disposition was
`unsupported-selected-source-goal` on 195, a scope guard on seven, and an invalid
circuit or goal kind on two. These dispositions cannot establish whether an
unsupported request already had a faithful semantic circuit. This run shows no
measurable answer gain, so the prototype was kept in the local experiment. Existing
numeric requests, bounds and scalar limitations were retained.

## Data and measurement

Regenerate the earlier panel using `skills/wikisql-intuition/prepare.py` and
apply the panel draw above. The paired experiment used the actual Node chat's
automatic reader cascade and identical immutable schema and records in both
arms. Arm order alternated by original index. Both arms enabled the
previously implemented selected-source and schema-binding features. Visible
denotation and citation were checked separately against the original SQLite
reference. The experimental parser and replay driver remain in separate local
checkouts. No corpus questions, answers, or source rows are included.
