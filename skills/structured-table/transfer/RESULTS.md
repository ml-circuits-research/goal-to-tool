# Selected-source semantic binding results

The separately gated binder recovered **25 of 32 intended outcomes per reader** on 49 independently authored prompts across four fixture schemas. The unchanged explicit-only arm and previous selected-identity arm produced zero plans. All 17 controls declined per reader. All 25 new plans per reader matched the expected exact operation and value, assigned records, count, or clarification type.

| Expected outcome | Cases per reader | rVSS exact | brainVSS exact |
| --- | ---: | ---: | ---: |
| Cell | 19 | 17 | 16 |
| List | 5 | 3 | 3 |
| Count | 3 | 1 | 2 |
| Clarification | 5 | 4 | 4 |
| Decline | 17 | 17 | 17 |

This measures actual reader-to-tool transfer, using the same captured unedited semantic goals in all three arms, fresh reader sessions and the ordinary native ThinkingSession. It does not establish full host behavior or public task-dialogue transfer. The tables and checks were constructed independently of any public replay, with exactly aligned expectations and locally defined column permissions. The 49 prompts give 98 captures from two readers. These are repeated measurements on the same prompts, so they do not form 98 independent language examples.

### What the clarification read returned

- “What is the thickness of the speckled tile?” asked whether the literal referred to Pattern or Finish. Both options had an exact matched-cell witness.
- “What is the thickness of the striped tile?” asked whether the finish was satin or matte. Its receipt contained those two present finish cells, without the two requested thickness measurements.
- “How many cedar canoes do we have?” asked whether cedar referred to Material or Color. It declined to produce either count before resolving that role.
- “What is the width of the fringed rug?” offered the matching public alternatives Fiber — cotton and Fiber — hemp, without the widths.

The other clarification, “Tell me the pages of the stapled booklet,” remained unresolved in both readers because the requested singular concept and plural projection did not match the declared schema. Other misses included readings that emitted a bare participial event instead of a property value and readings that emitted a duration or asked slot without a recognizable requested field. The implementation stays frozen. It uses checked literal values as emitted and has no generic way to consolidate separate words into one typed value.

### Integration and reproduction

`allowTableBinding:true` must be set both at grounding and in trusted execution context, only after the host establishes that the selected immutable table is the user's source. Each column may independently opt in to literal constraints with `bind:true` and disclosure in clarification with `clarify:true`. Private columns are excluded from schema and answer receipts. All normal and clarification reads use the inspected schema and version-matched row support. They do not change a table. Unqualified queries with unsupported graphs, external source/location roles, unknown or untyped literals, or no row constraint decline.

The request has either `answer.selected-table` or `answer.clarify-table-query`, both provided by `tableIntentRouting()`. Tool result `operation:"clarify"` is a public clarification, even though the native read has completed successfully. A host must render that observation as a question and retain its scope. The experimental provider does not treat it as a verified answer or silently alter subsequent user input. The provider independently validates the selected snapshot, checks the source again at execution, and refuses a stale plan. Safeguards for qualifiers or source information omitted by the upstream reader belong to the host boundary. The 17 authored controls show observed rejection, not immunity to all reader omissions.

Frozen experiment `7340010`. Node v22.23.2, demo source `771c5de` with its local rVSS and brainVSS assets. No host changed.

```sh
node skills/structured-table/transfer/replay.mjs capture "$DEMO" > /tmp/table-bind-capture.jsonl
node skills/structured-table/transfer/replay.mjs score /tmp/table-bind-capture.jsonl > /tmp/table-bind-scores.jsonl
node --test skills/structured-table/structured-table.test.mjs skills/structured-table/transfer/binding.test.mjs
```
