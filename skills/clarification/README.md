# Typed clarification

The browser helper renders a pending `ThinkingSession` argument question using the catalog's field names and datatypes. It accepts whole numbers, decimals, numeric lists and explicit JSON objects. For a list of numbers the user can reply with `3, 8 and 10`. Use a space after a comma in a natural list or provide a JSON array. JSON object keys must be unique.

The helper builds a `semantic-goal.answer` circuit. The existing session still checks the pending question, validates and patches the requested field, preserves valid sibling arguments, and applies its original execution policy.

```js
const catalog = session.registered.catalog
const question = session.dialogue.pendingQuestion
const prompt = renderInputClarification(question, {catalog})

const answer = interpretInputAnswer(userReply, question, {catalog})
if (answer.ok && answer.questionId === session.dialogue.pendingQuestion?.id) {
  const turn = await session.submitText(answer.sop)
  show(turn.cnlText)
} else if (answer.handled) {
  show(answer.reason)
}
```

Keep existing commands, explicit SOP replies, unsupported question types and writes on the session's original input path. Run `node --test skills/clarification/parity.test.mjs` to verify real tool execution after clarification.
