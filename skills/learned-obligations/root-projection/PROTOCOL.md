# Generic typed root projection protocol

The test suite covers one new composition family. Its goal is cardinality of the
intersection of two constrained sets. Each set uses the same class and different
numeric fields and minimums. This differs from the previous experiment, where
two counts were compared and the selected methods could only run below the
handwritten comparison root.

- [Frozen inputs](frozen.sop) contain 40 unique checked originals, at seeds
  2001–2040 with five contrasts each. The freeze identifies actual source
  rows and the unchanged catalog by digest for each episode. The world generator
  includes shared members, class-only and separate threshold-only distractors,
  and an empty intersection. The independent evaluator reads the checked
  original graph and scoped rows. Eligibility requires at least two distinct
  correct answers across source variants before any solver run.
- [Atomic declarations](atomic.sop) bind three exact query patterns to existing
  semantic effects (raw relation, numeric comparison and set intersection).
  They contain no provider IDs or multi-operation methods. The copied-in
  [learned library](../compression/selected.sop) is the same selected set and
  count archive from v4.
- The paired arms are the legacy v4 selected projector, the generic projector
  with atomic declarations alone, and the generic projector with both atoms
  and learned methods. They share rows, atomic providers, policies and budgets.
  Each episode rotates arm order. Caps stay at 20 calls, cost 20, 2,048
  expansions per native planner invocation, 64 solutions and depth 32.
- A verified episode requires a native solved state, an exact independent
  answer and no unaccounted original slots. A request is verified only if every
  contrast verifies. The threshold is at least 10 additional verified requests
  over both controls and zero false-verified outcomes. If projection is open,
  report unexpanded slots separately from native search stops.
- The evaluation records values, native status, time, expansions, native proof,
  fragment applications and source observation evidence. New method alternatives
  and public questions are outside scope.
