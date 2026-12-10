# Availability: ordinary JavaScript to a composed semantic goal

This package integrates the supplied [ordinary module](../../../examples/availability/source/interval-tools.mjs) and its unchanged [API documentation](source/API.md). A well-formed `semantic-goal` request supplies availability windows and a requested duration. The existing planner composes normalization, earliest-slot selection, and English rendering through three generic function bindings. No engine module, planner branch, bespoke invoker, or runtime language model is added.

## Request and completion condition

The task concept is `answer-earliest-slot`. Its `theme` is the complete list of input windows and its `quantity` is the requested integer duration in minutes. Structured lists use the existing semantic-goal value carriers. The [direct request](../../../examples/availability/requests/direct.sop) is a complete executable circuit. The helper `availabilityRequest(windows, duration)` in [register.mjs](../../../examples/availability/register.mjs) emits the same representation using `createValueWriter` and `emitSemantic`.

The intent asks for an observed `availability-answer` with `inputWindows` equal to the supplied list and `duration` equal to the requested duration. Success additionally carries validated `begin`, `finish`, and the English `text` actually returned by `renderSlot`. The input example combines overlapping and unsorted windows into `[540,645)` and `[780,840)`. A duration of 90 yields:

> The earliest available slot is from 09:00 to 10:30.

The fact that permits rendering is an observed `availability-slot`. Rendering alone does not establish earliestness; its tool precondition requires the selection result, whose own precondition requires an observed normalization result.

The [stored-input request](../../../examples/availability/requests/composed.sop) obtains the list through a semantic-goal query:

```sop
@answer semantic-goal.task concept="answer-earliest-slot" quantity=90 agent=assistant theme=$available given=$external
@available semantic-goal.query concept="availability-source" name="meeting-windows" theme=asked
@external semantic-goal.preference concept="knowledge" property="store" theme="external"
```

The atom `asked` is a query hole. `query.role` maps `name` to `sourceId` and `theme` to `windows`; `query.binding` explicitly identifies the projected value. The external-store preference is necessary for retrieval from the imported SQLite store.

## Canonical vocabulary and exact units

The existing catalog examples concern other domains. No existing concept denotes this particular abstract-day availability meaning, so the package declares five nominal concepts in [catalog.sop](../../../examples/availability/catalog.sop).

| Concept | Meaning and fields | Mode and semantic key |
|---|---|---|
| `availability-source` | An asserted named input snapshot: `sourceId`, `windows`. | State; `sourceId`. |
| `normalized-availability` | Pure normalization of `inputWindows`; `windows` is the sorted union, and `minutesTotal` is its total length. | State; complete `inputWindows`. |
| `availability-slot` | The earliest continuous fitting slot for the exact normalized `windows` and `duration`, with original `inputWindows` provenance; `begin`, `finish`. | State; `inputWindows`, `windows`, `duration`. |
| `availability-answer` | The English rendering of the proven slot for `inputWindows` and `duration`; `begin`, `finish`, `text`. | State; `inputWindows`, `duration`. |
| `availability-problem` | A historical diagnostic for supplied `inputWindows`: finite `stage` and `reason`, explanatory `text`, and applicable `duration` or boundaries. | Receipt; it cannot satisfy the success goal. |

All boundaries are integer minutes after midnight, from 0 through 1440. Windows are half-open intervals within one abstract day. Duration is measured in minutes. There is no date, timezone, resource, calendar, reservation, or scheduling effect. Finish 1440 renders as `24:00`.

`RequestedWindows` is a list of at most 1,000 closed records, each with safe-integer `begin` and `finish`. The profile deliberately rejects extra fields, missing fields, fractional boundaries, null, and non-lists before invoking the ordinary code. The source accepts some broader JavaScript shapes; the canonical profile makes this narrower accepted interface explicit. `DayWindows` refines each boundary to 0–1440. Cross-field inequalities, normalization, and continuous fit remain calculations of the original functions, because scalar and record schemas do not establish these relations.

Input boundaries remain unbounded integers until normalization so that reversed, empty-length, or out-of-day windows produce the source's declared `invalid-window` outcome. Requested duration is an integer input with its range checked by `earliestSlot`, allowing 0, negative values, and values over 1440 to produce `invalid-duration`. Noninteger duration is rejected by the semantic-goal/interface type boundary.

Result identities include complete effective inputs. Changing the original list or duration cannot reuse an answer about previous values. Repeating an identical pure request can reuse its existing evidence with zero calls; changing only duration can reuse normalization and must perform selection and rendering again. The supplied code has no version, operation-key, or real-time freshness protocol. Replacing its semantics would require a catalog/source-version decision before reusing persisted results.

## Contracts, bindings, and actual calls

[catalog.sop](../../../examples/availability/catalog.sop) defines semantics; [bindings.sop](../../../examples/availability/bindings.sop) defines interface projection; `agent.call` circuits are generated by the planner and preserved in the run evidence. Host registration loads only the three named exports from the local source snapshot.

| Contract | Native function and positional arguments | Required evidence and observed result |
|---|---|---|
| `availability.merge` | `mergeWindows(inputWindows)` | Input comes from the request or an imported query. Produces `normalized-availability` from `/windows` and `/minutesTotal`. |
| `availability.choose` | `earliestSlot(windows, duration)` | `inputWindows` and `windows` must join an observed normalization fact. Duration comes from the request. Produces `availability-slot` from `/begin` and `/finish`. |
| `availability.render` | `renderSlot(begin, finish)` | Requires the observed slot for the original input and duration. The normalized list is a local witness, not an external argument. The returned string becomes `availability-answer.text`. |

Additional contract parameters retain input provenance in facts; they are not silently passed to functions that do not accept them. No defaults or unit conversions are introduced. All three contracts are `pure`, idempotent, and use zero retries. The functions are synchronous and accept neither cancellation signals nor operation identifiers. The invoker provides observation operation identity, but that does not create a reservation or external receipt. A timeout cannot preempt a synchronously blocked JavaScript function.

`inspectToolBindings` reports `declared=3 ready=3 missing=0`. The invoker's immutable availability and exact catalog source reach the real `runAgent` boundary.

## Outcomes and failures

| Ordinary result | Declared outcome | Interpretation |
|---|---|---|
| Merge `kind="ok"` | `ok`, continue, no effect | The exact returned normalized list and total are observed. Empty input is valid. |
| Selection `kind="chosen"` | `chosen`, continue, no effect | The exact returned boundaries are observed. |
| Selection `kind="none"` | `none`, stop, no effect | `reason="no-fitting-slot"`: no continuous window in the supplied availability fits the requested duration. |
| `reason="invalid-duration"` | `invalid-duration`, stop, no effect | Duration is outside the accepted integer range 1–1440. |
| `reason="invalid-window"` | `invalid-window`, stop, no effect | At least one window violates the source's boundary contract. |
| `reason="windows-not-normalized"` | `windows-not-normalized`, stop, no effect | A direct selection invocation supplied unsorted, overlapping, or adjacent windows. Normal composition prevents this through its normalization premise. |
| `reason="windows-must-be-list"` | `windows-must-be-list`, stop, no effect | Declared for completeness of the source interface; the typed integration rejects nonlists before invocation. |
| Successful rendering | `ok`, continue, no effect | The actual source string is observed. |
| Render exception with the source's exact own `message` | `invalid-slot`, stop, no effect | The selected bounds cannot form a positive slot within the day. |

A native `RangeError.name` is inherited and is not visible to the binder's own-property selectors. Therefore the render failure binding selects the source's exact own `message`, rather than an ineffective `/name` selector. Unknown exceptions remain transport errors. Undeclared return variants, missing output fields, and values outside the declared output refinements are rejected.

Terminal failures produce an English explanation in `availability-problem.text`. `runAgent` reports `tool_stopped`; it does not claim that the success goal was solved. No selection or answer fact is invented for `none`. Fragmented free time illustrates why `minutesTotal >= duration` alone is insufficient: two disjoint 20-minute windows do not fit a 30-minute meeting.

## Bounded import and provenance

[manifest.sop](../../../examples/availability/manifest.sop) imports only two explicitly synthetic `availability-source` fixtures from [data/sources.sop](../../../examples/availability/data/sources.sop). The JavaScript module itself supplies no real availability records. Its source and API are attributed separately as user-provided local material with no external license asserted. Observation time for the synthetic input is unknown and remains `null`; it is not manufactured from a filesystem timestamp.

The policy is `reject-conflict`. Preview shows two inserts and no other changes. Import commits two facts. Repeat import changes zero facts and preserves the generation. Two stored-query checks pass. A conflicting replacement is rejected atomically, and wrong-content-digest and stale-snapshot imports are rejected. The demo closes and reopens SQLite before its composed requests. It removes its isolated staging database after retaining the SOP reports.

The package digest covers the manifest, catalog, and datasets according to the existing package API. It does not cover executable registration, JavaScript source, or bindings. Their independent SHA-256 hashes are retained in [integrity.sop](../../../runs/availability/integrity.sop); this is review evidence, not authenticated provenance.

## Reproduction and evidence

From the project root:

```sh
node scripts/knowledge.mjs validate examples/availability/manifest.sop
node scripts/knowledge.mjs preview examples/availability/manifest.sop --db /path/to/isolated.sqlite
node scripts/knowledge.mjs import examples/availability/manifest.sop --db /path/to/isolated.sqlite --snapshot 'ACTUAL_PREVIEW_SNAPSHOT' --digest 'ACTUAL_PREVIEW_DIGEST'
node scripts/knowledge.mjs check examples/availability/manifest.sop --db /path/to/isolated.sqlite
node scripts/availability-demo.mjs
node --test tests/v6-availability.test.mjs tests/v6-tool-bindings.test.mjs tests/structured.test.mjs tests/v5-knowledge.test.mjs
node scripts/verify-package.mjs
```

Use the actual snapshot and digest printed by the immediately preceding preview. The [demo](../../../scripts/availability-demo.mjs) performs that binding automatically against its own isolated database.

The [nine-case summary](../../../runs/availability/summary.sop) records four successful requests and five declared terminal failures. Each case preserves the request, report, proof/progress circuit, final facts, generated plans, and accepted observations. Successful examples include an unseen later fitting window, adjacent-window merging, and a full-day slot. An independent finite-grid oracle scans each integer start and tests union membership; it does not reproduce the source's sorting-and-merging algorithm.

The [focused tests](../../../tests/v6-availability.test.mjs) also check exact native arguments and order, input immutability, four additional unseen combinations, duration errors, unnormalized direct selection, the real RangeError, unknown exceptions, malformed outputs, structural input rejection, missing duration/input/implementation, and safe reuse after input or duration changes. No fixture identifier controls the planner, bindings, or original functions.

These checks establish the bounded pure calculation and its composition. They do not establish arbitrary natural-language understanding, calendar truth, appointment creation, timezone conversion, global calendar availability, or production scale.
