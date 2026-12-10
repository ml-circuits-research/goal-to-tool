# Same-passage biographical follow-ups

This optional English micro-skill gives a literal antecedent to a short
question about a person's birth or death date or place. It supports
`he` and `she` as the grammatical subject. The preceding question
must ask who founded, established, or created a named organization.
The answer must be a checked full-name span in a direct founding statement
about that organization. This is a narrow test of conversational grounding.

The function requires the exact same selected passage object. A source
replacement, another user turn, an unverified receipt, a coordinated
answer, or an unsupported predicate cannot establish the referent. The
syntax must have one question, and the semantic subject must be either an
unresolved human or the exact prior organization or verified person.
The organization case covers an observed semantic error in which the
reader copies the previous question's named object into a human subject
slot. The passage must give one direct biographical fact for the exact name
and mention that event only once in sentences naming that person.

The skill returns an ordinary typed `knowledge.verify-passage-answer`
plan. The original utterance, original circuits, source ID, prior
execution and operation, and antecedent span remain in its evidence.
The extraction model sees the selected person's name. The returned
source span must also equal the independently witnessed fact's offsets.
This rejects a model answer supported only by an identical string about
a different person.

## Optional integration

Create one `createPassageFollowup({readingSource})` per conversation.
After an ordinary supplied-passage turn, call
`observe({turn, plan, response, selectionEligible})` with the actual
checked response and a positive user-turn order. Set `selectionEligible`
only for single-plan turns. Call `observe()` on unrelated outcomes without a
tool response. Pass the consecutive user-turn order, selected source ID,
exact question, source syntax, and unread segments into
`ground(sop, {turn, sourceId, text, syntax, unread})`.

A `needs_input` result asks for a name. An `unmatched` result leaves the
ordinary route available. For a grounded result, execute the typed request
and call `validate({turn, plan, response})` on the same plan before
displaying or observing it. An unsuccessful validation cannot be used as
an answer. The host and existing tools do not enable this skill.

## Evaluation

The cohorts are original authored English examples. They use no CoQA or
SQuAD questions or labels. The 16-turn cohort was frozen in `69439fb`.
A binder problem prevented the initial run from exercising the skill.
Separate development probes exposed the organization-copy error, and the
subsequent 12-turn audit was frozen in `2bff9f8` before its first run.
The audit exposed one indirect competing date that passed the initial
witness. The added same-name event mention check addresses that error.
Replaying this audit after the fix is regression verification.

The runner uses the browser-built brainVSS and passage reader in Node,
with spelling disabled and the real symbolic three-tool chain. Both
routes see the same natural language session. The baseline uses the
ordinary source question and an isolated execution session. A verified
positive requires the exact expected answer. A negative counts an
unsupported or ambiguous person question. Nonhuman closure controls
are excluded from false-answer rates because normal fallthrough can
legitimately answer them. A separate gated score keeps the ordinary
answer only when the optional skill returns `unmatched`.

```sh
node --test skills/passage-followup/*.test.mjs
node skills/passage-followup/measure.mjs ../nlu-demo
node skills/passage-followup/measure.mjs ../nlu-demo skills/passage-followup/audit.sop
```

The authored cases concentrate on the supported wording and do not measure
naturally occurring coverage. The lexical witness can reject valid
passages with repeated evidence and can miss contradictions phrased
without the exact person's name or a recognized event word. Fallthrough
also inherits errors from the existing route when the follow-up syntax
or semantic frame is outside this skill's recognized forms.

| Cohort and route | Exact positives | False answers on negative controls | Answers to nonhuman control |
| --- | ---: | ---: | ---: |
| 16 turns, ordinary | 7/8 | 3/7 | 1/1 |
| 16 turns, guarded prototype | 8/8 | 0/7 | 0/1 |
| 16 turns, guarded with ordinary fallthrough | 8/8 | 0/7 | 1/1 |
| 12 turns, ordinary | 5/6 | 2/5 | 1/1 |
| 12 turns, initial prototype before indirect-conflict check | 6/6 | 1/5 | 0/1 |
| 12 turns, guarded regression | 6/6 | 0/5 | 0/1 |
| 12 turns, guarded regression with ordinary fallthrough | 6/6 | 1/5 | 1/1 |

No route emitted an incorrect answer on the positive controls. The remaining
ordinary fallthrough error on the audit picks one person after an ambiguous
kinship question. These results support retaining the prototype as an optional
experiment without enabling it in the workbench.

The evaluation used the workbench assets from nlu-demo `56b87f1`.
The 16-turn fixture SHA-256 is
`760d8f4f4bd9e98e1be78126be59690ff22779413e6f0e8c07967a6349c678cf`.
The 12-turn audit SHA-256 is
`7dc6765e63fe878002909a3c5a380b216fb4eb3f334c7d8563b29d7a677d4888`.
