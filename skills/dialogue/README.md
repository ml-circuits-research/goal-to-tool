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
abstentions. A summary of the exact rows from the preceding verified read uses
the [prior history selection skill](../history-selection/README.md).

## Scoped workspace reads before general reference lookup

The optional workspace projector takes the original selected reading and emits a native, read-only desired fact. Its category, scopes, filter aliases and intent contracts are declared in [workspace-read.sop](workspace-read.sop). Every supported intent must have registered read providers in the existing routing policy. This projector neither registers another provider nor infers a mutation.

Create the projector with `createWorkspaceReadProjector({source, routingText, definitions})`. The tool package optionally exposes the declarations as `compiled.workspaceReadText`. Call `project(reading, {text, mode})` with the original question. Keep it outside supplied passage and proof scopes. Place a successfully grounded plan before general reference lookup. Pass a null result through to the existing consumer. The original question must contain a complete local scope token tied to the selected category, and the original semantic-goal circuit must validate. Reading errors, unread clauses, multiple goals and unprojected policy conditions prevent this repair.

Strict mode projects only a fully expressible semantic-goal reading. Tolerant mode can corroborate dropped role distinctions with one whole syntax circuit when its predicate, noun category, local scope, qualifiers and coverage agree. It checks for conflicting foreign relations on an otherwise valid primary reading. The plan preserves the original semantic goal, the projection path, and the relevant syntax when repairing. A count requests the existing read tool's complete observed total. It creates no separate counting provider.

The independent [controls](workspace-read-controls.sop) were frozen before the confirmation run. On the 24 cases, stock Node chat returned 7 of 12 expected local read results. The candidate's portable readers and actual native ThinkingSession returned 10 of 12 correct results, with nine semantic projections and one syntax-corroborated projection. No workspace snapshot changed. None of 12 global, foreign, mixed, unsupported-filter, negated or write controls admitted a candidate. The missed positives use a relative clause describing closed questions and an implicit-recipient nominal history summary. The diagnostic used the original Node runtime for baseline replies and native execution for projected values. It does not measure integrated host output or arbitrary paraphrase coverage.

Run the archived comparison against an isolated demo checkout with its Node assets.

```sh
node skills/dialogue/check-workspace-read-node.mjs /path/to/nlu-demo /tmp/workspace-read-check.json
```
