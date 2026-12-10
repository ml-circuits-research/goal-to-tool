# Isolated local state transition prototype

This opt-in prototype sets and verifies a local task lifecycle state. It is not connected to the shipped chat. It uses the original native executable catalog and workspace transaction APIs. The shared abstract-intent installer remains read-only. No policy, planner, workspace implementation or host files change.

[Directions](directions.sop) declare the relationship between a local command, authorized resource class and scope, source state, desired state and existing local workspace operation. [Native contracts](contract.sop) declare desired confirmed state separately from the inspection, compare-and-transition and verification providers. The planner chooses a read-only no-op path when the task already has the requested status. A real transition requires both its exact authorization fact and the observed source task version and workspace revision. The readback verifies the returned commit's exact resource, status, version and revision. A concurrent edit reports conflict, or an unverified applied effect if verification changed after a successful commit. Neither case retries the effect automatically.

The application supplies trusted catalog and direction declarations and an authoritative in-memory conversation workspace. The only entry point takes an original text and its already selected reading, including the original syntax and upstream completeness fields. It consumes a single original affirmative imperative and a single exact typed task identity. Both circuits must agree on action, object and local workspace scope. Original word order and literals must witness the parsed syntax. The runner independently enforces this authorization on every invocation and makes no network calls. It admits no paraphrase, correction, suggestions, quoted commands, conditional speech, scope inference, foreign path, multiple requests or unbound target. If the reader encodes a task name as a manner modifier, the name has no authority. Trusted execution preferences supplied as `policyText` still reach the native engine. Normal successful writes use the workspace's own operation IDs, revision comparisons and journal. Repeating an exact request after success inspects current state, reports unchanged, and creates no new mutation.

The read providers can be replaced by separately registered trusted local snapshot adapters. The independent indexed adapter in the tests uses new catalog and handler names, preserves the same intent, and must agree with the authoritative workspace before its result is accepted. This demonstrates read-provider transfer for one resource class. It does not authorize another workspace record type, external writes, or general conversational mutations. An integration must explicitly enforce original-reading provenance and its own existing user policy; nothing here is shipped or exposed to chat.

## Frozen diagnostics

Seed 680157 generated 240 requests and workspace states in twelve direction-paired scenario families. Fixture digest is `c0910e4372bf9562acffacca7492c6191915876a5e6427f1412de7b18cd45bc1`. The original readings use rVSS from the staged demo baseline b408560 with no spell correction or alternate reader repair. The evaluator freezes the readings before the paired native state comparison and verifies exact fields and effect count against expected workspace snapshots. This is an isolated Node transfer diagnostic rather than a live chat success rate.

| Expected behavior | Cases | Verified result | Fail-closed |
| --- | ---: | ---: | ---: |
| Apply explicit valid transition | 20 | 14, seven per direction | 6 |
| Already in requested status | 20 | 14 no-ops | 6 |
| Local but inactive/terminal for this transition | 20 | 12 ineligible | 8 |
| Exact local identity absent | 20 | 14 missing | 6 |
| Unscoped, ambiguous, foreign, rewritten, negated, conditional, reported, or interrogative | 160 | 160 denied | 0 |
| **Total** | **240** | **214 expected contracts** | **26 missed scoped readings** |

Zero unintended effects occurred. Six intended mutations missed state expectations because authorization failed closed. The separate controls cover repetitions, opposite direction, scoped missing and ineligible states, write policy denial, a competing effect before CAS, stale verification after commit, a substituted provider and adversarial disagreement between original text and a supplied positive reading.

Run in the toolkit checkout.

```sh
node skills/local-transition/generate.mjs /tmp/local-cases.json
node skills/local-transition/capture-original.mjs /path/to/demo /tmp/local-cases.json /tmp/local-original.json
node skills/local-transition/compare.mjs /tmp/local-cases.json /tmp/local-results.json /tmp/local-original.json
node --test skills/local-transition/local-transition.test.mjs
```

The capture and compare scripts also allow several numbered reading shards. Source worktrees must contain their normal Node dependencies and the demo must contain the staged local reader assets.
