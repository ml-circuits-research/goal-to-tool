# Local claim admission

Claims retain what the person reported in the current session. Inputs need a
valid semantic assertion with a supported claim projection and evidence of a
complete assertion. When the reader supplies one syntax circuit, admission
checks the main statement clause and its attached clauses. Embedded question
words must be explained by an attached relative clause. Open questions,
unfinished complements, cloze endings, and mixed question turns do not write.
The matching tool rechecks the same syntax before retaining a claim.

The existing `createClaimGrounder({memory})(sop, {text, syntax})` API is still
the entry point. A grounded claim passes the selected syntax in an optional
tool field. A declined reading is `unmatched`, with a reason that distinguishes
interrogative or incomplete input from a form that needs confirmation. The
host can continue its read-only routes. The grounder does not queue a write
while the user is clarifying. A new complete assertion, or explicit
`Remember that …` with a complete reported statement, can establish the claim.

Callers that omit syntax can still submit explicit first-person reports or
punctuated declarations. In that mode, relative interrogative-looking tokens
cannot be affirmed, and an unpunctuated third-person fragment requires
confirmation. A single syntax circuit can establish a lower-case unpunctuated assertion with an explicit subject cue such as `the ferry arrived at noon`. Bare names or noun phrases in that style require clearer attribution. Multiple independent syntax circuits also need stronger evidence
to map each claim to the corresponding assertion.

Run `node --test skills/claims/*.test.mjs` for direct tool rejection,
ordinary assertions, first-person reporting, relative clauses, and provenance.

## Paired admission check

The 59 claim-write rows from the audited NQ-Open report were read with the
archived nlu-demo build at `a861b01`. Old and new claim grounders inspected the
same 96 eligible primary and alternate readings in empty sessions. No tool ran
during this comparison. The previous guard offered a write for 34 rows. The
new guard offered none. The published audit documents the original row IDs and
its release provenance. [Natural Questions audit](https://github.com/ml-circuits-research/nlu-demo/blob/c6f93de/fails/nq-runtime-audit.md)

A separate panel of 23 authored prompts retained all seven intended writes
supported by the earlier reader and projection, including two forms of
relative clause. Unwanted admissions fell from four to zero in that panel.
Surface and syntactic checks cannot identify every ambiguous intent. Very
short fragments and unanchored lower-case statements can need rephrasing
before the system will record them.
