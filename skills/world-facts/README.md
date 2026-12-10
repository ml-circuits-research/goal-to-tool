# Source-attributed world facts

This optional, read-only skill packages 398 entities, 23 typed slots, and 3,021 values from the animals, shapes, and colours knowledge worlds. The deterministic ZIP is 47,925 bytes. The three included derived values have derivations that can be replayed against the selected hand-core shape assertions.

The build opens the pinned upstream schema registry, follows slot inheritance, and checks the projected package against the actual slot types and multiplicity. It reuses the selected worlds’ `core.word` aliases. Additional query frames, lexical forms, and epistemic labels are all declared in [projection.sop](projection.sop). Every returned value carries its original SOP wire ID, exact shard line URL, revision, license, and applicable derivation or model-authorship marker. [Attribution](ATTRIBUTION.txt) · [Upstream license](https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/3b2deebd85aa6ca070b7dc2ce94ff775fc891658/LICENSE)

## Host integration

```js
import {
  groundWorldFact, loadWorldFactsZip, worldFactTools
} from './skills/world-facts/index.mjs';

const worldFacts = await loadWorldFactsZip(zipBytes);
const session = createThinkingSession({
  definitions: [...hostDefinitions, ...worldFactTools],
  context: {...hostContext, worldFacts}
});
const plan = groundWorldFact(semanticGoalSop, {store: worldFacts});
if (plan.status === 'grounded')
  await session.submitText(plan.requestText);
```

Ship `assets/world-facts.zip` alongside the host bundle. The current loader also reads the earlier ZIP with camelCase serialized provenance keys. JavaScript receipts use the same fields with either archive. Load it once per host and reuse the returned immutable store. Ground only the complete validated question, after more specific local or user-supplied-source routing. The request carries the original SOP, so execution repeats the same projection and records the matched frame, canonical entity and attribute. `answerWorldFact(sop, {store, signal})` exposes the same read-only lookup directly.

The grammar supports exact entity attributes, typed counts and property questions, and selected verb and comparison frames. Conditions, exact quantity qualifiers, unrelated goals, and ambiguous bindings abstain. Typical animal properties are marked typical and model-authored wherever the upstream row says so. A missing property gives an unknown response; it does not assert a negative or a universal fact. Colour-wheel values follow the source’s convention. The skill currently covers scalar or set-valued properties of a single entity.

## Reproduce

```sh
node skills/world-facts/build.mjs /tmp/world-facts.zip ../sop-knowledge-worlds
cmp /tmp/world-facts.zip skills/world-facts/assets/world-facts.zip
node --test skills/world-facts/world-facts.test.mjs
node skills/world-facts/evaluate.mjs brainvss
```

The upstream checkout must be at revision `3b2deebd85aa6ca070b7dc2ce94ff775fc891658`. The builder reads revision-controlled content and requires no network. The independently frozen diagnostic uses the adjacent nlu-demo checkout’s packaged reader. [Held-out protocol](PROTOCOL.md)

## Frozen diagnostic

The archived brainVSS reader and the frozen implementation passed 13 of 18
original cases. Six of ten intended answer cases returned the expected value,
two of three intended unknowns abstained, and all five scope controls stayed
unmatched. One expected unknown was wrong in the preregistration. The source
does list eight edges for a pyramid, and the system returned the source-backed
value. Counting that corrected gold gives 14 of 18.

The four intended answers left unmatched were a cuboid’s vertices, broader
shapes for a pentagon, the colour-wheel opposite of blue, and a darker shade
of pale blue. The reader emitted `vertice` for the first. The remaining three
semantic forms fell outside the frozen projection. The selected CC0 hand-core
assertions also omit the pentagon ancestry premise, so broader-shape retrieval
would remain unknown for it in this package. No fixture or rule was changed
after scoring.

Archive SHA-256
`cd2b282c2d51214b240df22b6a193f1f420271918c9718908d761d379dbada81`.
