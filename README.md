# goal-to-tool

Plan and execute typed tool calls from SOP semantic-goal circuits.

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

For SQLite capability discovery, load `conversation-tools.zip` and `conversation-knowledge.zip` using the same loaders. Import `defaultTools` and `knowledgeTools` from the tools module, combine them in `definitions`, and pass `definitions` to the grounder and session. The resulting `knowledge.list-capabilities` tool reads actual rows from the supplied knowledge store and accepts exact family or name filters.
