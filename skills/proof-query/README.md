# Named workspace proofs

Use a checked, user-supplied SOP board to answer questions such as
“Can you prove launch readiness?” or “Prove launch readiness.” The
[example museum board](example.sop) supplies that target. The selected
candidate and proof premise IDs are retained separately.

## Configure a workspace

The public [SOP schema](schema.sop) declares a single named workspace,
named propositions and optional aliases, named assertions, and positive
Horn rules. An assertion refers to one local proposition. A rule states
one conclusion that follows from all its referenced premises.

```sop
@board proof-board.workspace name="Display board"
@power proof-board.proposition label="display power"
@open proof-board.proposition label="display readiness" alias="ready display"
@measurement proof-board.assertion name="Power measurement" proposition=$power
@check proof-board.rule name="Check the display" premise=$power conclusion=$open
```

Supply at most 96 propositions and 128 premises. Each rule requires
1–8 distinct local premises. The loader rejects duplicate labels and
aliases, foreign references, undeclared fields and types, and variables.
The immutable workspace exposes its SHA-256 source identity, title,
premise count, and public propositions as `{atom,label,aliases}`.
The board contains structured propositions and rules only.

## Execute through the existing planner

`loadProofExampleZip(bytes)` reads `example.sop` and `schema.sop` from
a separate ZIP, checks the canonical schema and board, and returns the
editable UTF-8 SOP text. Use `loadProofWorkspace(sopText)` for the example
or user-supplied data. Register `proofQueryTools` with the existing
`intuition-relevance` tool. Supply the loaded board or an active-board
getter as `context.proofWorkspace` in the thinking session. The optional
`intuitionRanker` session hook can use the graph model.

Call `groundProofQuery(semanticSop,{text,syntax,unread,workspace,limit})`
with the original sentence, its selected syntax, and the loaded board.
The default limit is 12. A matched English request for a named local
target generates a typed `proof.verify-workspace` plan. A recognized
request without a board or declared target returns `needs_input`
with reason `missing-proof-workspace` or `unknown-proof-target`.
The reader sometimes treats the leading imperative as a nominal
dependent. Recovery requires a matching whole-sentence syntax fragment
that contains the literal proof verb and the complete target phrase.

The planner first executes its declared `intuition-relevance`
dependency. The final tool checks the active source identity, confirms
the full candidate input and each returned candidate against the loaded
board, and invokes the existing finite Horn verifier on the selected
subset. It returns `proofStatus: 'proved'` only with a checked,
dependency-ordered premise chain. The receipt records the ranking model,
selected IDs, verifier, verification completeness, and named propositions
and premises. An unresolved result gives `proofStatus: 'unknown'` and
`established: false`, even when the outer tool query successfully
returns that checked result. The verifier is bounded to 20,000 operations
and the ranker may select at most 32 premises.

The proof is relative to the chosen board. Rankings alone establish
nothing. A proof may not fit the ranking budget, and an unresolved goal
is not a disproof. This skill does not support negative facts, variable
rules, outside retrieval, compound requests, or executable board sources.

```sh
node --test skills/proof-query/*.test.mjs
node skills/proof-query/verify-schema.mjs ../soplang-nlu
```
