# Audit captured turns and registered tool contracts

Run the Node command from the toolkit root. Inputs are local files. The command
prints JSON to stdout and keeps captured text and raw circuits out of the
aggregate. It does not write to a workspace or failure archive.

```sh
node scripts/audit-turns.mjs --tools default --tools native --tools passage \
  --tools article --tools table --probe path/to/captured-turns.json
node scripts/audit-turns.mjs --detail path/to/captured-turns.json.gz
node scripts/audit-turns.mjs --expected path/to/reviewed-fixture.json
node scripts/audit-turns.mjs --workspace-replay path/to/frozen-workspace-panel.json path/to/archived-final-arm.json
```

The preferred interchange is a JSON array of turn records with a stable `id`
and, when captured, a `semanticStages` array. Each stage may supply
`circuits` as an array of complete SOP strings, `unread` as a list and a reader
`error`. An empty `circuits` array means the reader was observed returning no
circuits. A stage with `captured: false` or without its circuit payload
records an unavailable output. An empty `semanticStages` array says the stage
event was absent from an otherwise captured sequence. A turn with no captured
stage sequence has unobserved stage presence. Use `interpretation.attempts`
to attribute additional reader-reported evidence to the correct attempt.
The command accepts the archived UI stage sequence and several existing
compact capture layouts. Prefer explicitly separated stage payloads to
UI-era text blocks, which can mix proof-board wires and explanatory notes.

Invalid findings come from the pinned `checkSemanticGoal`. Separate circuits
are validated separately. Valid multiple circuits can still represent an
incorrect split of one user request, just as valid single circuits can miss
a qualifier. A planner miss alone does not adjudicate either case. The reviewed
workspace replay pairs the original circuit and archived result with a typed
request targeting the actual existing provider. It tests source-anchored
obligations without requiring that the original route have used that provider
or ordering.

Use `--registry TRUSTED_MODULE` to inspect a real host's exported
`definitions` and optional `compiled` register. Loading that module runs its
normal JavaScript initialization. Only trusted local modules belong here.
Supplied handlers are checked structurally and are never executed. The
`--probe` mode uses only the first-party default suite and a read-only
selected-table control. The default suite includes writes against its own
in-memory conversation fixture. The command makes no external effects.

## Measured audit

The archived reader sanity sample retained 46 semantic stage events across
48 turns and controls. The results were 39 valid single circuits, two valid
multiple records, five stage payloads that were not captured as semantic
circuits, and two missing stage events. The 540 arm-turn paired contextual
capture had 528 single, 10 multiple and two explicitly empty readings. Two
attempts reported unread input. The independent 66-turn relational capture
had 64 single and two multiple. The 3,610-turn NQ release summary does not
retain semantic wires. The separate focused capture of 20 NQ failures retains
seven empty outputs and 13 malformed circuits: four illegal root references,
seven wrong value kinds and two empty wires. The focused sample is selected
for known failures, so its error rate does not estimate release prevalence.

| Registry profile | Definitions | Dependency edges | Ready bindings | Executable fixture coverage |
| --- | ---: | ---: | ---: | ---: |
| Default | 100 | 26 | 100 | 100 |
| Conversation | 113 | 30 | 113 | 100 |
| Native intent | 125 | 36 | 125 | 100 |
| Native with selected-passage search and excerpts | 129 | 39 | 129 | 100 |
| Native with remembered articles | 128 | 39 | 128 | 100 |
| Native with selected tables | 129 | 39 | 129 | 103 |

No per-tool structural contradictions were found in these built-in profiles.
The fixture count measures executed and checked examples. It does not establish
general correctness across possible input data. The native set had 17 missing
explicit limit descriptions, seven missing semantics descriptions, and seven
without declared samples. The shared compiler supplies documentation fallbacks.
The remembered-article and selected-passage tool additions were registered
and structurally checked here. Their execution remains outside this probe
suite. The table control exercised exact source/version/cell evidence for the
complete read and distinguished malformed semantic input, unread scope,
projection miss, unavailable selected source and an honest missing record.

The deliberately combined `optional` profile has 136 tool definitions, 45
dependency edges, and 1,062,218 bytes of binding SOP. It is rejected by the
1,048,576-byte registration ceiling. The regular workbench enables
remembered articles only away from a selected passage or table, and enables
passage extras only when a passage is selected. Therefore the combined
profile is a direct registry stress test. The eligible individual profiles
register at 992,352 bytes for articles, 1,003,177 for passages and 995,799 for
tables. This measures remaining contract capacity without diagnosing an
existing options-combination failure in the workbench.
