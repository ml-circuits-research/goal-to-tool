# Semantic evidence search

This optional Node skill ranks literal sentence ranges within a selected passage. It combines normalized lexical BM25, normalized BM25 over semantic-goal role tuples, and discounted lexical overlap with the most recent verified same-source receipt in the previous three turns. It returns candidates for downstream verification.

```js
import {rankSemanticEvidence} from './skills/semantic-evidence-search/index.mjs';

const text = 'Lina followed Tomas. Tomas followed Lina.';
const first = 'Lina followed Tomas.';
const start = first.length + 1;
const ranked = rankSemanticEvidence({
    source: {id: 'example:1', text},
    assertions: [
        {start: 0, end: first.length, text: first,
            goals: ['@a semantic-goal.info concept="follow" agent="Lina" theme="Tomas"']},
        {start, end: text.length, text: text.slice(start),
            goals: ['@b semantic-goal.info concept="follow" agent="Tomas" theme="Lina"']},
    ],
    question: {text: 'Did Tomas follow Lina?',
        sop: '@q semantic-goal.query concept="follow" polarity=asked agent="Tomas" theme="Lina"'},
    limit: 2,
});
```

The input ranges are half-open UTF-16 offsets. Their ordered literal slices must cover the selected passage except for whitespace gaps and margins. Callers supply sentence segmentation and may attach zero or more upstream semantic goal circuits to each sentence. Invalid or missing semantic readings leave lexical ranking available. The result identifies both absence and invalidity in the candidate pedigree. Limits are 10,000 source code units, 1,000 question code units, 256 sentences and results, 16 semantic circuits per sentence, 8,192 code units per circuit, and 512,000 sentence circuit code units in total. Defaults return up to five candidates.

Lexical and semantic BM25 use `k1 = 1.2` and `b = 0.75`, with each channel score divided by its maximum over the passage. Semantic terms identify the wire concept and key, such as `follow/agent:tomas`. Terms include explicitly supplied string slots and concept or name strings on referenced wires. This is an overlap measure. Scores ignore polarity, tense and aspect and cannot establish whether the source supports or refutes the question. The ranking score sums lexical, 0.35 × semantic and 0.35 × history ÷ receipt age. Ties favor earlier ranges. The ranked response retains zero-score ranges with `signal: 'missing'` to reproduce the research ordering. Consumers can require `signal: 'matched'` before passing a candidate to the next stage.

A host may supply a positive integer `turn` and up to 64 trusted `priorReceipts`. Each receipt supplies `{id, start, end, turn, verified: true}` and may include its exact quoted `text`. Source IDs must represent an immutable text version. The ranker checks the source ID, range and optional quote. It trusts the host's verification marker. Hosts must construct receipts from verified observations and leave guesses and retrieval candidates out. Competing eligible ranges on the same latest turn disable the history component.

The optional `semanticEvidenceSearchTools` export from `tool.mjs` declares the native read `knowledge.rank-semantic-evidence`. It takes the selected `sourceId`, question `text`, optional `sop` and optional `limit`. The host supplies `readingSource` and `semanticEvidenceContext(source, {signal})`, which returns `{assertions, turn?, priorReceipts?}`. The adapter verifies the source is still selected after the context callback. Its evidence list contains only literal matched ranges and the observation is marked as a candidate. The skill does not register itself.

## Reproduction

Run `node --test skills/semantic-evidence-search/semantic-evidence-search.test.mjs` in goal-to-tool. To replay the original offline experiment, pass the directory containing `readings.json` and `predictions.json`, followed by the baseline panel JSON files used to derive verified receipts.

```sh
node skills/semantic-evidence-search/replay.mjs \
    ../tmp/source-proposition-transfer /tmp/discourse-contextual-r{5,6,7}.json
```

The replay checks all four complete ranking orders and matching receipt ages on each row. On the archived 184 pre-tool polar misses it reproduced 184/184 exactly. The retrospective ground-truth comparison counted 108 top-three evidence hits with lexical alone and 119 with combined ranking. Those counts measure retrieval overlap. No final answer was evaluated here.

## Optional corroborated WH evidence read

The separate `window-tool.mjs` export `corroborateEvidenceSearchTools` includes the complete read chain. Install it with `window-intent.sop` using the existing native intent installer. Call `groundWhEvidenceIntent({text, sop}, sourceId)` to construct the abstract request for a single valid semantic query with an explicit non-polar requested role. Pass the original question, without rewriting it. The host is responsible for checking that the primary attempt was unanswered, selecting an active source, and authorizing this opt-in read. It also supplies `semanticEvidenceReader({signal})`, which returns an open reader implementing the normal passage QA `answer` interface. The model owner keeps responsibility for opening, caching and closing that reader.

The planner executes ranking, bounded span corroboration, and same-source provenance validation. The first three frozen ranking positions are eligible for two separate reads of their sentence and its immediate neighborhood. The existing reader's own margin applies. Both views must return the exact same literal span at the same absolute offsets. Competing near-margin spans cause an abstention. The final observation contains `value.proposal` with coordinates, text and both view receipts. Its epistemic status stays `candidate`. Hosts must not carry these observations forward as verified answer receipts based on offset checks alone.

The [archived R9 shadow procedure and results](studies/round9/README.md) distinguish evidence agreement from narrative correctness. Study scripts record model/input digests and require the separately staged local inputs. Raw source rows and reference answers remain in the evaluation workspace.
