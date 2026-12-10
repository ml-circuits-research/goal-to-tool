# Review v6 — compunerea toolurilor și conversație verificabilă

V6 adaugă trei mecanisme executate de același motor: legarea funcțiilor și comenzilor obișnuite, sesiunea de conversație cu reinterpretări limitate, și diagnosticul bazat pe starea efectivă a execuției. Schema upstream `semantic-goal` rămâne identică. Nu există un LLM în timpul planificării, formulării întrebărilor sau executării. Coding agentul poate folosi un LLM în etapa de autorare a semanticii.

Revizia a inclus inspecția codului, probe independente pentru starea conversației și două integrări noi descrise de alți agenți. [Suita completă](../../runs/review-v6/test-run.txt) are **306 teste trecute, zero eșecuri și zero teste omise**. Durata totală observată a suitei a fost 2,863 secunde; aceasta nu reprezintă latența unei cereri.

## 1. Cele trei artefacte care leagă toolul de cerere

| Artefact | Ce exprimă | Cine îl produce |
|---|---|---|
| Contractul semantic: `fact.*`, `goal.*`, `query.*`, `rule.*`, `tool.*` | Identități, unități, condiția cerută, premise, efecte, rezultatele care pot fi confirmate. | Autorul sau coding agentul, după citirea codului și documentației. |
| Bindingul: `binding.*` | Target înregistrat, ordinea argumentelor, selectarea outcome-ului, proiecția rezultatului ordinar în fapte canonice. | Autorul; verificat de încărcător și prin apeluri reale. |
| Circuitul de execuție: `agent.plan`, `agent.call`, argumente și dependențe | Apelurile concrete determinate din cerere, cunoaștere și contracte. | Motorul, la fiecare pas; nu este scris manual pentru fiecare cerere. |

[Exemplul funcții + CLI](../tools/bindings.md) execută două funcții JavaScript și un proces real. Devizul este 13.813 eurocenți pentru un buget de 15.000. Algoritmii sursă nu emit SOP; bindingul construiește observațiile. Registrul gazdei alege modulele și executabilele permise. Un nume din cunoaștere nu importă singur un modul.

Portabilitatea se referă la nucleul ES Modules și bindingurile de funcții. Lansarea comenzilor și SQLite sunt adaptoare Node. Browserul poate folosi aceleași contracte cu funcții înregistrate și servicii furnizate de gazdă.

## 2. Probleme concrete descoperite și rezolvate

| Problemă verificată | Corecție și dovadă |
|---|---|
| O variabilă locală putea satisface patternul, dar încălca un tip rafinat înaintea unei scrieri. | Tipurile localelor sunt verificate în regresie, planificare globală, legarea premiselor și observații. Căutarea continuă după un martor incompatibil. Testul negativ execută zero scrieri. |
| Literalul `"asked"` putea deveni un necunoscut la o rescriere. | Compilatorul păstrează tipul lexical; serializerul folosește sursa, iar valorile noi rezervate primesc carrier explicit. Exemplarele care foloseau `property="asked"` ca pseudo-necunoscut au fost corectate cu `query.binding`. |
| Faptele SG și query-urile puteau folosi proiecții diferite. | `query.role` proiectează coerent atât informațiile, cât și interogările. Coliziunile de câmpuri cu valori diferite sunt respinse. |
| Două taskuri independente puteau împărți identitatea operației. | Identificator nou implicit pentru execuții fără jurnal; identificator stabil explicit obligatoriu cu jurnal. |
| Planificatorul putea alege un tool fără implementare înregistrată. | Disponibilitatea bindingurilor intră în selecția capabilităților. O alternativă disponibilă poate fi aleasă; o lipsă este raportată înaintea apelului. |
| `summary` putea elimina informația necesară actualizării memoriei sesiunii. | `onState` exportă separat o copie a stării și invalidărilor, independent de detaliile raportului. |
| O observație cu durată de o tură putea lăsa o valoare veche în memoria conversației. | Invalidările confirmate elimină întotdeauna starea veche, chiar dacă rezultatul nou nu este reutilizabil în tura următoare. |
| După invalidarea ultimei premise, un fallback putea reintroduce contextul anterior și repeta scrierea. | Starea inițializată goală este distinctă de eșecul inițializării. Proba independentă trece de la două scrieri la una, inclusiv după confirmarea variantei propuse. |
| Normalizarea ordinii rolurilor putea pierde afirmațiile din `given`. | Afirmațiile sunt păstrate când singura eroare este ordinea rolurilor. Cererea următoare folosește același fapt confirmat. |
| Un candidat restaurat putea pierde o preferință din original. | Restaurarea verifică relația dintre original și variantă; CNL și proba sunt recalculate. Eliminarea restricției este respinsă. |
| Confirmările puteau redeschide bugetul aceleiași ture. | Contabilitate cumulată a costului și apelurilor, inclusiv reinterpretare și reluare. |
| O reluare fără checkpoint putea porni o execuție nouă. | Sesiunea suspendată cere jurnalul original și `resume=require`; lipsa lui păstrează suspendarea și identitatea. |
| Un blocaj oferea prea puține informații pentru repararea catalogului. | Diagnostice SOP cu premise lipsă, tipuri incompatibile, provider absent/interzis, cicluri, bugete și condiții deja susținute. |

Regresiile principale sunt în [v6-review.test.mjs](../../tests/v6-review.test.mjs), iar cazurile conversaționale în [v6-dialogue.test.mjs](../../tests/v6-dialogue.test.mjs) și fișierele înrudite din `tests/`. Testele verifică valorile și absența apelurilor nedorite, nu doar un status de succes.

## 3. Cum se apropie o cerere imperfectă de execuție

Intrarea rămâne circuitul semantic al ultimei cereri. Sesiunea îl încearcă pe contextul activ, împreună cu preferințele persistente și depozitul configurat. Query-urile pot produce retrieval sau apeluri de căutare înainte să se ceară o clarificare.

Dacă sensul nu este declarat, un rol lipsește sau există mai multe entități compatibile, motorul construiește variante limitate: aliasuri declarate, asemănări de nume, completări ale rolurilor din surse declarate și selecții susținute de fapte. Fiecare variantă este un circuit SG păstrat integral, verificat structural și sondat fără apeluri. Generatorul CNL citește acel circuit.

```sop
@g semantic-goal.task concept="count-wrods" agent=assistant theme="notes.txt"
```

Poate produce întrebarea:

```text
Did you mean the following request? Please count words with file "notes.txt". Reply: Choose 1.
```

Varianta propusă este `count-words`, iar originalul rămâne în istoric. Alegerea pornește din nou verificarea și planificarea; eticheta `planned` a unei probe nu substituie observația rezultatului.

Modurile sunt `strict`, `ask` și `auto-equivalent`. Ultimul permite aplicarea unei echivalențe justificate unice numai dacă explorarea relevantă nu este trunchiată. O asemănare de nume nu devine automat echivalență. Politicile, filtrele și preferințele nu sunt eliminate pentru a obține un plan. [Algoritmul și limitele](../dialogue/interpretation.md) sunt documentate separat.

Un diagnostic identifică frontiera explorată. De exemplu, poate arăta că un cost a fost calculat, dar lipsește bugetul necesar comparației. Nu afirmă imposibilitatea universală a cererii atunci când doar modelul sau bugetul disponibil nu au oferit o continuare. Vezi [diagnostice](../dialogue/diagnostics.md).

## 4. Context curent și istoric consultabil

Sesiunea arhivează cererile originale și efective, observațiile acceptate și respinse, întrebările și răspunsurile. Afirmațiile și preferințele încă valabile participă la cererile următoare. Stările observate pot fi reutilizate conform `dialogue.memory`; receipt-urile și vechile taskuri nu se transformă automat în premise curente.

[Toolurile pentru istoric](../dialogue/history-tools.md) demonstrează că arhiva poate deveni o sursă interogabilă prin aceleași contracte și bindinguri. Exemplul numără inițial 3 cuvinte, primește o corecție și numără 4. Cereri ulterioare recuperează separat rezultatul istoric 3 și rezultatul 4, fără să reexecute taskurile vechi. Altă cerere recuperează originalul `count-wrods` și interpretarea `count-words`. O observație respinsă cu valoarea 99 nu este acceptată drept răspuns istoric.

Aceasta este o utilizare operațională a conversației, cu identități și dovezi. Relevanța și sensul unei întrebări despre istoric sunt declarate în catalog; nu există interpretare semantică nelimitată a tuturor textelor arhivate. Adaptorul demonstrativ inspectează liniar copia istoricului. Pentru istorii mari trebuie înlocuit cu o implementare indexată, păstrând aceleași contracte.

## 5. Integrări noi și dovezile lor

| Familie nouă | Ce execută | Dovezi |
|---|---|---|
| Dialog | 16 scenarii: compunere exactă, typo, alias, ambiguitate, argument lipsă, căutare, corecții, scriere, politici, restart, bugete și raport sumar. | [Sumar SOP](../../runs/dialogue/summary.sop), [parcurs](../dialogue/walkthrough.md). |
| Funcții și CLI | Calcul → comparație → formulare, prin două funcții și un proces real. | [Bindinguri](../tools/bindings.md), [urme](../../runs/tool-bindings). |
| Graf de precedență | Sortare topologică → răspuns CNL; șase cazuri, trei rezolvate și trei opriri pentru intrare imposibilă/invalidă. | [Integrare independentă](../tools/precedence.md), [urme](../../runs/precedence). |
| Disponibilitate | Unirea intervalelor → alegerea primului slot potrivit → formulare; nouă cazuri, patru reușite și cinci opriri declarate. | [Integrare prin skill](../knowledge/availability/README.md), [sumar](../../runs/availability/summary.sop). |
| Istoric conversațional | Trei scenarii cu mai multe ture: rezultate vechi/curente, original/efectiv, respingerea dovezilor invalide. | [Contracte și execuții](../dialogue/history-tools.md), [urme](../../runs/dialogue-history). |

Integrarea disponibilității a pornit într-un context separat de la codul și documentația a trei funcții ordinare. Agentul a folosit skillul actualizat, a declarat semantica, bindingurile și un pachet cu două fapte sintetice și a verificat cereri noi. Nu a modificat motorul. Un oracle separat verifică sloturile prin apartenența fiecărui minut la uniunea intervalelor, evitând reproducerea algoritmului sursă. Acesta este un test concret al procedurii de autorare, nu o rată estimată de succes pentru orice API.

## 6. Reproducere și interpretarea performanței

```sh
node --test tests/*.test.mjs
node scripts/tool-bindings-demo.mjs
node scripts/dialogue-demo.mjs
node scripts/precedence-demo.mjs
node scripts/availability-demo.mjs
node scripts/dialogue-history-demo.mjs
node scripts/benchmark-v6.mjs
node scripts/build-schemas.mjs
node scripts/build-control-options.mjs
node scripts/verify-package.mjs
```

Distribuția are 20 de profile generate proprii, 45 de controale și schema upstream păstrată. Verificatorul controlează coerența schemelor, parsarea circuitelor, profilele rapoartelor cunoscute, circuitele de progres, legăturile locale și absența fișierelor JSON publice/documentației în afara `docs/`. Nu pretinde validarea semantică universală a fiecărui fișier SOP arbitrar.

[Măsurarea v6](performance-v6.md) separă cazurile locale mici de dimensiunea bazei de cunoaștere. Mediana observată este 4,593 ms pentru o cerere exactă cu două apeluri și 68,938 ms pentru două funcții plus lansarea unui CLI real. Nu s-a efectuat o comparație cu un LLM sau o probă pe un miliard de fapte.

## 7. Generalitatea stabilită și următoarele limite

Un tool nou poate fi integrat fără modificarea planificatorului când sensul său este exprimat prin conceptele, tipurile, condițiile și outcome-urile profilului. Bindingurile acoperă funcții, argv și date finite; protocoalele speciale se împachetează într-un adaptor înregistrat. Aceasta permite ca un solver sau un algoritm complex să fie tratat ca o capacitate elementară și compus cu altele.

Nu este demonstrată completitudinea pentru orice circuit SG sau orice semantică posibilă. Modelele de efecte globale au un fragment explicit; listele sunt valori întregi și nu există `map` universal. CNL are o gramatică finită, reinterpretarea are bugete și reguli declarate. Un sens absent din catalog trebuie autorat; acumularea de fapte nu îl definește singură.

Pentru exploatare rămân responsabilitățile gazdei din [operare](../operations/README.md): controlul accesului la tooluri și date, ownership al execuțiilor, durabilitatea/adaptarea protocoalelor și măsurarea pe workloadul real. Checkpointurile sunt încă integrale, contextul conversațional are limite explicite, iar depozitul distribuit, leasingul și compactarea completă nu sunt implementate în această revizie.
