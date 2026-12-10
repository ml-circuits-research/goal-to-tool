# Prior history selection

`history.summarize-selection` is a typed, read-only capability for an exact
set of rows from the immediately previous user turn. It consumes an opaque
session-local receipt with one field, `receipt`. Its checked result contains
the selected turn IDs, status counts, and the earlier source execution and
operation. The result does not read the live archive. Appending a later
turn cannot change the selected IDs, statuses, or summary.

Register `historySelectionTools` with the existing tool definitions. Create
one `createHistorySelection()` instance per conversation and pass it in
both the tool context and the options for `createDialogueGrounder`. Call
`historySelection.beginTurn(turn)` before grounding each user turn. Pass the
same positive, monotonic archive order to grounding and to
`dialogue.observe({plan,response,turn,selectionEligible})`. Only a single-plan
user turn is selection-eligible. Call `dialogue.observe()` on resets or
unrelated terminal turns that produced no execution observation.

The selection requires a solved, complete, accepted `history.list-turns`
observation, with the same result fact and one matching tool call. It accepts
up to 50 validated rows in archive order, all earlier than the source turn.
The rows are copied and frozen. Unverified, partial, oversized, expired,
cross-session, and multiple-plan selections cannot be summarized. The
natural-language wrapper requires a structural plural reference in both the
syntax and a compatible semantic representation. It asks which archived
turns are intended when that referent has no fresh receipt. An unqualified
history summary still uses the existing archive-reading capability.

Run the checked runtime and grounding tests with
`node --test skills/history-selection/*.test.mjs skills/dialogue/*.test.mjs`.
