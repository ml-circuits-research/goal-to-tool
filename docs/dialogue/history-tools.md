# Căutarea în istoricul conversației prin tooluri obișnuite

Istoricul cererilor și al observațiilor poate fi o sursă declarată, consultată de planificator prin aceleași contracte `tool.*` și bindinguri `binding.*`. Demonstrația de aici citește efectiv `session.history`; nu pregătește în avans răspunsurile istorice ca fapte în context.

Rezultatul verificat este: fișierul `notes.txt` a avut un rezultat de **3 cuvinte în turnul 1**, apoi conținutul a fost corectat și o nouă numărare a confirmat **4 cuvinte în turnul 2**. O cerere ulterioară poate recupera fiecare rezultat și operația care l-a confirmat. Valoarea veche nu înlocuiește starea curentă.

## 1. Componentele exemplului

| Fișier | Rol |
|---|---|
| [catalog.sop](../../examples/dialogue-history/catalog.sop) | Contractele pentru numărare și cele patru tooluri de istoric; trei scheme factuale noi. |
| [bindings.sop](../../examples/dialogue-history/bindings.sop) | Legături declarative către funcțiile de căutare și de exprimare a rezultatului. |
| [history-tools.mjs](../../examples/dialogue-history/history-tools.mjs) | Citirea unui snapshot al istoricului și producerea valorilor native. |
| [register.mjs](../../examples/dialogue-history/register.mjs) | Înregistrarea explicită a getterului de istoric și a funcțiilor la host. |
| [dialogue-history-demo.mjs](../../scripts/dialogue-history-demo.mjs) | Executarea celor trei cazuri și salvarea dovezilor SOP. |
| [Testele](../../tests/v6-dialogue-history.test.mjs) | Verifică numerele, operațiile, originalul versus reinterpretarea și observațiile respinse. |

Nu există modificări în planificator, în bucla de execuție sau în managerul conversației pentru aceste tooluri. Funcțiile primesc un getter care returnează copii ale turnurilor. Nu primesc acces la mutarea sesiunii.

## 2. Vocabularul istoric

Sunt declarate trei concepte:

| Concept | Roluri obligatorii | Semnificație |
|---|---|---|
| `historical-count` | `turn`, `observedConcept`, `path`, `total`, `sourceOperation` | Ultima observație acceptată care corespunde conceptului și fișierului, în turnul trecut cerut. |
| `historical-request` | `turn`, `originalCircuit`, `effectiveCircuit`, `requestedConcept`, `effectiveConcept`, `status` | Cererea arhivată, forma ei efectivă și starea turnului. Circuitele sunt valori text inspectabile. |
| `history-report` | `turn`, `kind`, `topic`, `entity`, `text` | Răspunsul în engleză, cu domeniul temporal și subiectul explicite. |

Toate au `mode="receipt"`. Nu reprezintă starea actuală a unui fișier. `HistoryTurn` este un întreg pozitiv. `HistoryCountConcept` admite `count-report` și `word-count`: acest tool concret citește fapte cu rolurile `path` și `total`, nu interpretează arbitrar orice schemă numerică.

Exemplul de fapt recuperat efectiv este:

```sop
@old kb.fact concept="historical-count" turn=1 observedConcept="count-report" path="notes.txt" total=3 sourceOperation="history_counts_turn_1_attempt_1_operation_2"
```

În aceeași execuție, memoria curentă conține:

```sop
@current kb.fact concept="file" label="notes" path="notes.txt" content="now there are four"
```

Cele două fapte nu se contrazic: primul descrie o observație trecută, al doilea conținutul curent. Motorul nu reintroduce observația veche drept `count-report` curent și nici drept `word-count` curent.

## 3. Cerere → plan → observație istorică → CNL

Cererea pentru rezultatul din turnul 1 este:

```sop
@task semantic-goal.task concept="recall-result" quantity=1 agent=assistant theme="notes.txt" topic="count-report"
```

Intenția are condiția:

```sop
@recall goal.intent concept="recall-result"
@wanted kb.pattern concept="history-report" turn=?quantity kind="count" topic=?topic entity=?theme
@want goal.want intent=$recall order=1 pattern=$wanted
```

Toolul `history.render-count` poate produce acest raport și are nevoie de un `historical-count`. Toolul `history.lookup-count` poate produce acea informație. Din aceste relații, motorul compune două apeluri. Planul generat include legătura concretă dintre ieșirea necunoscută și argumentul următor:

```sop
@plan agent.plan execution="recall-example" revision=0 beliefRevision=1 complete=true cost=2 reason="achieve_task"
@read agent.call plan=$plan tool="history.lookup-count" contract="history_lookup_count" ready=true selected=true operation="recall-example-operation-1"
@read_turn agent.argument call=$read name="turn" value=1
@read_concept agent.argument call=$read name="concept" value="count-report"
@read_path agent.argument call=$read name="path" value="notes.txt"
@read_total agent.output call=$read name="total" datatype="integer"
@read_operation agent.output call=$read name="operation" datatype="string"
@render agent.call plan=$plan tool="history.render-count" contract="history_render_count" ready=false selected=false
@render_turn agent.argument call=$render name="turn" value=1
@render_concept agent.argument call=$render name="concept" value="count-report"
@render_path agent.argument call=$render name="path" value="notes.txt"
@render_total agent.argument call=$render name="total" value=$read_total
@render_text agent.output call=$render name="text" datatype="string"
@dependency agent.dependency before=$read after=$render
```

Identificatorii au fost scurtați pentru acest fragment. Planul efectiv este în [dovezile turnului 3](../../runs/dialogue-history/01-old-and-current/turn-3-plan-1.sop).

Funcția de căutare primește `turn=1`, `concept="count-report"`, `path="notes.txt"`. Selectează turnul din copia istoricului, inspectează observațiile în ordine inversă, ignoră intrările cu `accepted=false` și citește ultimul fapt potrivit dintr-o observație acceptată. Întoarce `total=3` și identitatea operației. Bindingul generic proiectează aceste valori în `historical-count`; motorul validează rezultatul și continuă cu rendererul.

Răspunsul observat, produs de funcția de exprimare, este:

> The accepted count-report in turn 1 recorded 3 words for notes.txt.

Pentru aceeași cerere cu `quantity=2`, răspunsul este:

> The accepted count-report in turn 2 recorded 4 words for notes.txt.

Aceste texte sunt obținute din câmpurile faptelor. Nu sunt extrase din numele scenariului.

## 4. Cererea anterioară rămâne inspectabilă

Al doilea caz pornește cu `concept="count-wrods"`. Sesiunea propune `count-words`, utilizatorul confirmă, iar numărarea se execută. Ulterior:

```sop
@task semantic-goal.task concept="recall-request" quantity=1 agent=assistant
```

Motorul compune `history.lookup-request` și `history.render-request`. Rezultatul păstrează ambele circuite ca valori și distinge conceptele:

```sop
@request kb.fact concept="historical-request" turn=1 originalCircuit="@task semantic-goal.task concept=\"count-wrods\" agent=assistant theme=\"notes.txt\"\n" effectiveCircuit="@task semantic-goal.task concept=\"count-words\" agent=assistant theme=\"notes.txt\"\n" requestedConcept="count-wrods" effectiveConcept="count-words" status="solved"
```

CNL-ul produs este:

> In turn 1, the user requested count-wrods. The effective task was count-words. The turn ended with status solved.

Numărul apelurilor `words.count` nu crește la această inspectare. Circuitul vechi este conținut arhivat, nu o nouă instrucțiune executabilă.

## 5. O observație respinsă nu devine adevăr istoric

Al treilea caz introduce o eroare de transport controlată: după validarea binderului, răspunsul unei numărări pentru `notes.txt` este înlocuit cu un fapt pentru `wrong.txt`, cu valoarea 99. Motorul respinge răspunsul pentru că nu respectă apelul selectat. Sesiunea arhivează textul real primit cu `accepted=false`.

Se cere apoi:

```sop
@task semantic-goal.task concept="recall-result" quantity=1 agent=assistant theme="wrong.txt" topic="word-count"
```

`history.lookup-count` vede mesajul în arhivă, dar nu îl folosește ca evidență. Returnează outcome-ul `not-found`; rendererul nu este apelat și nu apare niciun `historical-count` cu 99. Statusul execuției este `tool_stopped`, conform contractului rezultatului absent. O numărare nouă pentru `notes.txt` reușește și produce 3.

Distincția `accepted` vine din evenimentele reale ale buclei, nu dintr-un câmp inventat în datele fixture-ului. Textul respins este păstrat pentru audit; nu justifică un răspuns factual.

## 6. Reproducere și domeniul garanției

```sh
node scripts/dialogue-history-demo.mjs
node --test tests/v6-dialogue-history.test.mjs
```

Cele trei cazuri salvează cereri efective, planuri, observații, fapte și snapshoturi în [runs/dialogue-history](../../runs/dialogue-history). Două teste verifică aceste fluxuri și faptul că modificarea copiei returnate de `session.history` nu schimbă arhiva sesiunii.

Istoricul turnurilor gestionate de sesiune este disponibil integral toolurilor autorizate să îl consulte. Un tool poate selecta informația relevantă, apoi rezultatul său intră normal în planificare. Contextul curent, preferințele și arhiva au roluri distincte: accesul la istoric nu afirmă că fiecare propoziție trecută este adevărată acum și nu reactivează taskurile istorice.

Acest exemplu citește din memorie și caută liniar într-un snapshot. Nu este un index pentru miliarde de turnuri. Pentru o arhivă externă, același contract poate avea un adaptor de stocare indexat după sesiune, turn, concept, entitate și acceptare. Identitatea sursei, controlul accesului și stabilitatea snapshotului aparțin acelui adaptor. Niciuna dintre aceste schimbări nu cere o regulă specială în planificator pentru „istoric”.
