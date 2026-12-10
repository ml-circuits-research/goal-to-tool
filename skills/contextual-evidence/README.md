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

The adapter is a candidate for an opt-in integration test. This small authored panel does not establish precision or coverage through live NLU, where the selected circuit may omit a surface role or use another representation. Keep this experiment out of the default host until that integration is tested. The surface agreement rules are deliberately narrow. They require multiword capitalized names and one uniquely aligned sentence. They can miss single-token names, indirect references, richer clauses and events expressed across sentences. Exact offsets establish source anchoring, while the extractive reader supplies answer relevance.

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
