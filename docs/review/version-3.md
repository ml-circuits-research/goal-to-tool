# Consolidarea versiunii 3

Această iterație implementează cele patru extensii cerute: prospețime și exhaustivitate, planificare globală pentru scopuri conjunctive, persistență cu reluare și scalarea cunoașterii. Opțiunile operaționale sunt declarate prin preferințe semantic-goal; sunt validate și au efect în motor.

## 1. Ce s-a adăugat efectiv

| Componentă | Implementare și dovadă |
|---|---|
| Prospețime | Metadate distincte de faptele domeniului, politică temporală pe concept/query, filtrarea dovezilor, reobservare și înlocuirea unei dovezi expirate prin una proaspătă |
| Exhaustivitate | Contract `tool.search`, selector/sursă/snapshot/cursor, enumerare validată, retragerea certificatului după modificări și refuzul concluziilor de absență fără acoperire |
| Planificare globală | Modele explicite add/delete, căutare uniform-cost asupra conjuncției, identități funcționale, depistarea conflictelor și verificarea observațiilor reale |
| Persistență | Snapshot SOP cu hash, identitatea intrării, jurnal atomic pe disc, adaptor IndexedDB, comparația generațiilor, operație salvată înaintea invocării și reconciliere după restart |
| Scalare | Indexuri pe rol/valoare și chei, SQLite persistent, protocol HTTP SOP, selecție prin regresie și inferență incrementală |
| Control din cerere | Registru închis de preferințe, precedență clară, bugete, strategie, selecție, surse, retry/replay și politici pentru tooluri |

Documentația noilor mecanisme este organizată în [preferințe](../guides/preferences.md), [calitatea cunoașterii](../guides/freshness-and-coverage.md), [planificare](../architecture/global-planning.md), [persistență](../architecture/persistence.md) și [stocare](../architecture/storage.md).

## 2. Probleme reale găsite la integrare

Testele au descoperit situații în care simpla adăugare a unor opțiuni ar fi produs afirmații incorecte:

- Un rezultat final reluat după expirarea faptelor putea păstra `solved` fără dovezi eligibile. Scopul este verificat din nou la reluare.
- Un query reluat putea pierde politica sa de query și deveni apel de task. Scopul invocării este păstrat în checkpoint.
- O excepție după un răspuns cu efect incert putea șterge identitatea operației. Identitatea se păstrează înaintea oricărui callback ulterior.
- O concluzie derivată ascunsă de prospețime putea bloca adoptarea unei dovezi alternative. Suportul poate fi înlocuit atomic, cu actualizarea dependenților.
- Pagini diferite puteau descrie contradictoriu aceeași identitate în același snapshot. Acest conflict este acum respins.
- Un certificat complet putea supraviețui unei modificări ulterioare. Certificatul este retras pentru selectorii afectați.
- O excepție permisivă pentru un query putea fi anulată de filtrarea globală prematură. Query-ul își aplică politica asupra candidaților originali.
- O scanare a unui concept derivat din SQLite putea fi confundată cu evaluarea exhaustivă a regulilor. Cele două autorități sunt diferențiate.
- Un argument de task provenit din query putea fi ales din nou după efectul propriului task. Versiunea stabilă a legării păstrează identitatea scopului aflat în execuție; modul live este explicit.

Regresiile verifică starea reală a simulatoarelor, nu doar eticheta raportului.

## 3. Ce demonstrează generalitatea

Nucleul rulează domeniile de fișiere, API-uri cu eligibilitate, configurări structurate, inventar paginat și deployment cu efecte conflictuale. Modelele de domeniu rămân în cataloage și adaptoare. Nucleul nu alege o soluție după numele scenariului.

Pentru migrare și pornire, modelul global găsește `migrate → start`. Pentru o scriere ne-idempotentă întreruptă după efect, două procese reale ajung la o singură modificare, prin confirmarea operației originale. Pentru o listă completă, motorul așteaptă ultimul cursor coerent și poate respinge o presupusă unicitate.

Un tool cu alt algoritm intern poate fi integrat prin contract și adaptor. Pentru căutarea globală sunt necesare efecte modelate; pentru exhaustivitate este necesar un protocol de acoperire; pentru restart este necesar un mecanism real de jurnalizare și de recunoaștere a operației. Aceste declarații au consumatori expliciți în motor.

## 4. Limite precise ale profilului livrat

Căutarea globală este finită și limitată de bugete. Ea optimizează costul declarat al unei secvențe în modelul determinist ales; nu calculează o politică probabilistică pentru toate rezultatele posibile. Observația reală rămâne autoritatea pentru continuare.

Acoperirea este relativă la o sursă și un snapshot. Nu reprezintă exhaustivitatea tuturor bazelor de date din lume. Contractul adaptorului rămâne responsabil pentru adevărul și identitatea sursei sale.

Jurnalul pe disc protejează scrierea unui snapshot și concurența prin generații. Efectul dintr-un serviciu extern este o operație separată, corelată prin ID și reconciliere. IndexedDB este implementat; raportul de verificare distinge testarea Node de verificarea funcțională a interfeței.

Benchmarkul folosește 50.000 de fapte, cu rezultate măsurate. Acest experiment nu justifică o afirmație despre latența oricărei reguli pe milioane de fapte. Se pot schimba backendul și indexurile fără schimbarea circuitelor cererii; costul joinurilor și numărul soluțiilor rămân proprietăți ale problemei.
