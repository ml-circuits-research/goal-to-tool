# Operare: importuri, execuții și recuperare

Acest ghid definește responsabilitățile gazdei pentru versiunea 6. Nucleul compilează și execută contracte explicite; gazda alege baza, adaptoarele, identitatea execuției și accesul la resurse. [Procedura cunoașterii](../knowledge/README.md) descrie pregătirea datelor și dovezile de utilitate.

## 1. Publicarea unui pachet

1. Păstrează sursa și catalogul exact folosite. Normalizează pe identități, unități și valori canonice.
2. Validează pachetul și importă-l într-o bază de staging izolată. Verifică interogările declarate și cererile de acceptare prin `runAgent`.
3. Rulează `preview` împotriva bazei țintă. Examinează inserările, actualizările, reobservările și respingerile. Preview nu modifică faptele sau generația; deschiderea unei baze inexistente poate crea fișierul și metadatele SQLite.
4. Aplică folosind exact `snapshot` și `digest` din preview. O schimbare a bazei sau a pachetului cere un preview nou. Autorizația deja dată pentru import este suficientă; această comparație nu este o nouă cerere de permisiune.
5. Verifică rezultatele după aplicare și păstrează raportul SOP. Verificările efectuate după commit nu fac rollback automat.

Politica implicită `reject-conflict` acceptă identități noi și reobservări mai recente ale aceluiași fapt din aceeași sursă; refuză schimbările valorii. `same-source-newer` permite înlocuirea unei stări diferite numai când sursa este aceeași și ambele observații au timpi cunoscuți strict ordonați. Niciuna nu arbitrează automat două surse distincte. Depozitul păstrează o singură dovadă canonică per identitate, nu o istorie completă a tuturor surselor.

Metodele vechi `importFacts`/`importSop` păstrează înlocuirea autoritară pentru compatibilitate. Procedura nouă folosește `importEntries` prin pachetul verificat. Nu expune endpointul demonstrativ `/import` ca serviciu public: acesta este un adaptor local pentru API-ul vechi, fără autentificare sau politici de ingestie ale unei aplicații.

## 2. Bugete și anulare

O cerere poate restrânge durata așteptării unui adaptor și numărul candidaților dintr-o pagină:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="pump-17" given=$timeout given=$scan
@timeout semantic-goal.preference concept="execution" property="call-timeout" quantity=2 unit="second"
@scan semantic-goal.preference concept="retrieval" property="max-examined" quantity=1000
```

Exemplul folosește [catalogul mentenanței](../../examples/knowledge-authoring/catalog.sop). `call-timeout` are implicit 30 de secunde și se aplică separat fiecărui apel de tool și fiecărui query extern. Gazda poate impune un plafon mai mic prin `limits.callTimeoutMs`. `runAgent({signal})` acceptă un `AbortSignal`; adaptorul primește propriul `call.signal`, propagat și la `fetch` de clientul magazinului extern.

La timeout/anulare se oprește așteptarea și se semnalează adaptorului. O citire se încheie cu `timeout` sau `cancelled`; răspunsul întârziat nu mai este integrat. O scriere sau o reconciliere neconfirmată se încheie cu `needs_observation`, păstrând identitatea necesară reluării. Nu se deduce din timeout că efectul nu s-a produs și nu se pornește imediat o scriere înlocuitoare.

Acest mecanism este cooperativ. Nu întrerupe un calcul JavaScript sincron, o interogare `DatabaseSync` deja începută sau un proces extern care ignoră anularea. Pentru termene ferme ale CPU, gazda trebuie să execute calculul într-un worker/proces cu control separat; oprirea lui nu anulează automat efectele externe. `onEvent` și operațiile jurnalului nu sunt încapsulate în același timeout. Nu este implementat un deadline universal al întregii cereri.

`max-examined` are implicit 10.000 de candidați per pagină; gazda poate reduce valoarea prin `limits.maxExamined`. Store-ul acceptă 1..1.000.000. Când fereastra de candidați se epuizează, o pagină poate fi goală și totuși incompletă. Cursorul avansează și continuarea păstrează snapshotul. O limită exact la sfârșit poate cere încă o pagină goală pentru a confirma finalul. Bugetul limitează candidații, nu toate instrucțiunile SQL sau latența discului. Limitele de pagini/fapte rămân separate.

## 3. Un proprietar al execuției

Configurează gazda astfel încât o singură instanță activă să execute un `executionId`. CAS-ul jurnalului previne salvarea peste o generație nouă; nu reprezintă un lease pentru toată durata apelului extern. Versiunea 6 nu implementează coordonare distribuită sau fencing.

Înainte de reluare după un timeout, stabilește că execuția veche nu mai controlează resursa sau că adaptorul poate reconcilia corect o operație încă în desfășurare. La retransmitere, păstrează aceeași identitate și aceleași argumente. O declarație `idempotent=true` trebuie susținută de serviciul real; nu este realizată automat de motor.

## 4. Recuperare și migrare

| Situație | Procedură |
|---|---|
| `stale_package` | Reîncarcă sursele, revalidează și generează preview pentru noul conținut. |
| `stale_snapshot` | Repetă preview asupra generației actuale; inspectează diferențele față de precedentul raport. |
| `import_conflict` | Pachetul nu a fost aplicat. Corectează sursa/maparea ori realizează arbitrajul explicit în afara importatorului. |
| `stale_cursor` | Reîncepe traversarea pe snapshotul nou; nu amesteca paginile vechi într-o afirmație de exhaustivitate. |
| `needs_observation` după scriere | Consultă starea/registrul operației originale, apoi reia cu ownership exclusiv și contractul de reconciliere. |
| Lock de jurnal rămas după crash | Verifică separat că procesul proprietar nu mai rulează. Păstrează checkpointul, apoi recuperează lockul conform procedurii gazdei. Nu șterge automat pe baza vârstei. |
| Catalog schimbat în timpul unei execuții | Identitatea checkpointului respinge reluarea. Migrarea cere o procedură separată sau o execuție nouă; nu modifica hashul pentru a forța acceptarea. |

Pentru backupul demonstrativ, oprește scrierile și închide conexiunile SQLite înainte de a copia fișierul bazei și checkpointurile. Nu copia doar fișierul principal al unei baze active presupunând că WAL nu contează. Testează restaurarea într-un director separat și verifică atât faptele, cât și reconcilierea operațiilor pending. Nucleul nu oferă un serviciu automat de backup.

Schimbarea unei chei `fact.key`, a sensului unei unități sau a structurii unui concept este o migrare semantică. Importul verificat nu o deduce. Pregătește un depozit nou cu noul catalog, convertește explicit faptele, execută verificările și schimbă referința aplicației într-un punct controlat. Importurile în multe pachete nu publică automat un snapshot atomic al întregului corpus.

## 5. Criterii pentru un pilot

Rulează `node --test tests/*.test.mjs`, `node scripts/knowledge-demo.mjs` și `node scripts/verify-package.mjs` pentru distribuția livrată. Acestea nu înlocuiesc testele adaptoarelor tale.

Pentru sarcina aleasă, verifică cereri noi cu același catalog, premise lipsă, invalidarea suporturilor, conflicte la import, timeout după efect, reluare și query-uri cu rezultat rar. Măsoară separat încărcarea, retrieval, inferența, planificarea, apelurile, checkpointurile și raportarea, cu configurația reală de persistență și concurență.

Rămân de implementat jurnalul durabil incremental, compactarea/evacuarea completă a memoriei active, coordonarea multiworker, publicarea atomică a unui corpus distribuit și `map` generic asupra colecțiilor. Versiunea 6 nu pretinde rezolvarea acestor puncte prin adăugarea de date.

## 6. Identități și sesiuni în v6

Un apel `runAgent` fără jurnal și fără `executionId` primește un identificator nou, bazat pe UUID. Două cereri independente nu mai refolosesc implicit `run_operation_1`. Cu jurnal, `executionId` trebuie furnizat explicit: identificarea unui checkpoint nu poate fi ghicită. Păstrează-l pentru reluarea aceleiași execuții; folosește alt identificator pentru un task nou.

`createDialogue` atribuie identități distincte turelor și tentativelor de reinterpretare. Exportul sesiunii este un document SOP separat de jurnalul executivului. Acesta păstrează contextul, preferințele, istoricul, întrebarea pending și identitatea execuției suspendate. Pentru reluarea unui efect incert sunt necesare atât sesiunea, cât și jurnalul original; o copie a conversației nu confirmă un efect extern.

Hostul salvează exportul sesiunii în depozitul său de încredere, la o graniță de observație sau întrebare. Formatul nu este un jurnal distribuit și nu autentifică singur cine a modificat fișierul. La restaurare se verifică schema, identitatea, catalogul, întrebările și păstrarea restricțiilor. CNL este regenerat din circuit, astfel încât textul afișat să nu poată rămâne în dezacord cu varianta executată.

Preferința `execution.report="summary"` nu elimină starea necesară corectitudinii sesiunii. Executivul poate transmite hostului o copie a snapshotului prin `onState(snapshot, { initialized })`; aceasta include observațiile active și înregistrările invalidate, indiferent de detaliile raportului public. Callbackul nu modifică starea internă. El are același regim de cod host ca `onEvent` și nu este un worker preemptabil.

`initialized=true` arată că întregul context a fost validat și încărcat. Un snapshot confirmat cu zero fapte rămâne gol: nu permite revenirea la contextul vechi după invalidarea ultimei premise. `initialized=false` desemnează eșecul inițializării; nu este un nou adevăr despre lume și nu se salvează ca checkpoint executabil. Pentru o eroare de concept sau de sintaxă, reinterpretarea poate folosi în continuare contextul inițial valid al sesiunii.

Memoria de lucru a sesiunii este limitată separat de istoricul complet și de depozitul extern. Un rezultat cu durată `turn` nu este refolosit ca stare curentă în cererea următoare; totuși, invalidările și înlocuirile confirmate elimină întotdeauna valorile vechi. Faptele și preferințele din conversație nu sunt echivalente cu încărcarea în RAM a întregii baze de cunoaștere.

## 7. Înregistrarea toolurilor înaintea planificării

`createBoundInvoker` publică lista de disponibilitate pentru întregul catalog. Executivul exclude un tool fără binding ori fără target înregistrat și poate alege alt provider disponibil. Verifică [raportul bindingurilor](../tools/bindings.md) înainte de rularea aplicației. Recompilarea bindingurilor este necesară după schimbarea catalogului; o asociere accidentală cu un alt catalog este respinsă înainte de apel.

Limitele hostului `limits.maxSteps` și `limits.maxCost` restrâng bugetele cererii. Sesiunea contabilizează costul și apelurile peste reinterpretările aceleiași ture. Alegerea unei variante nu trebuie să deschidă un buget nou pentru aceeași operație solicitată.
