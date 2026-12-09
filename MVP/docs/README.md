# Motor simbolic semantic-goal — versiunea 3

Bibliotecă ES Modules pentru bucla semantic-goal → planificare → circuit de apel → observație semantic-goal → actualizare → replanificare. Nu folosește LLM în buclă. Intrările, cataloagele, regulile, preferințele, observațiile, checkpointurile și protocolul depozitului extern sunt exprimate în SOP. Schema upstream semantic-goal este păstrată nemodificată.

Versiunea 3 implementează prospețime și exhaustivitate, planificare globală cu efecte conflictuale, reluare după restart și cunoaștere externă indexată. Exemplele și testele disting modificarea reală a simulatorului de ceea ce agentul a confirmat.

## Pornire

Verificat cu Node 24.22.3. Nu este necesară instalarea unor pachete.

```sh
node --test tests/*.test.mjs
node scripts/serve.mjs
```

Deschide `http://127.0.0.1:8080/browser/index.html`. Interfața rulează același nucleu ca Node și are 38 de scenarii. Scenariul implicit arată migrarea bazei de date înaintea pornirii serviciului. SQLite și jurnalul pe disc rulează în Node; browserul are client HTTP pentru depozit și adaptor IndexedDB pentru jurnal. Aceste adaptoare se furnizează explicit de către gazdă.

## Ordinea recomandată de lectură

| Întrebare | Document |
|---|---|
| Ce s-a implementat și consolidat? | [Review v3](review/version-3.md) |
| Cum se leagă scopul, cunoașterea și toolurile? | [Modelul](architecture/model.md) |
| Cum descriu un tool și semantica sa? | [Ghidul toolurilor](guides/tool-authoring.md) |
| Cum controlez comportamentul prin cerere? | [Preferințe semantic-goal](guides/preferences.md) |
| Cum cer date recente sau o căutare completă? | [Prospețime și exhaustivitate](guides/freshness-and-coverage.md) |
| Cum rezolv obiective care se pot invalida reciproc? | [Planificare globală](architecture/global-planning.md) |
| Ce se întâmplă după oprirea procesului? | [Persistență și reluare](architecture/persistence.md) |
| Cum selectez și încarc cunoașterea dintr-o bază mare? | [Indexuri, SQLite și inferență incrementală](architecture/storage.md) |
| Cum urmăresc apropierea de scop? | [Obligații și dovezi](architecture/progress.md) |
| Ce algoritmi execută bucla? | [Algoritmul](architecture/loop.md) |
| Ce scheme trebuie respectate? | [Referința](reference/schemas.md) |
| Ce a fost verificat? | [Raportul verificării](review/verification.md) |

## Cataloage și execuții

- [Fișiere și comenzi](../catalog/tools.sop): 20 de scenarii, cu calcule, transformări, conflicte și reconciliere.
- [Workspace și abonamente](../examples/workspace/catalog.sop): 5 scenarii cu reguli auxiliare și stare API.
- [Deployment](../examples/global/catalog.sop): 5 comparații între planificare globală, reactivă, contradicție și schimbarea mediului.
- [Inventar](../examples/knowledge/catalog.sop): 8 scenarii de prospețime, paginare, exhaustivitate și erori de protocol.
- [Configurații structurate](../examples/structured/catalog.sop): intrare validă și invalidă, cu recorduri, liste și restricții de tip.
- [Restart](../examples/restart/catalog.sop): proces închis după un efect ne-idempotent, apoi reconciliere într-un proces nou.
- [Scalare](../runs/scaling/benchmark.sop): măsurători pe 50.000 de fapte.

Registrul [control-options.sop](../catalog/control-options.sop) este generat din definițiile implementate ale preferințelor. Celelalte scheme sunt în `schemas/`; codul în `src/`; documentația exclusiv în `docs/`.

## Regenerarea dovezilor

```sh
node scripts/demo.mjs
node scripts/workspace-demo.mjs
node examples/global/run.mjs --write
node examples/knowledge/run.mjs
node examples/structured/run.mjs --write
node examples/structured/run.mjs --invalid --write
node examples/restart/run.mjs --write
node scripts/storage-benchmark.mjs
node scripts/build-schemas.mjs
node scripts/build-control-options.mjs
node scripts/verify-package.mjs
```

Operațiile din domeniile demonstrative se execută asupra unor lumi simulate cu stare. Testul de restart folosește procese reale și fișiere persistente; testele SQLite folosesc o bază de date reală și verifică protocolul HTTP. Integrarea unui serviciu extern de business se face prin adaptorul său, conform ghidului toolurilor.
