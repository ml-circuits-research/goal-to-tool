# goal-to-tool

> **Obsolete (2026-12-13).** This repository is no longer developed. What serves the SOP wire machine was brought
> over to [sop-wireVM](https://github.com/ml-circuits-research/sop-wireVM): the streaming RDF importer and its store
> reader, the Wikidata property vocabulary, the knowledge-world catalog, the 60 reasoning tools, the FinQA audit,
> and the knowledge documentation. What came over, what stayed here and why:
> [Brought over from goal-to-tool](https://github.com/ml-circuits-research/sop-wireVM/blob/main/docs/vision/27-from-goal-to-tool.md).
> The code here remains readable at this commit.

Plan and execute typed tool calls from SOP semantic-goal circuits.

The [planning and tool contracts](AGENTS.md) apply to every change to the planner, intuition policy and tool catalog.

Requires Node 22.13 or later. Install with `npm ci`. Run `npm test`, `npm run verify`, and `npm run verify:nlu` to check behavior, package profiles, and the semantic-goal boundary. The last command uses the adjacent `soplang-nlu` checkout by default. Pass its path after `--` to use another checkout.

`npm run build` writes the browser runtime, tools, and knowledge modules to `dist/`. Serve the entire directory so browsers can resolve shared JavaScript modules and load SQLite WebAssembly. The same build packages the checked-in tools and declarative capability facts as ZIP files.

```js
import { createThinkingSession } from './dist/runtime.mjs';
import { loadToolZip } from './dist/tools.mjs';
import { openBrowserSqliteFactStore, loadKnowledgeZip, importKnowledgeZip } from './dist/knowledge.mjs';

const compiled = await loadToolZip(await (await fetch('./dist/default-tools.zip')).arrayBuffer());
const knowledge = await loadKnowledgeZip(await (await fetch('./dist/default-knowledge.zip')).arrayBuffer());
const knowledgeStore = await openBrowserSqliteFactStore({ catalog: knowledge.catalog });
await importKnowledgeZip(knowledge, { store: knowledgeStore });
const session = createThinkingSession({ compiled, runOptions: { knowledgeStore } });
```

- `goal-to-tool/knowledge/node` provides the persistent Node SQLite backend and SOP-over-HTTP adapter. `goal-to-tool/knowledge` provides the remote client, ZIP loader, and lookup strategies.
- Browser SQLite opens in memory. Use `store.exportDatabase()` and reopen with `{ database: bytes, catalog }` to persist a snapshot in host storage.
- Default task lookup searches backward through tool prerequisites and rule premises. Pass `knowledgeStrategy` through `runAgent` or the session's `runOptions` to select another bounded task lookup strategy.
- Zip packages contain a SOP manifest, a catalog, and declared SOP or CSV datasets. Use `previewKnowledgeZip` and pass its `digest` and `snapshot` as `expectedDigest` and `expectedSnapshot` when review and import are separate.
- Run `node scripts/serve.mjs` to open the local browser demos. See the [documentation](docs/README.md) for authoring and execution.

- The tool bundle includes a declarative catalog for grounding validated NLU circuits. Use `createSkillGrounder({ catalogText: compiled.skillsText })` from the tools bundle before submitting a supported request to the session.
- The package loaders accept the upstream-compatible catalog and knowledge profiles. See [SOP interchange](docs/reference/interchange.md) for validation and conversion.

For SQLite capability discovery, load `conversation-tools.zip` and `conversation-knowledge.zip` using the same loaders. Import `conversationToolDefinitions` from the tools module and pass it as `definitions` to the grounder and session. The resulting `knowledge.list-capabilities` tool reads actual rows from the supplied knowledge store and accepts exact family or name filters.

Load `conversationToolDefinitions` from the tools module for the extended tool bundle. Pass `createThinkingSession` a `historySource` callback to summarize visible turns even when no engine task was accepted. Each completed row needs a positive increasing `order` and a `status`. It may include visible `text`, validated semantic-goal `original` or `effective` circuits, and a unique `engineTurn` (or ordered `engineTurns` for a compound request) pointing to the internal archive. Only the internal archive supplies observations and clarification exchanges. The callback is read once per execution turn. Keep host history in host storage when restoring a session.

`loadIntuitionZip` from the runtime module loads the model in `intuition-relevance-v3.zip`. Pass it as `intuitionModel` to select this ranker explicitly. The model archive includes the training record and comparison. Review the [scope and measured results](docs/intuition/experiment-v3.md).

Run `npm run build && npm run smoke` to exercise the built bundles with Node SQLite and Chromium WebAssembly SQLite. Set `BROWSER_BIN` to use another Chromium executable, or pass `-- --node-only` to run the Node leg.
