# Declarative retained path search

The original retained path solver can be reached through a declarative
SOP skill once the validated request includes an exact, typed graph.
This directory contains an opt-in catalog fragment and a test through
the unchanged ThinkingSession. The Pages host still lacks the trusted
graph that would make this skill executable from an English request.

## What the English readers provide

On December 10, 2026, I ran the nlu-demo Node entry from
`f211fe643b0b8b9b40f946fa60494243fbb3905d` with spelling disabled. Both
readers accepted “Find a path from Alpha to Delta on the city map” as an
English input but returned a grounding failure. brainVSS emitted this
circuit:

```sop
@g1 semantic-goal.query concept="find" agent=assistant theme=$q1 location=$q2 destination="Delta"
@q1 semantic-goal.query concept="path" source="Alpha"
@q2 semantic-goal.query concept="map" property="city"
```

rVSS placed `destination="Delta"` on `q1`. Both circuits name or
describe an instrument indirectly as a location. Neither supplies
the graph’s node set, directed edges, or costs. The host has no
selected graph source that could resolve that description. A longer
brainVSS prompt stating the node list and two directed connections
also lost edge endpoints in its semantic circuit. Guessing topology
from the node names or reparsing unresolved user text would alter the
request.

Both readers attach the English superlative in “Find the shortest path”
as `most="short"`. The existing exact shortest-path skill expects
`property="shortest"` on the path, and a structured graph. Its separate
tool remains the route for a minimum-cost guarantee. The retained solver
returns a checked path with `optimal:false`, so the fragment excludes
both forms of the shortest-path modifier rather than relabeling a
checked path as optimal. [Existing shortest-path skill](../../catalog/default/skills.sop#L66) · [Retained solver](../../tools/default/guidance.mjs#L114)

## What the fragment establishes

The existing skill grounder projects named semantic roles and can decode
pre-existing structured value references. It cannot look up a named
application graph or split an opaque board ID into data. This fragment
projects only a graph already present as the `instrument` of the
validated circuit. The instrument's `theme` is a typed list of node IDs
and its `topic` is a typed list of exact `{from, to, cost}` edge records.
Both observed endpoint placements project the identical typed request.
The fixed one-expansion slice limit is declared in SOP; remaining
planner limits and the frontier certificate come from the MVP engine.

The test submits the request through `answer.progress-cnl`, then
submits `Continue.` through the same ThinkingSession. It checks the
same retained task ID, one expansion per incomplete slice, fresh
operation IDs, and the exact path and cost. When the destination is
already at the head of the frontier, the final slice may verify the
path with zero additional expansions. The other tests verify abstention
for missing or descriptive boards, no fallback for shortest-path intent
or an unread condition, and exact unchanged grounding of the original
shortest-path request with this fragment present.
[Catalog](catalog.sop) · [Tests](retained-search.test.mjs) · [MVP continuation](../../lib/thinking-session.mjs#L147)

A host can use the fragment when the session already exposes an
explicitly selected, validated and immutable graph. The host needs
the selected graph identity, the whole validated semantic request,
and a complete match of its board reference and endpoints before
attaching the value carriers. It can then submit the typed request
through the existing session and leave continuation to the MVP
frontier. Both qualification and graph validation must precede that
step. No English syntax recovery, board chooser, default graph,
production wiring or reinterpretation of shortest-path questions is
included in this isolated branch.

Run `node --test skills/retained-search/retained-search.test.mjs tests/v8-thinking-chat.test.mjs`
from the goal-to-tool checkout. The first file is the scoped declarative
experiment; the second exercises the original MVP continuation contract.
