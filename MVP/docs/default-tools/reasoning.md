# Cele 60 de tooluri locale de raționament

Acest modul aduce algoritmi executabili pentru deducție, abducție, inducție, grafuri, constrângeri, calcule exacte și decizii. Fiecare tool are o descriere, schema intrării, condiții de folosire, un exemplu executat și statutul epistemic al rezultatului. Definițiile sunt în [reasoning.mjs](../../src/default-tools/reasoning.mjs); [indexul întregului catalog](catalog-index.md) enumeră toate cele 100 de capacități.

Catalogul operațional este [tools.sop](../../catalog/default/tools.sop), iar legarea implementărilor este [bindings.sop](../../catalog/default/bindings.sop). [knowledge.sop](../../catalog/default/knowledge.sop) descrie capacitățile ca fapte interogabile. Aceste descrieri pot ajuta alegerea unui tool; rezultatul este confirmat numai prin invocarea și verificarea lui.

## 1. Ce înseamnă un rezultat

Un rezultat are `status`, `complete`, `epistemic`, `value`, `evidence` și `summary`. Binderul adaugă `usable` și îl proiectează în `cognition-result` cu identitatea toolului și intrarea exactă. Acestea sunt receipt-uri despre o execuție. O ipoteză generată de abducție nu devine automat un fapt despre lumea aplicației.

| Situație | Reprezentare | Interpretare |
|---|---|---|
| Calculul cerut s-a încheiat | `status="ok" complete=true` | Poate satisface scopul toolului; răspunsul calculat poate fi și negativ. |
| Există progres, dar căutarea nu s-a încheiat | `status="partial" complete=false` | Păstrează rezultatele justificate și, unde algoritmul le are, frontiera ori domeniile reduse. |
| Un obiect cerut nu există în fragmentul complet explorat | `status="not-found" complete=false` | Nu satisface scopul pozitiv de a produce acel obiect. De exemplu, un graf finit nu conține traseul cerut. |
| Datele nu respectă contractul | `status="invalid" complete=false` | Nu rezultă o concluzie despre problema originală. |

`epistemic="entailed"` se referă la relația cu datele și modelul furnizat, nu certifică adevărul lor extern. `hypothesis` desemnează generalizări sau explicații presupuse. `candidate` desemnează o alegere euristică, o recomandare sau o stare de căutare. `summary` desemnează o agregare descriptivă. Absența unei dovezi după epuizarea bugetului este reprezentată prin `unknown`, nu printr-o concluzie negativă.

Pentru un rezultat negativ complet, este frecvent suficient `ok` împreună cu o valoare explicită: `satisfiable=false`, `verified=false` sau `consistent=false`. A fost rezolvată întrebarea de decizie. Pentru o comandă care cere efectiv un traseu sau un interval, lipsa lui folosește `not-found` și nu produce un succes fictiv.

## 2. Intrarea rămâne SOP

Un argument structurat folosește carrier-ele existente ale `semantic-goal`. Acesta este un circuit complet pentru calculul unui divizor comun:

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$gcd_1
@gcd_1 semantic-goal.info concept="value-record" quantity=2 theme=$gcd_2 theme=$gcd_3
@gcd_2 semantic-goal.info concept="value-field" property="a" theme=84
@gcd_3 semantic-goal.info concept="value-field" property="b" theme=30
```

Rezultatul este `gcd="6"`, împreună cu doi coeficienți întregi care satisfac identitatea Bézout. Numerele întregi pot fi exprimate ca șiruri la ieșirea aritmeticii exacte, pentru a nu pierde precizia în transportul JavaScript. `math.rational.evaluate` emite separat numărătorul, numitorul și fracția redusă.

Schema unui record de intrare declară câmpurile principale în catalog. Structura internă a formulelor, grafurilor sau constrângerilor este verificată de implementarea toolului. Un `Record` deschis permite date suplimentare necesare altor etape ale aceleiași probleme; acest lucru nu elimină verificările algoritmice ale câmpurilor consumate.

## 3. Compunere reală prin premise

În această bibliotecă, toate etapele unei compuneri primesc aceeași intrare originală. Rezultatul unui prerechizit este legat separat ca argument de evidență. Astfel, identitatea problemei rămâne stabilă, iar algoritmul următor consumă produsul anterior fără să-l recalculeze în secret.

De exemplu, `logic.horn.explain` cere un rezultat complet al lui `logic.horn.forward`, care cere `logic.horn.normalize`. Descrierea compilată conține un pattern de această formă:

```sop
@need_forward kb.pattern concept="cognition-result" tool="logic.horn.forward" input=?input usable=true complete=true status="ok" value=?evidence_deduction
```

Bindingul transmite valoarea confirmată în portul de evidență. Implementarea explicației selectează strămoșii dovezii deja obținute; nu rulează încă o dată închiderea Horn. Cererea de explicație nu trebuie să enumere cele trei taskuri: planificatorul regresează prin contracte.

| Scop solicitat | Capacități care se compun | Utilitatea produsului intermediar |
|---|---|---|
| Explică o concluzie | `logic.horn.normalize` → `logic.horn.forward` → `logic.horn.explain` | Formă validată, apoi fapte și suporturi, apoi dovada relevantă. |
| Propune explicații minimale | `logic.abduction.enumerate` → `logic.abduction.minimal` | Explicații suficiente și consistente, apoi filtrarea prin incluziune. |
| Alege o observație discriminantă | Enumerare → minimalizare → `logic.abduction.discriminate` | Consecințele care diferă între ipotezele rămase. |
| Rezolvă un CSP finit | `csp.normalize` → `csp.ac3` → `csp.solve` | Domenii corecte, eliminarea valorilor fără suport, apoi căutare redusă. |
| Prezice într-un fragment inductiv | `induction.conjunction.learn` → `induction.conjunction.predict` | Ipoteza învățată și verificarea consistenței ei pe exemple. |
| Găsește un slot continuu | `interval.normalize` → `interval.earliest-fit` | Uniunea ordonată a intervalelor, fără fragmentare artificială. |
| Recomandă o acțiune după o observație | `probability.bayes` → `decision.expected-utility` | Posteriorul calculat, apoi evaluarea utilităților declarate. |

`graph.normalize` este prerechizitul comun celor nouă operații de analiză a grafurilor. Aceste dependențe sunt date ale catalogului. În implementările algoritmilor nu există ramuri care testează identificatorul scenariului demonstrativ.

## 4. Familiile și limitele lor precise

### Deducție Horn — 6 tooluri

`logic.horn.normalize`, `forward`, `explain`, `consistency`, `backchain` și `verify-proof` operează asupra unor reguli ground: fiecare regulă are o identitate, o listă `when` și o concluzie `then`. Nu există cuantificatori sau instanțiere de termeni în acest fragment local. Normalizarea acceptă cel mult 2.000 de reguli și 2.000 de fapte, iar un corp are cel mult 128 de premise.

`forward` calculează un punct fix prin scanări repetate. Fiecare concluzie păstrează regula și premisele care o justifică. `backchain` explorează regresiv și detectează ciclurile pe ramura activă. `verify-proof` verifică separat pașii ordonați împotriva faptelor și regulilor originale. Un pas care citează o premisă încă nedovedită este respins.

Literalul `~p` exprimă negare explicită. `p` și `~p` sunt detectate ca contradicție; nu se aplică explozia logică și nu se inventează fapte din lipsa unei afirmații. Pentru instanțe foarte mari, există algoritmi de satisfiabilitate Horn liniari, descriși de [Dowling și Gallier, 1984](https://www.sciencedirect.com/science/article/pii/0743106684900141). Toolul demonstrativ folosește scanarea cu buget și nu revendică acea complexitate liniară.

### Logică propozițională — 6 tooluri

`logic.proposition.evaluate`, `satisfy`, `entails`, `equivalent`, `counterexample` și `logic.cnf.unit-propagate` folosesc formule finite cu operatorii `atom`, `true`, `false`, `not`, `and`, `or`, `implies`, `iff`, `xor`. Operatorii sunt interpretați direct; nu se evaluează cod primit în date.

Tabelele de adevăr acceptă cel mult 20 de atomi. Enumerarea poate fi exponențială și se oprește explicit la `maxWork`. Un contraexemplu găsit este suficient pentru a respinge o afirmație; lipsa lui justifică o concluzie universală numai după epuizarea completă a spațiului relevant. Propagarea unitară poate demonstra satisfacerea tuturor clauzelor sau un conflict, dar un reziduu fără unități rămâne nedecis.

### Abducție locală — 5 tooluri

`logic.abduction.enumerate`, `minimal`, `discriminate`, `check` și `rank` disting generarea unei explicații de demonstrarea adevărului cauzei. Intrarea precizează observațiile, regulile și universul de literale care pot fi presupuse. Sunt enumerate subseturi ale cel mult 18 abducibile. O explicație trebuie să fie consistentă și să deducă toate observațiile.

Minimalitatea este prin incluziune, în universul declarat. Nu este automat minimă ca preț sau probabilitate; `rank` folosește costurile explicite. `discriminate` găsește consecințe care separă ipotezele și le ordonează după echilibrul partițiilor. Nu inventează probabilități ale cauzelor. `maxExplanations` limitează ieșirea, implicit la 256; o enumerare trunchiată nu este prezentată drept completă.

Modelarea explicită a sistemului și a observațiilor are legătură cu tradiția diagnosticului formal, de exemplu [Reiter, 1987](https://www.sciencedirect.com/science/article/pii/0004370287900622). Această implementare este enumerarea unui fragment abductiv Horn finit, nu implementarea completă a teoriei diagnosticului lui Reiter.

### Inducție — 5 tooluri

`induction.conjunction.learn`, `predict`, `sequence.fit`, `table.counterexamples` și `rule.score` lucrează cu exemple etichetate sau secvențe numerice. Învățarea conjuncției păstrează egalitățile comune tuturor exemplelor pozitive. Dacă această ipoteză acceptă un exemplu negativ, fragmentul nu conține o conjuncție compatibilă cu toate datele. Predicția devine `unknown` când ipoteza este inconsistentă sau lipsesc trăsături necesare.

Toolul pentru secvențe încearcă familii aritmetice, geometrice și pătratice, cu toleranță explicită. Oricâte valori finite ar fi fost observate, continuarea rămâne o ipoteză. Scorurile măsoară precizia, recall-ul și acuratețea pe exemplele primite; nu sunt estimări automate ale generalizării pe alte distribuții.

### Grafuri — 10 tooluri

Familia include validarea, accesibilitatea, Dijkstra, ordonarea topologică, componentele tare conexe, punctele de articulație, pădurea minimă Kruskal, bipartiția, drumul critic și verificarea unui traseu. Graful are cel mult 512 de noduri și 10.000 de muchii. Nodurile au identități unice; toate capetele muchiilor sunt declarate.

Dijkstra cere ponderi nenegative. Distanțele tentative sunt costuri de trasee deja cunoscute, deci limite superioare pentru distanța optimă, nu limite inferioare. Ordonarea topologică raportează separat reziduul blocat; acesta poate conține și descendenți ai unui ciclu. Drumul critic modelează numai precedența și duratele nodurilor, fără resurse concurente. O pădure minimă poate avea mai multe componente. Validarea unui traseu nu demonstrează optimalitatea sa.

### Constrângeri finite — 6 tooluri

`csp.normalize`, `ac3`, `solve`, `verify`, `all-different` și `mrv` acceptă cel mult 24 de variabile, 64 de valori pe domeniu și 1.000 de constrângeri binare. Relațiile sunt egalitate, diferență, ordine numerică sau un tabel explicit de perechi admise. Propagarea păstrează motivul eliminării fiecărei valori. Căutarea folosește minimum remaining values, apoi backtracking limitat. Verificarea unei asignări citește din nou cerințele originale.

Separarea dintre eliminarea inconsistențelor locale și căutarea unei soluții complete este motivată de [Mackworth, 1977](https://www.cs.ubc.ca/~mack/Publications/AI77.pdf). AC-3 nu este confundat cu un solver complet. Toolul `all-different` testează existența unei potriviri perfecte pentru fiecare valoare; el tratează această singură constrângere globală, fără a rezolva automat și celelalte relații ale CSP-ului.

### Aritmetică și calcule — 8 tooluri

Familia conține expresii raționale exacte, gcd/Bézout, invers modular, teorema chineză a resturilor cu moduli posibil ne-coprimi, sisteme liniare raționale, polinoame, statistică descriptivă și conversii de unități.

Operațiile exacte folosesc întregi mari intern și șiruri de fracții la graniță. Sistemele liniare au cel mult 12 ecuații și 12 necunoscute; rezultatul poate include o soluție particulară și baza nucleului. Expresiile sunt limitate ca adâncime, număr de noduri și mărime a întregilor. Împărțirea la zero, `0^0` și operatorii necunoscuți sunt respinși.

Polinoamele, statisticile, probabilitățile și unitățile folosesc aritmetica numerică JavaScript, cu verificări de finititudine. Unitățile sunt definite explicit prin dimensiune, scară și offset; un nume asemănător nu justifică o conversie. Toolul nu importă singur un sistem universal de unități.

### Mulțimi, relații, intervale și matching — 7 tooluri

Operațiile pe mulțimi folosesc identitate exactă. Închiderea tranzitivă emite perechi justificate și poate rămâne parțială. Clasele de echivalență sunt generate din egalități declarate. Intervalele sunt semi-deschise și folosesc o singură unitate numerică; normalizarea unește suprapunerile și adiacențele. Matchingul bipartit folosește drumuri augmentante și poate raporta un matching valid înainte să fi demonstrat cardinalitatea maximă.

### Probabilitate și decizie — 7 tooluri

Familia cuprinde Bayes, entropie, utilitate așteptată, frontiera Pareto, maximin, set cover greedy și câștig informațional. Toate distribuțiile și utilitățile sunt intrări explicite. Probabilitățile trebuie să fie normalizate, iar condiționarea pe un eveniment de probabilitate zero este respinsă.

Un cover greedy demonstrează acoperirea cerințelor când reușește, dar păstrează `optimality="not-established"`. O recomandare prin utilitate sau maximin păstrează statutul `candidate`. Câștigul informațional presupune un tabel de likelihood-uri coerent pentru fiecare ipoteză și rezultat; nu atribuie singur adevăr empiric acelui tabel.

## 5. Bugete și rezultate intermediare

`maxWork` este un buget local al algoritmului, separat de numărul apelurilor și de bugetul planificatorului. Implicit este 10.000, cu valori admise între 1 și 1.000.000. Operațiile de căutare numără pași relevanți: inspectări de premise, asignări, comparații de valori, muchii ori ramuri. Normalizările și calculele simple sunt limitate în primul rând prin dimensiunile fixe ale intrării; parametrul nu este un contor universal al instrucțiunilor CPU.

O limită locală nu este un deadline preemptiv. Execuția JavaScript sincronă poate fi întreruptă ferm numai de gazdă, de exemplu într-un worker. Sesiunea poate ceda între apeluri și poate comunica progresul fără să afirme că taskul final s-a încheiat.

Produsele intermediare utile includ închiderea Horn parțială, domeniile CSP reduse, o dovadă deja verificată, un matching valid, cerințele rămase neacoperite și o listă de ipoteze încă de discriminat. Toolurile de ghidare pot decide ce pas urmează sau ce întrebare trebuie adresată. O metrică euristică mai bună nu dovedește că distanța reală până la soluție s-a redus în orice problemă.

Aceste tooluri sunt pentru subprobleme selectate. Nu primesc miliarde de fapte într-un singur record. Selecția din corpus, proveniența și limitele retrieval-ului aparțin serviciului de cunoaștere și stratului `intuition-relevance`; verificarea locală operează apoi pe premisele recuperate.

## 6. Dovezi de implementare

[Suita dedicată](../../tests/v7-reasoning.test.mjs) are 78 de teste: câte un rezultat verificat pentru fiecare tool, verificarea registrului și teste independente pentru proprietățile algoritmilor. Ea compară:

- închiderea Horn cu toate modelele Booleene ale unor sisteme finite;
- traseele cu relaxare independentă, componentele cu accesibilitate reciprocă, articulațiile cu eliminarea nodurilor și arborii minimi cu enumerarea arborilor;
- CSP, all-different și matching cu enumerarea asignărilor mici;
- calculele exacte cu identități Bézout, congruențe și substituție în ecuațiile originale;
- sloturile de interval cu un oracle independent bazat pe apartenența fiecărei unități întregi.

Sunt verificate și inputuri nevalide, modificarea accidentală a intrării, bugete epuizate, lipsa dovezilor și păstrarea statutului de ipoteză. Reviewul a corectat inclusiv rescheduling-ul AC-3 pentru mai multe constrângeri între aceleași variabile și eticheta incorectă a distanțelor tentative Dijkstra.

```sh
node --test tests/v7-reasoning.test.mjs
```

Verificarea separată de integrare folosește toate cele 100 de contracte în fiecare execuție, inclusiv toolurile de conversație și ghidare. [Suita de integrare](../../tests/v7-catalog.test.mjs) execută 100 de cereri și verifică 131 de apeluri native reale. Pentru fiecare dependență compară argumentul primit de consumator cu valoarea confirmată de observația furnizorului; un rezultat fabricat doar de planificator nu ar trece această verificare. Cele două suite au împreună 188 de teste care trec.

[Demonstrația reproductibilă](../../scripts/default-tools-demo.mjs) produce pentru fiecare tool cererea semantic-goal, apelurile efective, planurile, observațiile, diagnosticul și progresul. Rezultatul agregat este în [summary.sop](../../runs/default-tools/summary.sop), iar verificările și stările epistemice sunt în [verification.sop](../../runs/default-tools/verification.sop). `answer.progress-cnl` încheie redactarea unui răspuns despre progres, în timp ce observația sa `guidance.frontier-step` păstrează explicit faptul că problema de traseu nu este rezolvată.

```sh
node scripts/default-tools-demo.mjs
node --test tests/v7-catalog.test.mjs tests/v7-reasoning.test.mjs
```

Exercițiile acestea stabilesc proprietățile fragmentelor implementate. Generalitatea bibliotecii vine din faptul că un solver local poate fi înlocuit sau extins păstrând contractul, iar același motor îi folosește produsele în alte cereri. Adăugarea unei teorii noi cere o descriere semantică și o implementare verificată a acelei teorii.
