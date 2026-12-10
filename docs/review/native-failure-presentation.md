# Public explanations of verified native failures

This is a presentation-only extension to [native evidence rendering](native-evidence-presentation.md). It changes neither the task outcome nor what the engine tries. It reports a catalog author's public message when a verified tool outcome proves a specific failure. A message is never built from a tool's raw summary, exception, account data, argument values or diagnostic text.

Use the existing `presentEvidence: true` option. A native `createDialogue` host may also set `failurePresentationText` to a separate SOP profile. A ThinkingSession also accepts that option and gathers optional `failurePresentation` declarations from registered definitions. Profiles remain outside the executable catalog and its fingerprint. [Filesystem profile](../../catalog/failure-presentation.sop) · [Availability profile](../../examples/availability/failure-presentation.sop)

Each declaration names a read or pure tool, an existing no-effect outcome, and a short public message. The renderer matches the exact operation, tool and outcome in the engine's accepted observation trace and the matching observation envelope. It abstains if the execution contains any applied or unreconciled effect. For a continuing outcome, the declaration must name a unique required negative fact. The observed negative fact must still be active, have no active positive counterpart and be the exact exhausted prerequisite of the final blocked search. Other branches, incomplete searches, unsupported policy interpretations and generic invalid outcomes keep the original diagnostics. An optional declared clarification question may appear only in tolerant mode and in the absence of another pending question. It invites a corrected request without creating or executing a pending task or change.

When the public cause is rendered, `presentedFailure === true` accompanies `cnlText`. Hosts can use that exact flag to prefer the native text. The status, accepted observations, receipts, engine facts and effects remain accessible separately. Failure rendering defaults to inactive when `presentEvidence` is omitted. The built-in typed notices travel in the JavaScript tool definitions. A Node integration check ran the current definitions with the prior shipped conversation tool ZIP and confirmed the missing archived turn path without changing the ZIP or host.

## Matched outcomes

The experiment used the 180-case [mixed native panel](native-evidence-presentation.md) and previously sealed 72-case disjoint cohort. There were 28 remaining misses after positive evidence presentation.

| Remaining failure | Mixed | Disjoint | Specific cause now visible |
| --- | ---: | ---: | ---: |
| Explicit missing file on exhausted selected prerequisite | 6 | 3 | 9 |
| Accepted terminal no-feasible-window outcome | 5 | 3 | 8 |
| Accepted missing turn or task dependency | 6 | 0 | 6 |
| Draft workspace and basic subscription, eligibility search blocked | 5 | 0 | 0 |
| **Total** | **22** | **6** | **23** |

The five activation failures establish the observed draft status and subscription. The engine does not supply a verified exclusion of eligibility in those runs. Their explanation stays unchanged. A generic invalid result also cannot establish stale revision. The revision controls already pass the earlier usefulness checks.

The strict frozen marker score rose from 158/180 to 172/180 and from 66/72 to 72/72. Three otherwise useful absent-turn notices (history-status-04, history-status-09, and history-status-14) say “The requested turn is not in this conversation.” The frozen marker expects “not in the conversation.” Keep the frozen scores and count all 23 improved explanations in the semantic review. All 252 recorded statuses, exact selected values, native facts, final domain snapshots, call counts and effect counts matched. Fresh controls included a private custom result, a mismatched or contradicted absence witness, actual prior file-copy effect, missing observation, uncertain reconciliation, generic invalid receipt, strict mode and unsafe declaration rejection.

## Reproduction

Run the same paired fixtures with the positive renderer as baseline and the failure option enabled in the candidate. The held-out generator and broad fixture provenance are in the [native presentation report](native-evidence-presentation.md).

```sh
PRESENT_EVIDENCE=1 node scripts/evidence-presentation/run.mjs "$PWD" /tmp/positive-only.json /tmp/heldout.json
PRESENT_EVIDENCE=1 PRESENT_FAILURES=1 node scripts/evidence-presentation/run.mjs "$PWD" /tmp/with-failures.json /tmp/heldout.json
node scripts/evidence-presentation/compare.mjs /tmp/positive-only.json /tmp/with-failures.json
node --test tests/failure-presentation.test.mjs
```
