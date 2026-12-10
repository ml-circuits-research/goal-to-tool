# Preferințe operaționale exprimate în semantic-goal

## Reinterpretarea unei cereri în sesiunea v8

Următoarele preferințe sunt interpretate de `createDialogue`, deasupra executivului. `runAgent` rămâne interfața strictă a unei singure execuții. Toate variantele păstrează originalul și preferințele sale.

| Concept / proprietate | Valori | Implicit |
|---|---|---|
| `interpretation.mode` | `strict`, `ask`, `auto-equivalent` | `ask` |
| `interpretation.max-candidates` | întreg pozitiv | 8 |
| `interpretation.max-edits` | întreg pozitiv | 2 |
| `interpretation.max-probes` | întreg pozitiv | 16 |

`strict` explică eroarea fără a propune o cerere modificată. `ask` propune variante și cere alegerea uneia. `auto-equivalent` permite aplicarea automată numai a unei reinterpretări unice, alcătuite din echivalențe declarate, pentru care proba găsește un front executabil ori un scop susținut. O asemănare de scriere și alegerea între două entități nu devin automat echivalențe.

În [domeniul documentelor](../../examples/dialogue/interpretation.sop), autorul declară `word-count` echivalent cu `count-words`:

```sop
@task semantic-goal.task concept="word-count" agent=assistant theme="/docs/note.txt" given=$repair
@repair semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"
```

Plafoanele hostului pot restrânge căutarea de variante. Confirmarea unei variante nu reînnoiește bugetul de apeluri sau de cost al aceleiași cereri. Schimbarea contextului după afișarea unei întrebări cere o întrebare recalculată; o alegere veche nu este aplicată pe ascuns noilor date. Vezi [ghidul sesiunii](../dialogue/README.md).

Preferințele sunt fire `semantic-goal.preference`. Nucleul păstrează schema upstream semantic-goal și declară separat interpretarea operațională a perechilor `concept`–`property`. Lista normativă executabilă este `controlDefinitions` din [controls.mjs](../../src/controls.mjs).

Aceleași 46 de opțiuni sunt disponibile ca date SOP în [control-options.sop](../../catalog/control-options.sop), conform [schemei registrului](../../schemas/controls.sop). Registrul este generat direct din cod și declară tipurile, valorile implicite, domeniile, enumerările și unitățile.

O preferință a cererii se leagă de taskul principal prin `given`. Exemplul următor folosește [domeniul de deploy](../../examples/global/catalog.sop):

```sop
@task semantic-goal.task concept="deploy" agent=assistant theme="api" instrument="db" given=$global given=$steps given=$uncertain
@global semantic-goal.preference concept="planning" property="mode" theme="global"
@steps semantic-goal.preference concept="execution" property="max-steps" quantity=10
@uncertain semantic-goal.preference concept="execution" property="on-uncertain" theme="reconcile"
```

Nu este necesară o traducere a preferinței într-un alt document configurat manual. `compileControls` validează firele, stabilește valorile efective și le aplică mecanismelor buclei. În cazul unei preferințe necunoscute, al unui tip greșit sau al unui rol neinterpretat, cererea este respinsă explicit. Preferințele nu sunt ignorate în tăcere.

## 1. Reprezentarea valorilor

| Valoare | Reprezentare |
|---|---|
| Număr întreg | `quantity=10` |
| Enumerare sau text | `theme="global"` |
| Boolean | `theme="false"` sau `theme="true"` |
| Durată | `quantity=5 unit="minute"` |
| Moment absolut | `theme="2026-12-09T06:00:00Z"` |
| Număr fracționar | `theme=$number`, unde referința este un literal semantic-goal numeric |

Un număr fracționar păstrează tipul printr-un literal, de exemplu:

```sop
@task semantic-goal.task concept="deploy" agent=assistant theme="api" instrument="db" given=$penalty
@penalty semantic-goal.preference concept="tool" property="penalty" theme=$number topic="service.start"
@number semantic-goal.info concept="number" property="0.75"
```

Un fir are exact unul dintre `quantity` și `theme`. Duratele acceptă `millisecond`, `second`, `minute`, `hour`, `day`, formele lor la plural și aliasurile declarate `ms`, `s`, `sec`, `min`, `h`, `hr`, `d`; lipsa unității înseamnă milisecunde. `m` nu este interpretat implicit. Momentele absolute cer o dată ISO cu fus orar. Pentru valori booleene, `polarity=negative` inversează valoarea declarată; forma cu `theme="false"` este de obicei mai clară.

`modality=necessity` este acceptată pentru a face caracterul obligatoriu explicit. Profilul implementează valori operaționale exacte. O preferință graduală între tooluri se exprimă prin penalități nenegative, nu prin ignorarea unei limite atunci când devine incomodă.

## 2. Domeniu de aplicare și precedență

Fără `topic`, setarea este generală pentru rulare. Pentru proprietățile marcate ca delimitabile în tabelele de mai jos, `topic="workspace"` o aplică unui concept de fapt, iar `topic=$q` o aplică unui query identificat. Preferințele pentru tooluri cer `topic="tool.name"`.

Cererea are prioritate față de context, chiar dacă preferința din context are un domeniu mai precis. În fiecare dintre cele două straturi, ordinea este: setarea query-ului, apoi setarea conceptului, apoi setarea generală. Dacă niciun strat nu stabilește valoarea, se folosește valoarea implicită. Două valori diferite în același document și același domeniu sunt o contradicție și sunt respinse.

Prin urmare, o setare generală din cerere poate înlocui setarea mai precisă din context pentru acea proprietate. Un `topic` referință trebuie să indice un query din același circuit; contextul nu poate ghici identificatori locali ai unei cereri viitoare.

Exemplu: pentru un query de fișier vrem informație recentă și dovada parcurgerii sursei:

```sop
@task semantic-goal.task concept="read" agent=assistant theme=$file given=$age given=$coverage given=$selection
@file semantic-goal.query concept="file" name="notes.txt" location=asked
@age semantic-goal.preference concept="knowledge" property="max-age" quantity=5 unit="minute" topic=$file
@coverage semantic-goal.preference concept="knowledge" property="coverage" theme="complete" topic=$file
@selection semantic-goal.preference concept="query" property="selection" theme="unique" topic=$file
```

Acest circuit este sintactic semantic-goal. Execuția cu `coverage="complete"` cere un furnizor care declară și produce certificatele de acoperire pentru sursa căutată. Un simplu tool care întoarce un fișier găsit nu dovedește prin aceasta că acel fișier este singurul.

## 3. Execuție

| `concept="execution"`, `property` | Valori / implicit | Efect |
|---|---|---|
| `max-steps` | Întreg ≥ 0; implicit 40 | Numărul maxim de operații logice, rezervate înaintea invocării |
| `max-cost` | Număr ≥ 0; implicit fără plafon suplimentar | Plafon pentru costul declarat al apelurilor |
| `max-retries` | Întreg ≥ 0; implicit limitele contractelor | Restrânge reîncercările permise de tooluri |
| `max-replays` | Întreg ≥ 0; implicit 3 | Limitează retransmiterile unei operații întrerupte, cu aceeași identitate |
| `yield-after` | Întreg ≥ 1; implicit fără cedare voluntară | Cere întreruperea controlată după un număr de apeluri, cu stare reluabilă dacă există jurnal |
| `persistence` | `memory` / `durable`; implicit `memory` | Cere jurnal durabil pentru execuție |
| `resume` | `auto` / `require` / `never`; implicit `auto` | Reia dacă există stare; cere stare existentă; respectiv refuză reluarea |
| `on-uncertain` | `reconcile` / `stop`; implicit `reconcile` | Decide dacă se verifică identitatea unei operații al cărei efect este incert |
| `allow-write` | Boolean; implicit adevărat | Poate interzice toate toolurile declarate `kind="write"` |
| `report` | `full` / `summary`; implicit `full` | `summary` evită exportul integral al memoriei, istoricului și dovezilor SOP; păstrează apelurile, observațiile, planurile, evaluările și starea finală a execuției |
| `call-timeout` | Durată pozitivă; implicit 30 secunde | Limitează așteptarea fiecărui tool/query extern; anulare cooperativă, fără a presupune anularea efectului |
| `task-binding` | `stable` / `live`; implicit `stable` | Fixează argumentele taskului după rezolvarea intrărilor sau le reevaluează la fiecare iterație |

Contorul `max-steps` numără operațiile logice, nu toate transmisiile fizice: replay-ul păstrează identitatea operației deja rezervate. Fiecare retransmitere consumă însă din `max-replays` și este taxată din nou la costul declarat, în limita `max-cost`. O preferință de retry nu mărește dreptul de repetare peste contractul toolului. O operație cu efect incert nu este transformată într-un retry obișnuit. Reconcilierea folosește identitatea operației originale.

Un backend durabil este furnizat de aplicația gazdă. Firul `persistence="durable"` selectează comportamentul și cere capacitatea; nu creează din text o conexiune la un sistem de stocare.

### Identitatea unui argument pe durata taskului

Cu `task-binding="stable"`, după încheierea dependențelor și rezolvarea tuturor intrărilor, valorile taskului sunt fixate. Dacă taskul modifică exact informația folosită de query, această modificare nu îi redefinește retroactiv argumentul. De exemplu, „înlocuiește valoarea curentă” leagă valoarea `alpha`, obține dovada înlocuirii lui `alpha` și poate încheia subtaskul chiar dacă valoarea curentă a devenit `beta`.

```sop
@root semantic-goal.task concept="finish" agent=assistant theme="workflow" given=$binding depends=$child
@child semantic-goal.task concept="swap" agent=assistant theme=$before
@before semantic-goal.query concept="current" theme=asked topic="slot"
@binding semantic-goal.preference concept="execution" property="task-binding" theme="stable"
```

Catalogul și adaptorul acestui exemplu sunt în [testul de legare a taskurilor](../../tests/task-bindings.test.mjs). Primul apel schimbă `alpha` în `beta`; al doilea finalizează fluxul. Cu `theme="live"`, același query este reevaluat înainte de verificarea scopului subtaskului: scopul se mută la `beta`, apoi la următoarea valoare, până la bugetul declarat. Acest comportament este selectat explicit pentru cereri care trebuie să urmărească o valoare în schimbare.

Fixarea argumentului nu fixează adevărul precondițiilor sau al rezultatului. Acestea sunt verificate pe memoria curentă înaintea fiecărui apel și la satisfacerea scopului. Proveniența vechii legări rămâne în urmă cu starea `bound`; nu este folosită ca premisă curentă după invalidare. O referință la același query dintr-un subtask încheiat păstrează valoarea legată. Legările și istoricul dependențelor fac parte din checkpoint. Reluarea unui checkpoint deja `solved` reîncepe evaluarea intrărilor, păstrând istoricul operațiilor confirmate.

## 4. Planificare

| `concept="planning"`, `property` | Valori / implicit | Efect |
|---|---|---|
| `mode` | `auto` / `global` / `reactive`; implicit `auto` | Selectează disciplina de planificare |
| `max-depth` | Întreg ≥ 1; implicit 18 | Adâncimea regresiei reactive |
| `max-expansions` | Întreg ≥ 1; implicit 15000 | Încercările de expansiune ale regresiei |
| `max-solutions` | Întreg ≥ 1; implicit 256 | Numărul de soluții candidate examinate de regresie |
| `max-states` | Întreg ≥ 1; implicit 2000 | Stările expandate în căutarea globală |
| `global-depth` | Întreg ≥ 1; implicit 30 | Numărul de acțiuni pe o cale globală |
| `max-groundings` | Întreg ≥ 1; implicit 50000 | Încercările de instanțiere examinate global |

Modul global păstrează conjuncția scopurilor. Modul reactiv poate fi util pentru pași cu rezultate necunoscute, dar poate alterna între obiective care se invalidează. [Demonstrația globală](../architecture/global-planning.md) arată concret această diferență. O limită atinsă produce `budget`; nu este o dovadă că scopul ar fi imposibil.

## 5. Inferență

| `concept="inference"`, `property` | Valori / implicit | Efect |
|---|---|---|
| `strategy` | `incremental` / `full`; implicit `incremental` | Refolosește modificările de stare ori recalculează saturația completă |
| `max-rounds` | Întreg ≥ 1; implicit 64 | Numărul maxim de runde de inferență |
| `max-matches` | Întreg ≥ 1; implicit 50000 | Numărul maxim de potriviri examinate |
| `max-derived` | Întreg ≥ 1; implicit 10000 | Numărul maxim de concluzii derivabile într-o aplicare |

Strategiile trebuie să păstreze aceeași semantică logică. Varianta completă este utilă ca referință de verificare; alegerea strategiei nu autorizează concluzii fără premise.

## 6. Cunoaștere, prospețime și exhaustivitate

| `concept="knowledge"`, `property` | Valori / implicit | Domeniu | Efect |
|---|---|---|---|
| `max-age` | Durată pozitivă; implicit fără limită suplimentară | General / concept / query | Vârsta maximă admisă a dovezii |
| `observed-after` | Moment ISO; implicit fără limită suplimentară | General / concept / query | Dovada trebuie observată cel mai devreme la momentul dat |
| `freshness` | `known` / `current-run`; implicit `known` | General / concept / query | Acceptă dovezi cunoscute sau cere dovezi ale rulării curente |
| `coverage` | `known` / `complete`; implicit `known` | General / concept / query | Acceptă rezultatele cunoscute ori cere închiderea căutării în sursa și domeniul declarate |
| `source` | Text nevid; implicit orice sursă admisă de catalog | General / concept / query | Restrânge proveniența dovezii/sursei selectate |
| `store` | `memory` / `external`; implicit `memory` | General | Folosește magazinul extern furnizat gazdei |
| `index` | `role` / `scan`; implicit `role` | General | Selectează potrivirea indexată ori scanarea de referință |

Prospețimea este metadata a dovezii. Nu se obține introducând un fapt neverificat „date-recente”. O valoare fără moment cunoscut poate satisface o cerere `known`, dar nu o limită de vârstă. Reconfirmarea aceleiași valori actualizează momentul dovezii fără a inventa o schimbare a obiectului.

Exhaustivitatea privește un domeniu de căutare precis, într-o sursă și un snapshot identificate. `complete` nu înseamnă „am căutat întregul internet”. Parcurgerea paginilor trebuie să se închidă fără cursor următor și fără schimbarea snapshotului. Acoperirea goală permite distingerea dintre „nu am încă un rezultat” și „sursa verificată nu conține rezultate potrivite”.

## 7. Alegerea rezultatelor unui query

| `concept="query"`, `property="selection"` | Semnificație |
|---|---|
| `unique` — implicit | Cere o singură valoare distinctă; mai multe valori cer dezambiguizare |
| `first` | Alege prima valoare în ordinea reprezentării structurale canonice dintre rezultatele admisibile |
| `all` | Leagă lista valorilor distincte admisibile |

Ordinea pentru `first` este deterministă; nu înseamnă minim numeric, primul rezultat cronologic sau un clasament semantic. Setarea poate fi generală, pe concept sau pe query. Rolul consumator trebuie să accepte tipul rezultat: o listă întoarsă de `all` nu este convertită automat în text pentru un tool care cere un singur șir.

`selection` și `coverage` sunt independente. `all` cu `known` înseamnă toate valorile cunoscute; `all` cu `complete` cere toate valorile din domeniul de căutare închis. `unique` cu `known` constată unicitatea în memoria disponibilă; `unique` cu `complete` o verifică față de sursa delimitată.

## 8. Bugetele de recuperare

| `concept="retrieval"`, `property` | Valori / implicit | Efect |
|---|---|---|
| `page-size` | Întreg ≥ 1; implicit 100 | Dimensiunea paginii cerute furnizorului |
| `max-pages` | Întreg ≥ 1; implicit 100 | Numărul maxim de pagini recuperate |
| `max-facts` | Întreg ≥ 1; implicit 10000 | Numărul maxim de fapte recuperate |
| `max-examined` | Întreg 1..1000000; implicit 10000 | Bugetul candidaților examinați per pagină de store, inclusiv candidații respinși |
| `max-depth` | Întreg ≥ 1; implicit 18 | Adâncimea regresiei care identifică premisele de recuperat |
| `max-patterns` | Întreg ≥ 1; implicit 128 | Numărul maxim de frontiere distincte de recuperare |
| `max-expansions` | Întreg ≥ 1; implicit 5000 | Numărul maxim de expansiuni la descoperirea frontierelor |

O limită de paginare nu transformă un rezultat parțial într-unul complet. Dimensiunea cerută a paginii poate fi restrânsă de capacitatea sursei și de limitele gazdei.

## 9. Alegerea toolurilor

| `concept="tool"`, `property` | Valori / implicit | Efect |
|---|---|---|
| `enabled` | Boolean; implicit adevărat | Permite/interzice toolul numit în `topic` |
| `penalty` | Număr ≥ 0; implicit 0 | Adaugă un cost de preferință toolului |
| `max-retries` | Întreg ≥ 0; implicit contractul | Restrânge reîncercările unui singur tool |

Exemplu de politică suplimentară pentru domeniul API:

```sop
@no_activate semantic-goal.preference concept="tool" property="enabled" theme="false" topic="workspace.activate"
@prefer_local semantic-goal.preference concept="tool" property="penalty" quantity=5 topic="account.inspect"
@one_retry semantic-goal.preference concept="tool" property="max-retries" quantity=1 topic="workspace.inspect"
```

Aceste fire trebuie adăugate în `given` dacă sunt parte din cerere. Un nume de tool necunoscut este eroare. O penalitate nu anulează o interdicție. O cerere nu poate permite o operație pe care catalogul sau aplicația gazdă o interzice.

## 10. Ce rămâne la aplicația gazdă

Catalogul, adaptoarele, registrul surselor, conexiunile de stocare, ceasul și limitele ferme sunt furnizate de gazdă. Preferințele aleg comportamente în interiorul acestor capacități. Astfel, firele cererii pot controla mecanismele implementate fără a deveni cod executabil sau a introduce arbitrar noi handler-e.

Pentru a adăuga o opțiune nouă se declară tipul, valorile, valoarea implicită și domeniul ei în `controlDefinitions`, apoi se conectează la componenta care o execută și se adaugă un test de comportament. Simplul fapt că un fir este valid semantic-goal nu îi conferă o interpretare operațională: o setare fără implementare este respinsă.

### Raportare selectivă (v4)

```sop
@report semantic-goal.preference concept="execution" property="report" theme="summary"
```

Leagă firul în `given` al cererii. `reportMode` și `reportOmissions` marchează explicit proiecția. `facts` și `history` goale în modul `summary` nu afirmă că memoria este goală; `stateText` este omis, iar `progressText` conține numai finalizarea. Nu schimbă semantica rezolvării, nu reduce costul checkpointurilor durabile și nu este substitut pentru raportul integral de audit.

## 10. Deadline și bugetul candidaților în v5

`execution.call-timeout` acceptă unitățile duratelor; valoarea efectivă în milisecunde trebuie să fie în 1..2147483647. Gazda poate impune `limits.callTimeoutMs` și `limits.maxExamined` mai mici. `runAgent({signal})` propagă anularea către adaptoare. Un timeout de scriere păstrează efectul ca neconfirmat; nu produce succes sau certitudinea lipsei efectului. O pagină fără rezultate poate rămâne parțială dacă s-a atins bugetul candidaților. [Ghidul de operare](../operations/README.md) descrie reluarea și limitele calculului sincron.

## Buget de timp al execuției

`execution.time-budget` acceptă o durată pozitivă și limitează cooperativ rularea. Gazda poate impune un plafon mai mic prin `limits.timeBudgetMs`. Bugetul este verificat înainte de planificare, retrieval și dispatch și după callbackurile de checkpoint. Nu întrerupe forțat codul JavaScript sincron. Căutarea de reinterpretări are limite separate; vezi [ghidul chatului](chat-demo.md).
