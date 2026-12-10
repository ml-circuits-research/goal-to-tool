# Selected structured tables

This optional skill executes read-only cell lookups, column projections and bounded counts against one explicitly selected immutable table. The table schema supplies field names, aliases, types and the record identity column. The original checked semantic-goal circuit supplies the source, fields and restrictions. The skill does not interpret the question string.

The existing reasoning catalog can execute finite projections and joins, and the SQLite knowledge store can query persistent facts. This skill uses the same read-tool contracts and native prerequisite planning for a selected transient source. It does not require SQL, persistence or an external service.

## Integration

```js
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {
    createTableSource, groundTableQuery, structuredTableTools, tableIntentRouting
} from './index.mjs';

const table = await createTableSource({
    id: 'garden',
    title: 'Garden table',
    record: 'seedling',
    identity: 'plant',
    columns: [
        {id:'plant', label:'Plant', type:'text'},
        {id:'shelf', label:'Shelf', type:'integer'}
    ],
    rows: [
        {id:'fern', cells:{plant:'Fern', shelf:7}},
        {id:'sage', cells:{plant:'Sage', shelf:3}}
    ]
});
const compiled = installIntentRoles(buildToolCatalog(structuredTableTools),tableIntentRouting());
const session = createThinkingSession({
    definitions:structuredTableTools, compiled, context:{table}
});
const sop = '@g semantic-goal.query concept="shelf" possessor="Fern" source=$s\n' +
    '@s semantic-goal.query concept="table" property="garden"';
const plan = groundTableQuery(sop,{table});
const answer = await session.submitText(plan.requestText);
```

For a larger catalog, add the tool definitions and append `tableIntentRouting()` to the raw routing SOP before the host’s single `installIntentRoles` call. Grounding requests the desired `answer.selected-table` intent. The default routing fragment assigns one provider, and `tableIntentRouting({provider})` can bind a different compatible registered read provider. The skill does not rank multiple equivalent table providers.

`context.table` accepts the exact source or a synchronous getter for a currently selected source. Every tool rechecks the source ID and version. A host should supply only a complete original reading with one goal and no unread text. The host remains responsible for handling material omitted by the language reader, selecting a source, and preserving explicit requests to read a passage or execute another task.

## Query and provenance

- A source uses an exact schema-supplied ID or title in a source or location role. A reference can express the title as a nominal head with one modifier or proper name. Foreign or competing source roles decline.
- A record concept plus named columns requests a projection. A column concept with a possessor requests the cell for the matching row identity. The supported direct list, existential and possessive frames use the same validated role checks.
- Referenced constraint wires support conjunctive exact matches on text, integer, Boolean and ISO calendar dates, and inclusive integer bounds. Text comparisons use NFC normalization, surrounding-space removal and case folding. The output retains exact stored cell values. Count requests return the cardinality of all eligible rows, including zero.
- Competing identities stop with a partial observation and a discriminating column label when available. A corrected circuit can add another filter. Bounded projections over more than 24 matching rows also stop and ask for narrowing.
- Table inputs have at most 24 columns and 256 rows with unique row IDs, explicit known scalar cell types, and bounded labels and text values. Each successful projection returns at most four columns. Receipts include the SHA-256 source version and original row and column IDs. The verifier recomputes the entire eligible set before returning cells or a count. Terminal list/cell evidence includes the exact cell value. Count evidence includes the matching row IDs and filter column IDs.
- The operations currently exclude sorting, joins, arithmetic aggregation beyond count, arbitrary comparison, writes, continuation from free text and unrelated table scopes.

## Optional host-selected scope

If the user has separately selected one immutable table in the host, the host can pass `allowSelectedSource:true` at both grounding and in trusted session context. This permits a direct cell query with a unique column and exactly one row matching its identity even when the circuit lacks an explicit source. Both zero and multiple identity matches decline. The option never replaces an explicit or competing source. It also declines count, list, extra filters, unverified column names and writes. The resulting plan and terminal receipt carry `sourceAuthorization:"host-selection"` and the unchanged original circuit. Keep this option disabled in strict mode and in sessions without an affirmative table selection. Any explicit foreign context visible in original text or syntax remains a host-side veto.

## Validation

```sh
node --test skills/structured-table/structured-table.test.mjs
node skills/structured-table/live.mjs "$DEMO"
node skills/structured-table/live.mjs "$DEMO" --selected-source
```

The typed circuit matrix spans 12 independently authored table schemas and 240 checks. It contains 168 expected successful reads and counts, 24 informative terminal stops, and 48 rejected circuits. All grounded cases execute through an actual native ThinkingSession with the inspect, filter and read prerequisite chain. The matrix repeats 20 semantic constructions across the 12 schemas, so it measures schema transfer at the circuit boundary. Separate tests cover stale selection, forged prerequisite evidence, malformed schemas, capacity, and rebinding to another compatible provider.

The live probe uses rVSS and brainVSS independently on an authored two-row garden table. It freezes the same four natural questions for each reader, including a foreign-source rejection. It executes the three supported results through the native planner after obtaining the original semantic goal. This tests the reader-to-tool contract separately from a full host evaluation. The Node fixture uses demo `771c5de` with local model assets and Node v22.23.2.
