# Evidence-backed passage questions

The symbolic planner retrieves passages, asks the local reader for a candidate span, and verifies the span against the retrieved text. Provide `context.passageSearch` and `context.passageQA` for encyclopedia questions. Encyclopedia citations retain the source title, URL, attribution, and available license metadata.

## Questions about a supplied passage

Instantiate one reading source per chat session. Supply text through the dedicated selection control and ground subsequent factual questions with the active source ID.

```js
import {
  createReadingSource, evidenceTools, groundPassageQuestion
} from './skills/evidence-qa/index.mjs';

const readingSource = createReadingSource();
const session = createThinkingSession({
  definitions: evidenceTools,
  context: {readingSource, passageQA}
});
const source = await readingSource.set(passageText);
if (source) {
  const plan = groundPassageQuestion(goalSop, {
    text: questionText, syntax: selectedSyntaxCircuits, sourceId: source.id
  });
  if (plan.status === 'grounded') {
    const response = await session.submit({requestText: plan.requestText});
    // Display the response or the unresolved status.
  }
}
```

The selection accepts up to 10,000 UTF-16 code units and retains the exact string. The immutable record uses the SHA-256 of its UTF-8 bytes. `current()` returns the active record, `get(id)` resolves only its exact ID, and `clear()` removes it. A replacement invalidates the preceding selection immediately. A setter superseded by another setter or a clear resolves to `null`. Render the passage and extracted answer as text.

Pass the ID from the selection control, including when grounding fails. The host should report an unresolved scoped question in that case. The three tools reject unknown, stale, or unregistered source IDs and never invoke encyclopedia search for a scoped request. Questions can refer to people or things in the selected passage. Question/schema checks still screen unsupported scope, and an abstaining reader stops the chain. Verification confirms that the literal span belongs to the active source. Relevance and referent resolution rely on the local reader.

A supplied-source citation has `sourceType: 'user'`, the immutable source `id`, `title: 'Your passage'`, and `url: '#reading-source'`. Its `start` and `end` are UTF-16 offsets relative to citation `text`, with the end excluded.

Run `node --test skills/evidence-qa/*.test.mjs` to verify selection, invalidation, three-call execution, abstention, and encyclopedia compatibility.

## Repairing a complete supplied-passage question

If ordinary supplied-source grounding cannot use the semantic reading, pass
the complete original reader result and exact user question to
`recoverSuppliedPassageQuestion({text, syntax, goals, unread, sourceId})`.
Use the original spelling and reader result even when a spell checker proposed
edits. Call the repair only at grounding, before the evidence chain.

The repair requires one syntax circuit, with one interrogative clause owning
the WH slot, and no unread segments. Every lexical token has to be present in
the connected circuit. Additional predicates must be syntactically subordinate
or share the interrogative's subject and auxiliary through coordination.
Separate instructions, multiple questions, and write goals are ineligible.
The alternate query requests an answer from the supplied passage. It preserves
the exact question, active source ID, original syntax, and up to four original
read-only semantic circuits as typed inputs. Search, extraction and verification
independently recheck the scope and syntax witness. The original question goes
to the local reader even when the alternate query was needed.

[Regression circuits](reading-repair-regressions.sop) preserve six actual
brainVSS failures sampled from the official SQuAD 2.0 training set. Five
have a complete single-question witness. One long question was read as a fragment
and nonfinite clauses, so it remains unresolved. SQuAD 2.0 examples are
attributed to Rajpurkar, Jia and Liang and the dataset contributors under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
The questions are verbatim and the syntax and semantic circuits are generated.
[Official SQuAD download](https://rajpurkar.github.io/SQuAD-explorer/).

Reproduce the independent training-only diagnostic from the repository root.

```sh
node skills/evidence-qa/measure-reading-repair.mjs /path/to/train-v2.0.json ../nlu-demo
```

The diagnostic uses the official train digest, selects a different title
partition from the 40-case diagnosis sample, and takes the first 48 rows by
the hash of their question IDs. It uses the browser-built brainVSS and passage
reader modules in Node, with the real symbolic tool chain. It measures the raw
reading without spelling correction and reuses identical verified baseline
outcomes when repair is unnecessary. Only the final scorer uses gold labels.
The diagnostic measures grounding and execution differences on training data
already used for reader development.

On the disjoint 48-row training diagnostic, baseline and repair both achieved
13/34 exact positive answers and 13/14 correct abstentions. Each emitted
18 answers, five of which failed exact scoring, including zero answers to
the 14 impossible questions. Both left nine rows unresolved. Repair was
attempted on eight baseline grounding misses and found zero eligible repairs.
The total added grounding time was 3.55 ms, compared with 67.3 s for syntax
reading and 12.7 s for the baseline tool chain on the shared host.

The diagnostic cohort digest is
`79e33cc9ac4f75030cc10f67b425241c4fbd776c1aac60dfb91095741a461788`.
The passage reader JavaScript digest is
`429f24898b2f95be87e46ec7fd146afdde56179f6b4814dc260c7667b87874b4`
and the weights digest is
`b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413`.

Among seven independently authored [brainVSS probes](reading-repair-probes.sop),
the lexical and syntax witnesses recovered two factual questions with modal
verbs. The other five remained unresolved, including the mixed question and
instruction cases.

## Explicit relation verification

The registered verifier checks the proposed span against typed relation labels in [the standalone SOP relation vocabulary](relations.sop). An explicit source predicate can identify the span as a different property, attach it to a different named subject, or mark the requested relationship as denied or ambiguous. Those cases stop the verification chain before an observed citation is emitted. The same check applies to retrieved and selected passages and to callers that register an alias of the verifier. Ordinary unknown wording stays on the usual exact-span path. This is a check for bounded explicit predicate evidence, not a general entailment model.

The tests exercise independent names, publication roles, subject mismatch, contradictory wording, partial labels and a documented nickname/official-name error. A real-reader replay used the pinned MiniLM archive and two frozen retrieved candidate sets, plus eighteen already-sealed supplied-passage questions. The old and new extraction proposals matched on all twenty. The new verifier rejected the one explicitly wrong-label answer in the retrieved replay. Both versions accepted nine of the eighteen supplied-passage spans, with identical outputs case by case.

Run `node --test skills/evidence-qa/*.test.mjs` for the registered-chain tests. `node skills/evidence-qa/measure-relations.mjs <recorded intent trace> <legacy evidence-qa index.mjs> <shipped reader directory> <report.json>` repeats the reader comparison. The replay SHA-256 was `f28997d21ab43bf030e90f43deb8d14a59e3ae9b09ff75ae47ecda792818dcb5`.

A separate blind supplied-passage check ran the existing SQuAD 2.0 sampler at offset 768 and limit 256 with brainVSS, seven workers per arm and unchanged host revision `3c06b6c`. The baseline toolkit bundle was `9589b00` and the candidate was `b6cd4ae`, which adds only this verifier change. The two runner copies added the same SHA-256 fingerprints of visible replies and accepted spans for pairing. Sampling, inference and scoring were unchanged.

| Cohort | Questions | Exact match, both arms | F1, both arms | Verified spans, both arms | Evidence abstentions, both arms | Unresolved, both arms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 256 | 62.11% | 63.06 | 64 | 141 | 51 |
| Answerable | 131 | 43.51% | 45.36 | 61 | 39 | 31 |
| Unanswerable | 125 | 81.60% | 81.60 | 3 | 102 | 20 |

All 256 visible replies, verified spans and outcome categories matched across arms. The direct extractor also matched on every item. The paired original incident still changed in actual native-host replay: the same extracted text stopped with a relation mismatch and no verified citation. The broader sample measures regression behavior and carries no estimate of the guard's recall on relation mistakes.

Dataset SHA-256 `80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8`. Ordered question ID SHA-256 `4383041b544d0297fee271672fc2c08a599380550d04f0e38836cf6dc747089a`. Shared host code SHA-256 `43d7797d7acc4a0a14e537ba9d10b6c3984bdbbbdcf4f91d7e11fb06ceb6fb58`. Asset manifests SHA-256 `66b5e44f99bce5dc68642100ed791aaffa36839d1b08a6d013bf1dd41d9e2208` and `32ec868394542a21adacabf437933de97ddf7b1892cd6e00ddd97a6c12ce4813`. [Existing benchmark protocol](https://github.com/ml-circuits-research/nlu-demo/blob/3c06b6c8f56f37d6df6c287fecc25d645c345c2c/benchmarks/reading/README.md) · [Official SQuAD data](https://rajpurkar.github.io/SQuAD-explorer/).

The authoring source is `relations.sop` with the official-loader schema in `relation-schema.sop`. Run `node skills/evidence-qa/build-relation-asset.mjs` after changes. The generated portable module keeps direct synchronous callers independent of browser fetches and Node filesystem imports. The build checks that it matches the authored wires and publishes both standalone SOP files in `conversation-tools.zip`. The same source is validated by `npm run verify:nlu`.
