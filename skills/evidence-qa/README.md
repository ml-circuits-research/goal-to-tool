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
