# Prospețime, exhaustivitate și alegerea unui răspuns

Versiunea 3 interpretează aceste cerințe din fire `semantic-goal.preference`. Cererea rămâne un circuit semantic-goal valid: taskul principal le leagă prin `given`, iar valorile necunoscute rămân query-uri. Motorul nu introduce timestampuri sau câmpuri suplimentare în schema upstream.

## 1. O cerere completă, executabilă

Următorul circuit cere lista completă a obiectelor roșii, acceptând informații despre obiecte observate în ultimele cinci secunde:

```sop
@task semantic-goal.task concept="answer" agent=assistant theme=$query given=$complete given=$selection given=$fresh given=$page
@query semantic-goal.query concept="item" property="red" theme=asked
@complete semantic-goal.preference concept="knowledge" property="coverage" theme="complete" topic=$query
@selection semantic-goal.preference concept="query" property="selection" theme="all" topic=$query
@fresh semantic-goal.preference concept="knowledge" property="max-age" quantity=5 unit="second" topic="item"
@page semantic-goal.preference concept="retrieval" property="page-size" quantity=2
```

Este aceeași gramatică semantic-goal folosită pentru cereri și context. Interpretarea operațională este în [controls.mjs](../../lib/controls.mjs); [registrul SOP](../../catalog/control-options.sop) enumeră toate opțiunile. `topic=$query` limitează preferința la acel query; `topic="item"` o aplică unui concept; absența lui `topic` stabilește regula generală.

Valoarea `coverage="known"` permite folosirea răspunsurilor confirmate deja disponibile. `coverage="complete"` cere și dovada acoperirii unei surse. `selection="unique"` cere o singură valoare distinctă; `first` alege prima valoare după ordinea canonică deterministă; `all` produce o listă tipată. `first` nu înseamnă minim numeric, cel mai bun rezultat sau primul rând al serverului.

## 2. Ce este o observație recentă

Un fapt de domeniu și metadatele dovezii sale sunt lucruri separate:

```sop
@item semantic-goal.info concept="item" property="red" theme="old-item"
@evidence semantic-goal.info concept="evidence" theme=$item time="2026-12-08T06:00:00Z" source="inventory"
```

`item` este informația despre lume. `evidence` spune când a fost observată și de unde provine. Fără un asemenea fir, informația inițială are timp de observare necunoscut. Ea poate fi folosită sub politica implicită `known`, dar nu dovedește satisfacerea unei limite de vârstă.

Timpul este ISO 8601 cu fus explicit. Timestamps în viitor nu sunt eligibile; sursele externe nu pot instala metadate viitoare ca dovadă recentă. Ceasul este furnizat de gazdă; demonstrațiile temporale îl fixează pentru reproducibilitate.

După un tool obișnuit, recepționarea observației stabilește timpul ei. Un adaptor care livrează un snapshot istoric trebuie să îi declare timpul real prin protocolul sursei; citirea unui cache nu trebuie prezentată ca o nouă verificare a realității. Importul în SQLite păstrează timpul faptului. Simplul lookup nu îl întinerește.

Controalele suplimentare sunt `knowledge.observed-after`, cu timestamp absolut, `knowledge.freshness="current-run"`, și `knowledge.source`, cu identitatea sursei. Preferințele cererii au prioritate față de cele din context; în interiorul aceleiași proveniențe, setarea query-ului este mai specifică decât cea a conceptului, apoi cea globală.

## 3. Cum influențează prospețimea planificarea

[FreshnessView](../../lib/freshness.mjs) filtrează faptele eligibile înainte de rezolvarea query-urilor, inferență, planificare și verificarea precondițiilor reale. Faptele expirate rămân în istoric; nu pot justifica automat o invocare nouă.

Un query poate avea o excepție mai permisivă decât regula conceptului. De aceea query-urile primesc candidați din memoria brută și îi verifică direct cu politica lor specifică; o filtrare globală anterioară nu le șterge definitiv opțiunile.

Pentru concluziile produse de reguli, timpul este cel mai vechi timp al premiselor, iar eligibilitatea respectă premisele. O nouă dovadă proaspătă poate înlocui suportul unei concluzii identice, păstrând ID-ul. Indexul suporturilor și concluziile dependente se actualizează; o dovadă circulară nu este acceptată.

Un rezultat calculat și observat de un tool are timpul efectiv al calculului. Argumentele și precondițiile au fost verificate la consumare, inclusiv eventualele excepții ale query-ului. O limită de vârstă nu este reaplicată retrospectiv fiecărui strămoș al unui astfel de artefact. Invalidarea semantică a suporturilor continuă să retragă rezultatele dependente. Proveniența unei surse poate fi urmărită până la dovezile de bază.

Urma `progress.sop` include timpul și sursa faptului, precum și înregistrări `agent.evidence` pentru introduceri și reobservări. Acestea păstrează metadatele istorice; câmpurile din `agent.fact` descriu metadatele finale ale acelei identități.

## 4. Ce trebuie să declare un tool de căutare

Catalogul complet este [examples/knowledge/catalog.sop](../../examples/knowledge/catalog.sop). Legătura dintre scanare și acoperire este:

```sop
@scope sg.pattern concept="item" property=?category
@scan_search tool.search tool=$scan pattern=$scope source="inventory" cursor="cursor" pageSize="limit"
```

Acesta este un fragment al catalogului, în care `$scan` este definit complet. `pattern` descrie populația cercetată. Variabilele sale provin numai din intrările apelului. `source` numește autoritatea concretă. `cursor` și `pageSize` indică porturi tipate ale toolului; porturile respective au valori inițiale explicite și nu modifică sensul selectorului.

`tool.provide` face toolul descoperibil pentru un query obișnuit. `tool.search` declară suplimentar capacitatea de a justifica exhaustivitatea. Un read care întoarce un rând fără această declarație nu certifică o căutare completă.

## 5. Observația efectivă a primei pagini

Acesta este răspunsul integral din [execuția complete](../../runs/knowledge/complete/iterations/001.observation.sop):

```sop
@observation semantic-goal.info concept="tool-result" name="knowledge_complete_operation_1" property="ok" agent="inventory.scan" given=$observation_fact_1 given=$observation_fact_2 given=$observation_page
@observation_fact_1 semantic-goal.info concept="item" property="red" theme="drill"
@observation_fact_2 semantic-goal.info concept="item" property="red" theme="hammer"
@observation_page semantic-goal.info concept="search-page" name="inventory-1" property="partial" quantity=2 theme=$observation_value_1 location="start" time="2026-12-09T06:00:00.000Z" source="inventory" destination="2" topic="item"
@observation_value_1 semantic-goal.info concept="value-record" quantity=3 theme=$observation_value_2 theme=$observation_value_3 theme=$observation_value_4
@observation_value_2 semantic-goal.info concept="value-field" property="concept" theme="item"
@observation_value_3 semantic-goal.info concept="value-field" property="property" theme="red"
@observation_value_4 semantic-goal.info concept="value-field" property="polarity" theme="positive"
```

Înregistrarea `search-page` este metadată de protocol, nu un fapt de business și nici o instrucțiune executabilă. `theme` conține selectorul exact; `name` identifică snapshotul; `location` este cursorul cerut; `destination` este cursorul următor; `quantity` numără rândurile acestei pagini.

Pe pagina finală, `property="complete"` și `destination` lipsește. Certificatul este acceptat numai dacă traversarea a început de la cursorul inițial și a continuat fără salturi, în același snapshot. Un răspuns final izolat nu demonstrează că paginile anterioare au fost citite.

## 6. Ce verifică motorul între pagini

[search.mjs](../../lib/search.mjs) verifică simultan identitatea sursei, selectorul, cursorul, numărul de rânduri, snapshotul și timpul lui. Rândurile trec în continuare prin contractul observației și schema faptelor.

Un cursor repetat este respins. Valori diferite pentru aceeași identitate funcțională, în pagini diferite ale aceluiași snapshot, sunt respinse. Repetarea identică a unui rând este permisă.

Dacă sursa schimbă snapshotul la mijlocul traversării, acoperirea parțială este retrasă și scanarea toolului repornește de la început, în limita bugetului. Pagina dintr-un snapshot incompatibil nu este amestecată cu prefixul anterior. Clientul SQLite detectează un cursor expirat prin generația bazei; execuția se oprește explicit cu necesitatea unei observații coerente dacă această traversare nu mai poate continua.

Dovada acoperirii nu este permanentă. O modificare confirmată a unui fapt din selector, inclusiv apariția unui fapt nou după un rezultat gol, retrage certificatul afectat. O reobservare cu același conținut actualizează metadatele fără a inventa un obiect nou. Pagina care construiește chiar acel certificat este tratată atomic împreună cu înregistrările sale.

## 7. Listă goală, ambiguitate și informație insuficientă

| Situație | Rezultat |
|---|---|
| O valoare distinctă cunoscută, fără cerință de exhaustivitate | Poate lega query-ul |
| Mai multe valori, `selection="unique"` | `needs_input` |
| Sursa parcursă complet, niciun rezultat, `selection="all"` | Listă goală, apoi continuarea taskului |
| Sursa parcursă complet, niciun rezultat pentru o valoare scalară | `not_found` |
| Există rânduri potrivite, dar toate sunt prea vechi pentru cerere | `needs_observation`, nu listă goală |
| Nu există un tool sau un depozit care poate certifica acoperirea cerută | `needs_coverage` |
| S-a consumat bugetul înaintea exhaustivității | `budget` |

Nu se folosește negarea prin eșec pentru a transforma absența unui fapt din memorie în inexistența lui în lume.

## 8. SQLite și cunoașterea derivată

Preferința `knowledge.store="external"` selectează depozitul oferit de gazdă. Engine-ul construiește selectori relevanți prin regresie prin reguli și precondiții, încarcă pagini și păstrează metadatele. Clientul HTTP din browser folosește același protocol SOP ca Node. Ghidul complet este în [storage.md](../architecture/storage.md).

Acoperirea unui selector dintr-un depozit de fapte nu dovedește automat exhaustivitatea tuturor concluziilor unei teorii. Dacă un concept poate fi derivat prin reguli, o scanare goală a acelui concept în SQLite nu este o dovadă că regulile nu au alte soluții. Profilul refuză această concluzie. Pentru un răspuns deductiv exhaustiv se poate declara un tool care evaluează complet problema și emite certificatul pentru acel selector.

## 9. Rezultatele executabile

```sh
node examples/knowledge/run.mjs
node --test tests/preferences-knowledge.test.mjs tests/coverage-consistency.test.mjs
```

| Caz | Rezultat observat | Apeluri |
|---|---|---:|
| Cunoștință existentă | Răspunde cu valoarea cunoscută | 1 |
| Prospețime obligatorie | Reobservă și răspunde cu `drill` | 2 |
| Listă completă | Două pagini, apoi `drill, hammer, saw` | 3 |
| Unicitate cu acoperire completă | Detectează trei valori; nu alege arbitrar | 2 |
| Populație goală | Confirmă lipsa potrivirilor și produce lista goală | 2 |
| Snapshot schimbat | Reia enumerarea și include obiectul nou | 5 |
| Certificat omis | Respinge observația | 1 |
| Cursor repetat | Respinge continuarea | 1 |

Rezultatele sunt în [runs/knowledge](../../runs/knowledge/). Testele verifică suplimentar excepțiile de prospețime ale unui query, sursele SQLite, bugetele, interdicțiile, timestampurile viitoare și invalidarea exhaustivității după o scriere.
