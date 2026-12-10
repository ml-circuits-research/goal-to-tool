# Source dialogue grammar

An experimental read-only adapter for follow-ups about a selected English passage. It works with full language-reader outputs and a real prior tool receipt. It can replace a named actor while retaining the previous predicate and theme, resolve a subject pronoun in a full question, or recover an explicit weekday/month request that the reader encodes as a generic recipient. It proposes at most one full question and relies on the existing local passage reader and verification tool to answer it.

[Grammar provenance](grammar/README.md) records the nine complete CC0 shards and original SOP schema. The loader checks 1,037 source-attributed wires and derives concrete terms from the ellipsis, clause, pronoun, time and irregular morphology records. The adapter compares the complete question to the selected syntax, checks the interpreted role where it is represented, and preserves the source grammar IDs used in the plan evidence. For the named-replacement route, the suggestion must name both the verified prior actor and the new topic, and only the actor changes. For pronouns, the source must itself put an unambiguous matching pronoun after the named actor. A weekday or month repair also preserves the verified event's verb and literal theme. All synthetic requests require a unique source sentence and fresh evidence offsets aligned with the requested time or location role.

## Sealed live-reader result

Freeze the twelve fresh cases in `804be50` and the candidate in `e40efc6`. The unchanged host at `8f07201` processed each original story with actual spelling and brainVSS. An observation-only copy passed its live interpreter outputs and previous response to each independent adapter. Both adapters read the same passage using the shipped offline extractor. No reference answer entered a session.

| Strategy | Positive EM | Positive token F1 | Controls abstained | Wrong spans |
| --- | ---: | ---: | ---: | ---: |
| Released supplied-passage host | 42.9% (3/7) | 42.9% | 4/5 | 1 |
| Host with earlier contextual-evidence override | 42.9% (3/7) | 42.9% | 4/5 | 1 |
| Host with source-dialogue override | 71.4% (5/7) | 71.4% | 4/5 | 1 |
| Source-dialogue adapter alone | 71.4% (5/7) | 71.4% | 5/5 | 0 |

The source strategy recovered two additional exact answers, preserved all baseline correct answers and introduced no wrong spans. The first turn supplied a verified answer in eleven of twelve conversations. The adapter proposed six alternates, five of which yielded a fresh verified span. Three inputs had unsupported frames, two lacked a unique matching event and one had an ambiguous or unsupported pronoun. The combined mode preserved one prior host error on a control when the adapter abstained.

Keep this experiment out of the default host. The sealed corpus is small and intentionally includes opportunities for the supported acts. The source witnesses cover literal event sentences, multiword proper names and straightforward time/location expressions. They exclude wider scope, ambiguous names, unsupported acts and events without a unique citation sentence. A natural benchmark or unrestricted user dialog has not been evaluated for this revision.

## Reproduce

From the package root, use a clean detached `nlu-demo` worktree at `8f072010702cb685510e8b077152ed4bf8215b3f`, including its tracked browser assets.

```sh
node skills/source-dialogue-grammar/measure.mjs --host /path/to/worktree --output /tmp/grammar-development.json
node skills/source-dialogue-grammar/measure.mjs --host /path/to/worktree --phase sealed --output /tmp/grammar-sealed.json
```

For an experimental embedding, call `loadDialogueGrammar(read)` with an asynchronous SOP text loader and pass the returned grammar, selected `readingSource` and local `reader` to `createSourceDialogue`. Feed it real prior answers through `observe`, then the next complete live reading through `ground`. Execute a grounded plan through the existing evidence chain using the adapter's `answer` method and use the result only after `validate` confirms the new receipt. These modules have no Node dependencies in their runtime path.
