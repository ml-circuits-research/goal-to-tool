# Native symbolic reference intent review

The reference skill lowers a complete validated semantic query into an abstract executable intent. The request carries the original semantic circuit and reading evidence for standalone property questions, or the explicitly ordered property arguments for an eligible two-hop query. It does not name a provider. Native `compileRequest` binds the typed arguments to a `goal.want`. Native `planNext` regresses from that desired fact through `tool.provide` and `tool.need`. Native `runAgent` dispatches each registered call, validates and integrates its observations, excludes an unchanged attempted invocation, and replans against the new evidence. This is the existing workbench ThinkingSession, budget, policy and operation ledger.

[The policy](policy.sop) declares read providers, costs and explicit prerequisites. For a standalone query the general answer fact can be produced from SQLite, the typed world catalog or verified article evidence. The second and third providers are each contingent on a definite, exact-input read miss from the preceding provider. Ambiguity, budget exhaustion, malformed receipts and partial results do not establish the miss condition. In a two-hop question, the planner selects the first read because its accepted, scalar, source-attributed link is a native precondition of the second. The second call carries that observed entity and declared type in its evidence port.

`installIntentRoles(compiled, policyText)` lowers a small skill-level SOP template to native catalog, binding and observation declarations. `prepareReferenceIntents(definitions, policyText, shippedCompiled)` includes the skill adapters in a workbench catalog while preserving existing definitions. The optional workbench path submits one task to its existing ThinkingSession. It does not intercept pending source record decisions, typed clarification answers or retained-work resume. Legacy direct factual and passage-verifier contracts are unchanged. The experimental adapters have their own native contracts so that their fallback preconditions do not affect supplied-reading or direct named execution. The compiler rejects any reachable write or undeclared evidence provider.

The evaluator compares the default and opt-in workbench using rVSS and the actual packaged SQLite, encyclopedic and world catalog assets. Run `node skills/agenda-routing/evaluate.mjs /path/to/review/nlu-demo`. The frozen 13-question panel includes direct structured hits, observed misses and passage fallback, two-hop proofs, and four controls. It is a regression and route study. The nickname failure demonstrates that literal span verification does not decide whether the extracted text expresses the requested relation.

The initial pilot covered narrowly validated standalone property queries and two-hop property chains. General dialogue, arithmetic, continuation, supplied passages, explicit proof workspaces, raw or corrected reading recovery, longer chains, and queries without a supported intent still use their existing routes. The source methods experiment is separate. Neither the held-out questions nor the failure diagnosis are consulted during execution.

The reviewed shared-session build admitted 9 of 13 turns. Three direct facts and two typed compositions matched the baseline supported answers. The encyclopedia pipeline reached a valid span for the Australia nickname question, but both hosts gave the official name, so that outcome counts as a semantic failure. The France motto question abstained after both observed lookup misses and article extraction. The two unresolved compositions stopped after typed reads. No control produced a complete proof. Four turns continued through the unchanged host paths. This panel shows that the native planner can replace the corresponding manual order while preserving its observed outcomes. It does not support a gain in answer accuracy.

The conversation ZIP also carries the declarative skill provider roles.
Opt-in skill grounding uses `skill.spec intent` and its declared required
fields when the English reading supplies complete arguments. These requests
ask for the desired result, and the planner chooses an existing provider
contract. The compatibility tool name in a skill is used for legacy direct
requests and input clarification. It does not identify the tool the native
intent will execute. An application can register a different read-only
provider and remove the default provider while keeping the native skill
projection unchanged. [Skill declarations](../../catalog/default/skills.sop) · [Provider declarations](../../catalog/default/intent-providers.sop)

The session derives the effective provider from a matching operation and
accepted result. Seeded workspace state is a permitted read prerequisite
when the catalog offers no tool to produce it. Data-dependent typed repairs,
writes, and explicit named tool requests keep their original entry points.

## Semantic request consumption in chat

The conversation ZIP includes a declarative list of local semantic
lowerers. The consumer checks each applicable interpretation, carries
equivalent requests through once, and asks when independent readings
propose different effects. The installed tool's capability controls
execution eligibility. The only write allowed by this consumer is an
explicitly grounded session claim from the declared claim binding.

Qualified property questions, including a public source retry after an
explicitly declared definite miss, use the native source intent. The
default consumer no longer submits the literal fact-store provider as
a speculative fallback. The same native provider contracts select
which source to read and when a miss permits further evidence.
Typed world properties and attested lexical senses use separate intents
with the pre-existing read contracts; their source and lexical
qualification remain checked in their respective skills.

Selected-passage repair, proof workspace selection, retained search,
confirmation and paused record selection still use their scope or
session witness. In the Node implementation, validated property chains of two to four steps use nested semantic queries. Each query requires an observation with a typed input record, requested property and result record. The same registered read provider can satisfy every step. The verified result binds the next input. The bounded cursor remains available for comparison. The explicit legacy comparison mode can still exercise the
earlier source lookup without native intent planning.

[Consumer policy](consumer.sop) · [World and lexical intent contracts](consumer-intents.sop) · [Consumer tests](consumer.test.mjs)

When multiple closed read interpretations disagree, the consumer can
offer up to six choices. Labels use the registered provider or intent
description and exact, bounded differences in the typed inputs. The
labels are ordered independently of the tool IDs and registration order.
A choice requires all requested operations to be reads with distinct
displayable labels. When a projection is incomplete, a conflicting
write is present, or the relevant input cannot be described faithfully,
the consumer asks for a clearer request. Independent missing details
are reported without actionable choices.
