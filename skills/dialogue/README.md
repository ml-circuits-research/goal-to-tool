# Dialogue read grounding

The wrapper gives the existing skill grounder a second pass for read-only
workspace and conversation queries. It recognizes a bounded set of collection
types, neutral local scope, and supported lifecycle filters. If syntax is
available, the wrapper checks the source relationships for qualifications the
semantic reader may have dropped. A named workspace, a time range, negation, or
an unreadable source restriction prevents a broader read.

Create one wrapper per conversation. Pass the syntax circuits for the current
turn when available, and supply the observed result after each turn.

```js
const dialogue = createDialogueGrounder({ground: groundSkill});
const plan = dialogue.ground(semanticGoalSop, {syntax: syntaxSop});
if (plan.status === 'grounded') {
    const response = await session.submit({requestText: plan.requestText});
    dialogue.observe({plan, response});
} else {
    dialogue.observe({plan});
}
```

Only a solved read with validated input can supply a later antecedent.
A supported follow-up can repeat that read or apply one status filter to
the same collection. An unclear antecedent stops with a question instead
of selecting an unrelated tool. The projection covers read-only calls with
supported filters.

The [development examples](development.sop) are independent of the frozen
workbench benchmark. Run the typed boundary checks with
`node --test skills/dialogue/grounding.test.mjs`.

The syntax witness also covers local scope used as a noun modifier, including
workspace records and conversation history. A status preceded by “only” requires
one status in the syntax and the same status in the typed tool input. A
correction with an explicit current-session scope can supersede a simple source
that persisted in the semantic circuit. A second source, named owner, foreign
scope, or incompatible qualifier blocks the projection.

An unqualified history summary describes the current archive, including earlier
abstentions. A referential request to summarize a previously returned set
requires an exact subset the history tools cannot currently address. A default
history read at that point would include the turn that performed the earlier
read, and a bounded read produces a partial observation that the summary tool
cannot consume.
