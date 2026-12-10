# Motor simbolic semantic-goal — versiunea 8

Bibliotecă ES Modules pentru bucla semantic-goal → planificare → circuit de apel → observație semantic-goal → actualizare → replanificare. Nu folosește LLM în buclă. Intrările, cataloagele, regulile, preferințele, observațiile, checkpointurile și protocolul depozitului extern sunt exprimate în SOP. Schema upstream semantic-goal este păstrată nemodificată.

Pentru utilizare imediată, citește [ghidul demo-ului de chat](guides/chat-demo.md), apoi [reviewul v8](review/version-8.md).

Versiunea 3 implementează prospețime și exhaustivitate, planificare globală cu efecte conflictuale, reluare după restart și cunoaștere externă indexată. Exemplele și testele disting modificarea reală a simulatorului de ceea ce agentul a confirmat.

Versiunea 4 consolidează calea critică, introduce căutare regresivă best-first, A* cu stări persistente, fapte nominale SOP și un adaptor SQLite tranzacțional real. Măsurătorile sale sunt istorice și au limite explicite.

Versiunea 5 adaugă procedura executabilă de cunoaștere: pachete SOP/CSV, mapări explicite, proveniență per fapt, preview și import atomic condiționat de conținut și snapshot, verificări de query și demonstrații de compunere. Adaugă bugete de examinare și deadline/anulare la granița adaptoarelor. 

Versiunea 6 adaugă sesiunea conversațională, căutarea limitată de reinterpretări, întrebări CNL engleze, diagnostice concrete și bindinguri pentru funcții/comenzi existente. Corectează verificarea tipurilor locale, identitatea operațiilor, distincția lexicală `asked` și invalidarea contextului după execuție.

## Nou în versiunea 8: dialog tolerant și verificarea demo-ului

V8 consolidează traseul conversațional: cere câmpurile lipsă sau greșit tipate înaintea apelului, acceptă răspunsuri `semantic-goal.answer`, tratează succesiv greșelile de concept și omisiunile, păstrează contextul și clarificările după restart și raportează corect bugetul, progresul și efectele suspendate. Catalogul implicit rămâne la 100 de tooluri. Nu schimbă modelul neuronal sau schema upstream.

**Începe cu [ghidul pentru demo de chat](guides/chat-demo.md) și [reviewul v8](review/version-8.md).** Ghidul separă toleranța implementată de cazurile care necesită o traducere semantică mai bună ori cunoaștere de domeniu. Cele 20 de scenarii din `chat-fluency-demo` păstrează cereri, întrebări și execuții SOP.

## Păstrat din versiunea 7

Biblioteca implicită are **100 de tooluri implementate**, verificate prin 131 de apeluri reale. Adaugă logică, abducție, inducție, calcule, grafuri, constrângeri, introspecția conversației și ghidarea căutării. Sesiunea poate păstra o frontieră între răspunsuri și după restart. Modelul `intuition-relevance` este antrenat pe CPU, evaluat față de baselines și folosit în demonstrații; rezultatele complete și limitele concluziilor sunt documentate.

Începe cu [biblioteca de 100 de tooluri](default-tools/README.md), [reviewul v7](review/version-7.md), [modelul de relevanță](intuition/README.md) și [măsurătorile pe un milion de fapte](review/performance-v7.md). Istoricul versiunilor de mai sus descrie mecanismele păstrate din iterațiile anterioare.

## Pornire

Versiunea 8 verificată cu Node 24.22.3, Linux x64 (`node:sqlite` disponibil). Nu este necesară instalarea unor pachete. V4 fusese măsurată separat cu Node 22.16.0; numerele versiunilor nu reprezintă un benchmark comparativ pe aceeași platformă.

```sh
node --test tests/*.test.mjs
node scripts/chat-fluency-demo.mjs
node scripts/default-tools-demo.mjs
node scripts/thinking-demo.mjs
node scripts/intuition-evaluate.mjs
node scripts/tool-bindings-demo.mjs
node scripts/dialogue-demo.mjs
node scripts/dialogue-history-demo.mjs
node scripts/precedence-demo.mjs
node scripts/availability-demo.mjs
node scripts/serve.mjs
```

Pentru biblioteca v8 și progres între ture, deschide **`http://127.0.0.1:8080/browser/thinking.html`**. Pentru exemplele de conversație și clarificări v6, deschide **`http://127.0.0.1:8080/browser/dialogue.html`**. Poți modifica cererea și contextul SOP, inspecta întrebarea CNL, alege o interpretare și vedea apelurile reale, originalul, circuitul efectiv și istoricul. Cele șase preseturi folosesc același API de sesiune și același motor; încărcarea unui preset deschide o conversație nouă.

Demonstrația anterioară rămâne la `http://127.0.0.1:8080/browser/index.html`. Interfața rulează același nucleu ca Node și are 38 de scenarii. Scenariul implicit arată migrarea bazei de date înaintea pornirii serviciului. SQLite și jurnalul pe disc rulează în Node; browserul are client HTTP pentru depozit și adaptor IndexedDB pentru jurnal. Aceste adaptoare se furnizează explicit de către gazdă.

## Ordinea recomandată de lectură

| Întrebare | Document |
|---|---|
| Cum pornesc demo-ul de chat și ce toleranță are? | [Integrarea chatului](guides/chat-demo.md) |
| Ce s-a implementat și consolidat în ultimul review? | [Review v8](review/version-8.md) |
| Care sunt cele 100 de capabilități și contractele lor? | [Catalogul implicit](default-tools/README.md) |
| Cum păstrează progresul între ture? | [Sesiunea de gândire](architecture/thinking-session.md) |
| Ce euristici și bugete sunt implementate? | [Ghidarea rezolvării](default-tools/guidance.md) |
| Ce cercetări au ghidat proiectarea? | [Problem solving și metacogniție](research/human-problem-solving.md) |
| Cum este antrenat și verificat modelul neuronal? | [Intuition-relevance](intuition/README.md) |
| Cum colectez date și reantrenez offline? | [Procedura de colectare](intuition/collection.md) și [skillul](../skills/sop-train-intuition/SKILL.md) |
| Cum recuperez un lot relevant dintr-un store mare? | [Retrieverul extern](architecture/relevance-at-scale.md) |
| Ce latențe au fost măsurate pe CPU? | [Performanță v7](review/performance-v7.md) |
| Cum gestionează discuția și cererile imperfecte? | [Sesiune și reinterpretări](dialogue/README.md) |
| Cum găsește rezultate și cereri în istoricul discuției? | [Tooluri pentru istoricul conversației](dialogue/history-tools.md) |
| Cum explică blocajele și progresul? | [Diagnostice bazate pe dovezi](dialogue/diagnostics.md) |
| Cum integrez o funcție sau comandă existentă? | [Procedură de authoring](tools/authoring.md) și [bindinguri](tools/bindings.md) |
| Există un exemplu nou descris independent? | [Problema de precedență](tools/precedence.md) |
| Cum integrează un coding agent cod și date într-un domeniu nou? | [Disponibilitate pe intervale, import și compunere](knowledge/availability/README.md) |
| Cum adaug cunoaștere utilizabilă? | [Procedura, schemele și exemplul](knowledge/README.md) |
| Cum instruiesc un coding agent? | [Skill SOP Knowledge Authoring](../skills/sop-add-knowledge/SKILL.md) |
| Cum tratez importuri, timeout și reluări? | [Operare](operations/README.md) |
| Cum proiectez fapte de domeniu și contracte concise? | [Ghidul v4](guides/native-domain.md) |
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

- [Dialog și contexte](../examples/dialogue/catalog.sop): cereri ambigue, greșeli în concepte, valori lipsă, corectări și întrebări engleze.
- [Istoricul conversației](../examples/dialogue-history/catalog.sop): rezultate vechi recuperate prin tooluri, inspectarea cererilor și distincția dintre observații acceptate și respinse.
- [Funcții și CLI obișnuit](../examples/tool-bindings/bindings.sop): trei apeluri reale, proiectate în observații SOP.
- [Precedență și răspuns CNL](../examples/precedence/catalog.sop): ordonare topologică, ciclu și referințe invalide, prin aceleași bindinguri.
- [Disponibilitate pe intervale](../examples/availability/catalog.sop): normalizare, alegerea primului interval suficient și răspuns CNL; [pachetul de date](../examples/availability/manifest.sop) demonstrează aceeași compunere după importul verificat.

- [Fișiere și comenzi](../catalog/tools.sop): 20 de scenarii, cu calcule, transformări, conflicte și reconciliere.
- [Workspace și abonamente](../examples/workspace/catalog.sop): 5 scenarii cu reguli auxiliare și stare API.
- [Deployment](../examples/global/catalog.sop): 5 comparații între planificare globală, reactivă, contradicție și schimbarea mediului.
- [Inventar](../examples/knowledge/catalog.sop): 8 scenarii de prospețime, paginare, exhaustivitate și erori de protocol.
- [Configurații structurate](../examples/structured/catalog.sop): intrare validă și invalidă, cu recorduri, liste și restricții de tip.
- [Restart](../examples/restart/catalog.sop): proces închis după un efect ne-idempotent, apoi reconciliere într-un proces nou.
- [Cunoaștere de mentenanță](../examples/knowledge-authoring/manifest.sop): surse diferite, conversii explicite, reguli și compunerea toolurilor cu un import verificat.
- [Scalare](../runs/scaling/benchmark.sop): măsurători pe 50.000 de fapte.

Registrul [control-options.sop](../catalog/control-options.sop) este generat din definițiile implementate ale preferințelor. Celelalte scheme sunt în `schemas/`; codul în `src/`; documentația exclusiv în `docs/`.

## Regenerarea dovezilor

```sh
node scripts/build-default-catalog.mjs
node scripts/default-tools-demo.mjs
node scripts/thinking-demo.mjs
node scripts/intuition-evaluate.mjs
node scripts/intuition-collect-demo.mjs
node scripts/tool-bindings-demo.mjs
node scripts/dialogue-demo.mjs
node scripts/dialogue-history-demo.mjs
node scripts/precedence-demo.mjs
node scripts/availability-demo.mjs
node scripts/demo.mjs
node scripts/workspace-demo.mjs
node scripts/knowledge-demo.mjs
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
