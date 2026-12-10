# English definitions

The dictionary tool reads a ZIP compiled from the `k.words` circuits in
sop-knowledge-worlds. It retains 29,520 glosses for 11,619 headwords, their parts
of speech, sense numbers, original wire identifiers and source attribution.
The site loads this archive only on the first definition lookup.

“What is a compass?”, “Define compass.” and “What does compass mean?” illustrate
the supported frames. The adapter requires agreement between the semantic goal
and the full requested term. Modifiers stay part of the lookup. If a word has
multiple recorded senses the tool displays up to three with their common source.
The selected word list and sense count are limited by the source world.

To refresh the archive, run the following command from goal-to-tool.

```sh
node skills/lexicon/build.mjs ../sop-knowledge-worlds
node --test skills/lexicon/parity.test.mjs
```

The archive includes the original WordNet license and the source Git revision.
The packaged snapshot is sufficient for ordinary builds.
[Lexical world](https://github.com/ml-circuits-research/sop-knowledge-worlds/tree/3b2deebd85aa6ca070b7dc2ce94ff775fc891658/docs/worlds/k.words),
[source and license](https://github.com/ml-circuits-research/sop-knowledge-worlds/blob/3b2deebd85aa6ca070b7dc2ce94ff775fc891658/sources/wordnet/SOURCE.md).
