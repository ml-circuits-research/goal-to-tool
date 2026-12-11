# Grounded fact sharing experiment

The four provider families declare the same immutable snapshot capability. The
existing state key already merges those declarations by source, revision, and
snapshot. In an engine run, one family and four families each had one active
snapshot capability fact. The experiment keeps that representation and its
provenance intact.

The ordinary reactive planner can reuse a successful match for a fully grounded
prerequisite within one search invocation. This applies only where the fact
index returns a single candidate and the installed catalog declares no tool or
rule producer for the concept. The search retains the original fact ID as proof
support and creates a separate proof leaf for each use. Missing matches, multiple
candidates, and concepts with declared producers follow ordinary search.
The reuse table holds at most 4,096 fact IDs and is discarded when the
invocation returns. Global search and secondary frontier searches keep their
existing behavior.

Enable explicitly with this preference in the planning context.

```sop
@sharing semantic-goal.preference concept="planning" property="grounded-fact-sharing" theme="true"
```

The default is off. The first comparison against a matching fact still consumes
one expansion. Reuses avoid that comparison and appear separately as
`sharedGroundedFacts` in search assessments. A reuse still takes agenda work.
Deadline, depth, and ancestor checks apply before reuse. The per-invocation
expansion cap stays fixed.

## Paired guarded matrix

Run the unchanged fixture and independent source evaluator with each setting.
Each cell runs three times. Use separate fresh output directories for the two
runs.

```sh
node scripts/typed-obligations-demo.mjs /tmp/qo-sharing-off off
node scripts/typed-obligations-demo.mjs /tmp/qo-sharing-on on
```

| Families | Records | Cap | Off → on | Maximum single search, off → on | Cumulative expansions, off → on | Median reused matches, on |
|---:|---:|---:|---|---:|---:|---:|
| 1 | 4–256 | 4,096 | Solved → solved in all four cells | 173 → 132 | 575 → 481 | 94 |
| 2 | 16 | 4,096 | Solved → solved | 1,311 → 1,014 | 3,062 → 2,414 | 648 |
| 3 | 16 | 4,096 | Budget → solved | 4,096 → 4,024 | 4,100 → 9,227 | 2,582 |
| 3 | 16 | 15,000 | Solved → solved | 5,081 → 4,024 | 11,809 → 9,227 | 2,582 |
| 4 | 16 | 15,000 | Budget → solved | 15,000 → 12,376 | 15,005 → 27,568 | 7,486 |
| 4 | 16 | 4,096 | Budget → budget | 4,096 → 4,096 | 4,101 → 4,101 | 2,855 |

Each solved cell finished three out of three runs and matched the independently
evaluated winners, date and empty-set result. The newly solved runs made nine
tool calls each. Budget exits made one call and did not establish the terminal
goal. Cumulative expansions can exceed the cap because replanning starts a
new search after an observation.

On Node v22.23.2, the three-family cell that solved in both arms at cap 15,000
had median elapsed time of about 451 ms off and 430 ms on. The newly solved
four-family cell took about 973 ms on. The off arm stopped at its budget after
about 449 ms, so those times describe different outcomes. Three repeats are
enough for the fixture outcome check and provide only a rough timing estimate.
This is a native search experiment on fixed generated sources. It measures
neither natural-language admission nor public answer quality.
