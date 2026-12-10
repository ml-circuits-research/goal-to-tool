# Review v4 — cale critică, scalare și contracte de domeniu

## Verdict

Reviewul Gemini identifică probleme reale în v3. O bază cu un miliard de fapte nu trebuie să fie memoria activă a agentului. Costul normal al iterației trebuie să depindă de selectorii relevanți, delte și dimensiunea spațiului planificării. Un benchmark de lookup nu demonstrează performanța agentului. Acest document descrie modificările executate în v4 și măsurătorile efective; nu pretinde superioritate universală față de LLM sau securitate absolută.

| Observație din review | Modificare implementată | Limită rămasă |
|---|---|---|
| Copii și amprentă O(N) la fiecare iterație | Înregistrări imuabile; revizii de stare/eligibilitate; acces pe ID și indexuri; fără fingerprint global în hot-path | Încărcare inițială și exportul integral rămân liniare; checkpointul durabil serializează încă snapshotul și jurnalele acumulate |
| UCS, sort repetat, copiere completă la fiecare succesor | A*, heap binar, proiecție pe concepte, overlay COW, semnătură exactă a deltelor, cursor incremental moștenit | Problema combinatorială rămâne; proiecția este conservatoare, nu slicer optim; parametrii liberi pot forța domeniul complet de constante |
| DFS trunchiat după primele soluții | Agendă best-first cu limită inferioară de cost și cache de candidați modulo redenumirea variabilelor | Cache-ul nu este tabling SLG complet; regresia optimistă nu modelează ștergeri între premise; bugetele pot trunchia căutarea |
| Expirarea forțează inferență completă | Heap de termene, delte de eligibilitate, invalidarea suporturilor și rederivare incrementală | Resetul ceasului și inițializarea reconstruiesc vederea; deadline-uri numeroase și expirări simultane au cost real |
| Roluri lingvistice supraîncărcate | `kb.fact`, `kb.pattern`, `query.role`, `kb.observation`, `kb.evidence`, `kb.page` | Literal-carriers structurați și protocolul vechi rămân pentru compatibilitate; mapările semantice sunt explicit declarate |
| Boilerplate și lipsa unui adaptor real | Shorthand `author.tool` validat și adaptor ledger cu tranzacții SQLite reale | Shorthand doar pentru pur/read cu succes unic; nu există încă importator OpenAPI complet; serviciile fără idempotency/reconciliere rămân dificile |
| Cod dens | Reformatare surse și extragerea pregătirii/validării apelului și codificării circuitului în `execution-protocol.mjs` | `runAgent` rămâne orchestratorul stării; nu a fost rescris integral ca automat formal explicit |

## 1. Măsurători ale buclei complete

Linux x64, Intel Xeon Platinum 8573C, Node 22.16.0, fără GPU, fără NLU sau LLM. Benchmarkurile includ planificarea, integrarea observațiilor, validările, generarea circuitului și raportul final. Toolurile sunt locale. Fără checkpoint durabil și fără latență de rețea. Timerul `performance.now()` măsoară timpul de perete, nu consumul exclusiv al CPU. Rulările sunt într-un mediu partajat; nu sunt o evaluare hardware controlată.

### 20.000 de fapte nerelevante în memoria activă

Același scenariu CSV, opt apeluri, rezultat verificat `17`. Trei rulări per versiune; medianele din fișierele [v3](../../runs/review-v4/hotpath-v3-20000.sop) și [v4](../../runs/review-v4/hotpath-v4-20000.sop):

| Segment | v3 | v4 |
|---|---:|---:|
| Intrare până la primul apel | 1.686 ms | 1.489 ms |
| De la primul la ultimul apel | 5.072 ms | 34,064 ms |
| Întreaga rulare, raport integral inclus | 10.429 ms | 4.959 ms |

Intervalul dintre primul și ultimul apel este aproximativ 149× mai mic în aceste rulări; totalul numai aproximativ 2,1×. Inițializarea și raportul integral sunt încă semnificative. V4 citește integral memoria de două ori (40.016 rânduri cumulate), la inițializarea eligibilității și raportarea finală, nu după fiecare apel. Măsurătorile au fost efectuate înaintea reformatarei finale și adăugării modului `summary`, în timpul aceleiași sesiuni de lucru; o parte dintre joburile de măsurare s-au suprapus. Rezultatele sunt orientative, nu o promisiune de latență.

### Un milion de fapte persistente, query selectiv

[Raportul brut](../../runs/review-v4/scale-1000000.sop) include importul efectiv în SQLite, planul SQL și 12 rulări întregi ale agentului. După două warmup-uri: mediană **7,888 ms**, p95 empiric **22,127 ms** (10 măsurători; p95 este maximul acestui eșantion mic). Primul run: 137,618 ms. Se recuperează un singur fapt; la final două fapte active, un apel local și trei candidați examinați. Importul a durat aproximativ 51,2 s, fișierul bazei 457.007.104 octeți, RSS raportat imediat după import ~127 MiB. Dimensiunile și importul nu sunt incluse în latența interogării. Acest rezultat este pentru selector exact foarte selectiv, nu pentru o căutare semantică fuzzy, inferență globală sau listarea unui milion de rezultate.

Reproducere:

```sh
node scripts/review-scale.mjs 1000000
node scripts/review-hotpath.mjs /cale/catre/v3 20000 v3
node scripts/review-hotpath.mjs . 20000 v4
```

Fișierele măsurătorilor sunt SOP. Pentru benchmarkuri comparative controlate: aceeași mașină, același Node, CPU affinity, aceeași stare de cache, fără joburi concurente, măsurători repetate, RAM și timp de perete separat, p50/p95/p99 cu suficient de multe probe. Comparația cu LLM trebuie să folosească aceleași probleme, informații, tooluri, bugete de apel și să măsoare și corectitudinea. Nu a fost executată aici.

## 2. Planificare și verificare

[Regresiile v4](../../tests/v4-optimization.test.mjs) verifică 301 furnizori, costul mic declarat ultimul și `maxSolutions=1`; 20 de resurse independente, 20 de expansiuni de stare și 1.010 instanțieri, cost optim 20; izolarea ramurilor persistente; respingerea unui contract shorthand invalid; raportarea selectivă. [Testele nominale](../../tests/native-domain.test.mjs) verifică validarea câmpurilor, respingerea unui task injectat în observație, depozitul real și reconcilierea unui efect prin cheia tranzacției. Testele v3 rămân incluse, cu două ajustări ale așteptărilor API pentru înregistrări read-only. Nu s-a pretins că motorul poate planifica orice limbaj logic sau orice comandă fără contract.

Adaptorul real de SQL scrie +7 în contul de test de sold 100, observă un conflict de versiune, replanifică, redeschide baza și repetă cheia tranzacției. Sold final 107, o singură postare. [Execuția](../../runs/review-v4/real-ledger/verification.sop). 

## 3. Ce trebuie făcut pentru miliarde de fire

Modelul recomandat este **catalog mic + store persistent foarte mare + fragment activ bounded per execuție**. În v4 există efectiv store SQLite, query-uri exact indexate, paginare/snapshot, recuperarea obligațiilor relevante, truth maintenance incremental. Nu există încă un backend distribuit, un serviciu de interogări concurente evaluat la miliarde de fapte sau o politică automată completă de evacuare a memoriei active.

- Dictionary encoding al conceptelor, câmpurilor și entităților, chei numerice compacte în backend (SOP rămâne reprezentarea publică). La densitatea acestui benchmark, 1 miliard ar însemna aproximativ 457 GB zecimal doar pentru fișierul SQLite; aceasta este extrapolare liniară brută, fără WAL, replicare sau diferențe de distribuție, nu măsurătoare.
- Partiționare după domeniu/entitate sau cheie, indexuri compuse selective, statistici de cardinalitate, pushdown al joinurilor și snapshoturi coerente. Filtrarea locală nu trebuie să materializeze toți candidații dintr-un bucket comun. Pentru negație, reguli și acoperire este necesară semantica scope-ului; filtrarea aproximativă nu poate certifica exhaustivitatea.
- Reținerea dovezilor necesare, nu a tuturor faptelor citite; cache bounded cu versiuni, unificare pe ID-uri, inferență incrementală pe delta. Predicat cu cardinalitate mare + variabile libere poate cere un join extern; chiar un index perfect nu face ieftină enumerarea unui rezultat enorm.
- Jurnal durabil incremental (evenimente/delte), checkpointuri compacte periodice, CAS, checksum și tranzacție atomică pentru operația pending. Astăzi checkpointurile v4 păstrează snapshot integral; `execution.report="summary"` nu schimbă această limită. Nu elimina fsync înaintea efectelor numai pentru viteză.
- Pentru planuri mari: grounding lazy bazat pe binding-uri și tipuri, heuristici relaxed-plan, tabling complet sau un planner specializat în spatele aceleiași interfețe. A* nu rezolvă complexitatea fundamentală a planificării. Colecțiile necesită un macro generic cu item identity, buget și verificare de acoperire; iterația `map` universală, contingent planning și agregările generale în reguli nu sunt implementate în această revizie.

**Ținta inginerească:** agentul nu trebuie să vadă un miliard de fire; trebuie să poată accesa exact faptele utile dintr-un miliard, inclusiv extinderea justificată a contextului. Performanța măsurată la un milion susține această direcție pentru lookup selectiv. Nu demonstrează scalarea la miliarde sau latență mică pentru toate clasele de cereri.

## 4. Compatibilitate și raportare

Toate descrierile și datele publice rămân SOP. Schema semantic-goal upstream nu s-a modificat. [Ghidul nominal](../guides/native-domain.md) explică interfețele de domeniu și scurtătura de autorare. Vocabularul `semantic-goal.preference` are acum 39 de opțiuni; `execution.report` poate cere `summary` (raport redus explicit, nu bază de cunoaștere goală). API-ul intern de citire a faptelor returnează valori înghețate; pentru mutare se cere o copie explicită. Checkpointurile vechi sunt acceptate în profilul format 3 cu aceeași identitate a intrărilor; nu a fost efectuată o migrare exhaustivă a checkpointurilor istorice din alte versiuni.

Testele și regenerarea sunt consemnate în [runner output](../../runs/review-v4/test-run.txt). 
