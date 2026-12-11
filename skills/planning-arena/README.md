# Native scalar planning arena

A complete finite world exists before any episode is selected. Each world
has two private indexed measurements per entity, declared scalar source
reads, affine transformations, and joins. Alternatives can compute the
same quantity by different routes. Other declared operations produce
valid yet irrelevant results, or require unavailable calibration evidence.
Some worlds disable an adapter, prohibit a provider through policy, or
supply a schema-valid but semantically wrong terminal receipt.

The planner receives the full SOP catalog, one fixed semantic-goal circuit,
and any scoped initial observation for that entity. The source values
otherwise enter execution only through an actual invocation. The generator
does not add an episode-specific tool path, terminal value, or preferred
sequence. Source, provider and entity identifiers are distinct across the
specified seed ranges. Private values come from a separate deterministic
stream. No natural-language reading, public benchmark data, or external
training corpus is involved.

The independent oracle evaluates terminal values from finite reference
formulas and checks concept, source, revision, entity, and value against
the visible final native fact. Its forward shortest-path calculation
enumerates reachable subsets of established facts using all permitted
truthful alternatives. A common supporting fact is bought once. The
oracle returns the attainable cost and value. It supplies no reference
plan to the planner or hint. A wrong value can satisfy a tool schema
without qualifying as a verified episode. A source miss or search budget
exit is censored and never becomes a negative label for a plan or global
absence. The fixture tests include a changed source revision and observed
value while preserving the same catalog and high-level goal, and verify
an independent common-prerequisite cost.

## Fixed experiment

The [machine-readable assessment](assessment.sop) records one Node
run over 45 worlds with seeds in three disjoint ranges. There are 270
unique episodes and 162 additional paired hint replays. All alarms and
policy/adapter restrictions are properties of the world before goal
selection. The cap of 96 expansions per invocation is fixed across arms.

- The fit split uses 18 starter topology worlds. Eight schemes come
  from independently verified recurring witness shapes in this split.
  Structural frequency determines the library order and no dev outcomes
  select a scheme.
- The dev split uses 18 separate worlds with equivalent topology
  families, disjoint source/provider/entity IDs, different values and
  cost draws.
- The structural split uses nine additional worlds. Its 18 reconvergent
  targets require a fork with shared support followed by another join.
  That target topology is absent from the fit worlds. Other targets in
  those worlds still exercise related, previously seen structures.

| Split | Episodes | Verified off → on | Incorrect off → on | Source misses off → on | Cumulative expansions off → on |
|---|---:|---:|---:|---:|---:|
| Fit | 108 | 78 | 6 | 24 | 2,853 |
| Dev | 108 | 78 → 78 | 6 → 6 | 24 → 24 | 2,784 → 2,785 |
| Structural worlds | 54 | 37 → 37 | 2 → 2 | 15 → 15 | 2,898 → 2,930 |
| Held-out reconvergent targets | 18 | 12 → 12 | 0 → 0 | 6 → 6 | 1,773 → 1,773 |

The reconvergent row is a subset of the structural-world split. No
exceptions or budget exits occurred at the main cap. Every verified
completion in either arm matched the independent optimum. The separately
tested one-expansion cap produced a budget-censored episode. The hint
changed no verified outcomes. Dev median engine time was 4.0 → 4.3 ms
and throughput was about 238 → 205 episodes per second. Structural-world
median time was 4.4 → 5.5 ms and throughput was 216 → 169 episodes per
second. The hint produced zero positive branch scores for the held-out
reconvergent targets, and its projection still incurred overhead.

The unassisted runs produced 193 independently verified trajectories.
The miner extracted 174 of those, including three out of 12 verified
reconvergent targets. Across these extracted traces there were 17
distinct typed DAG shapes and 16 operator signatures. Fit and dev each contribute 13 shapes and 13 signatures. Structural worlds
contribute nine shapes and 12 signatures, with one shape and six signatures
among the reconvergent targets. Only the 78 verified fit trajectories are
eligible for future fitting. Of those, 73 supported extraction. Dev and
structural trajectories are evaluation evidence. Repeated renamed examples count as
trajectories and do not increase the operator count. These numbers
describe a finite scalar curriculum. They provide no evidence of
improved language admission or broad search acceleration.

From the toolkit root, run:

```sh
node --test skills/planning-arena/arena.test.mjs
node scripts/planning-arena.mjs --sop
node scripts/planning-arena.mjs /tmp/new-verified-arena-episodes.jsonl
```

The optional new file contains verified unassisted synthetic trajectories
with actual requests, accepted observation traces, and bounded schema
metadata when available. Each record retains its split and fit eligibility. It contains
neither censored nor incorrect episodes. Schema hints use only the fit
split in the same process. Attachment to ordinary chat and model fitting
are outside this stage.
