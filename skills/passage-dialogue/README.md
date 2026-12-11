# Verified citation recall

Create one stage per conversation using `createPassageDialogue({ readingSource })`. Append
`passageDialogueTools` to the session definitions and place the stage in
`context.passageDialogue`.

The stage projects an explicit source request to a read of the preceding verified citation. After
the final visible result, call `stage.observe({ plan, response })`. Only an accepted complete
passage receipt with exact valid offsets can establish a recalled citation. A pasted source must
still be selected. Calling `stage.observe()` clears the citation, while a successful recall
preserves it.

A new question follows its own checked semantic-goal and source verification path. A retained
citation supplies provenance without replacing an unresolved owner or modifying the new question.
