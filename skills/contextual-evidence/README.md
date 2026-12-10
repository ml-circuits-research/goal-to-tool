# Contextual evidence for passage questions

An optional experimental adapter for non-polar questions about a selected English passage. It proposes one explicit question when it can prove the antecedent from the immediately preceding verified tool execution, the selected syntax, and the original passage. It handles subject pronouns and bare temporal/spatial follow-ups. The same passage reader extracts the answer, and the existing verification tool checks the original source and offsets. Ambiguity leads to a clarification or abstention.

## Sealed pilot

All stories and conversations were written for this experiment and frozen in `36df1f8`. The development comparison and selected whole-passage configuration were frozen in `02a613e`. No benchmark data or reference histories were supplied. Each first turn used the real local MiniLM reader and supplied-passage search, extraction and verification tools. Both comparators and the adapter used the released model and its unchanged threshold. The evaluator supplied hand-authored checked semantic goals and selected syntax, which isolates this strategy from upstream language-reader failures.

| Strategy | Positive EM | Positive token F1 | Controls abstained | Wrong answers accepted | All abstentions |
| --- | ---: | ---: | ---: | ---: | ---: |
| Released reader, original question | 60% (6/10) | 60% | 4/6 | 2 | 8/16 |
| Current supplied-passage tool chain | 60% (6/10) | 60% | 5/6 | 1 | 9/16 |
| Verified contextual rewrite | 90% (9/10) | 90% | 6/6 | 0 | 7/16 |

Fifteen initial turns yielded verified answers. The adapter issued ten rewrites, preserved all six correct current-chain answers and recovered three more. The chain stopped on the remaining positive. No control reached the reader via the contextual route. Controls covered source changes, old turns, competing antecedents, incompatible pronouns and unrelated attributes. One competing-event control had no initial verified answer and therefore exercised the missing-evidence guard.

The live shadow check below found no incremental recovery. Keep the adapter experimental. The small authored panel isolates behavior with explicit witnesses, while live NLU can omit a surface role or use another representation. The surface agreement rules are deliberately narrow. They require multiword capitalized names and one uniquely aligned sentence. They can miss single-token names, indirect references, richer clauses and events expressed across sentences. Exact offsets establish source anchoring, while the extractive reader supplies answer relevance.

## API

Import `createContextualEvidence({readingSource, reader, mode})` from `index.mjs`. Create one adapter per conversation. The default experimental mode, `whole`, reads the full passage while constraining the returned span to the unique witness sentence. The alternative `window` reads only that sentence and rebases its offsets before verification.

- Feed `observe({turn,response,selectionEligible})` the immediately preceding turn's actual verified thinking-session response. Set `selectionEligible` only when the host knows it came from the selected passage.
- Call `ground(sop,{turn,text,syntax,sourceId,unread})` with the selected semantic goal, one selected syntax circuit and the language reader's unread tokens. Only a grounded result has a tool request.
- Supply the adapter's `answer(request, options)` method to the evidence chain when executing that grounded request. It delegates unrelated questions to the original reader.
- Display a contextual answer only after `validate({turn,plan,response})` checks the result against the issued plan and source. Show the original citation and the expanded question from the plan evidence.

## Reproduce

From the package root with its browser distribution built and the released reader assets present, run:

```sh
node skills/contextual-evidence/measure.mjs --phase development --output /tmp/context-dev.json
node skills/contextual-evidence/measure.mjs --phase sealed --selection /tmp/context-dev.json --output /tmp/context-sealed.json
```

The runner validates the passage reader ZIP against SHA-256 `b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413`.

## Live host reproduction

Use a clean detached `nlu-demo` checkout of release `8f072010702cb685510e8b077152ed4bf8215b3f`, including its tracked browser assets. Run `node skills/contextual-evidence/host-measure.mjs --host <checkout> --output /tmp/context-shadow.json` from the package root. The runner copies the host modules to a temporary directory, inserts two observation callbacks, and leaves release files and tool selection intact. The shadow receives the primary host circuit when it is the only complete reading. It does not receive alternate readings or replay corrected questions. Scores use verified original-passage receipts, excluding prose and clarification messages.

### Live results

The live run used actual brainVSS and spelling with the pinned host, and a separate read-only shadow ran the frozen adapter. The second panel was frozen in `da27363` before host inference.

| Panel and strategy | Positive EM | Positive token F1 | Controls abstained | Wrong accepted | All abstentions |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous sealed, released host | 60% (6/10) | 60% | 4/6 | 2 | 8/16 |
| Previous sealed, host with shadow override | 60% (6/10) | 60% | 4/6 | 2 | 8/16 |
| Previous sealed, contextual shadow alone | 60% (6/10) | 60% | 6/6 | 0 | 10/16 |
| New, released host | 71.4% (5/7) | 71.4% | 1/5 | 4 | 3/12 |
| New, host with shadow override | 71.4% (5/7) | 71.4% | 1/5 | 4 | 3/12 |
| New, contextual shadow alone | 28.6% (2/7) | 28.6% | 5/5 | 0 | 10/12 |

The host verified 15 of 16 first turns on the previous panel and all 12 on the new one. The shadow received a complete singleton primary reading for 10 follow-ups on each panel. The adapter issued eight rewritten queries from those 20 readings. The other 12 did not satisfy its grounding rules. The final shadow recovered no baseline misses and lost no baseline hits. It preserved the baseline answers when it declined a replacement, including incorrect baseline spans on some controls. The new panel contains a fully specified direct question as a regression control, counted among its seven positives.

## Syntax-only time and place follow-ups

The original live shadow required one semantic goal. On all eight diagnostic turns phrased as “And when?” or “And where?”, brainVSS produced a single complete `syntax.clause` with `form=fragment` and the question word as `modifier`. It produced no semantic goal and no unread tokens. The original gate discarded the fragment before the verifier could associate it with the recent event.

The revised adapter accepts that fragment when the text and syntax agree, with at most the optional conjunction “And.” A missing semantic goal is permitted only on this route. The adapter still needs an immediately preceding verified receipt from the same selected source, an explicit named subject and a unique event sentence supported by the original predicate and complement. It only borrows the opposite member of the time/place pair and revalidates the new span against the original passage.

### Host contract

In a session with a selected passage, route a turn with zero semantic goals, exactly one syntax circuit, no language-reader error and an empty unread list to `checker.ground(undefined, {turn, text, syntax, sourceId, unread})` before the host's no-goal fallback. Pass the exact read text and syntax array. Feed `observe` only actual responses from the immediately previous turn, with the existing eligibility guard for a single selected-source read. Execute a grounded plan with the adapter's `answer` wrapper and use the span only if `validate` succeeds. Continue normal host handling when the adapter abstains. The route does not repair unsupported pronoun syntax or accept a fragment qualified by extra words.

The 16- and 12-story panels are development for this revision. The revised route raised live-host exact matches from 6/10 to 9/10 and from 5/7 to 6/7, with zero regressions or newly accepted controls. The protocol then froze the implementation at `3ff444a` before running the fresh panel, which was itself frozen at `13b54b2`. To reproduce the holdout, add `--phase sealed` to the live host command above. Omit it to rerun the development panels.

### Sealed live results

The fresh panel contains eight answerable turns and six controls from fourteen original passages. The released host verified all fourteen first turns.

| Strategy | Positive EM | Positive token F1 | Controls abstained | Wrong accepted |
| --- | ---: | ---: | ---: | ---: |
| Released host | 50% (4/8) | 50% | 3/6 | 3 |
| Host with original contextual override | 75% (6/8) | 75% | 3/6 | 3 |
| Host with revised contextual override | 100% (8/8) | 100% | 3/6 | 3 |
| Revised contextual shadow alone | 87.5% (7/8) | 87.5% | 6/6 | 0 |

The revised adapter recovered two additional exact answers over the original adapter and four over the released host. It lost no correct baseline answers and issued no wrong span on this panel. The combined path still displayed three wrong baseline spans on controls when the adapter abstained. These data support an opt-in trial for complete syntax-only time and place fragments. They do not establish a general safety filter for supplied-passage chat or show gains from changing the pronoun route.
