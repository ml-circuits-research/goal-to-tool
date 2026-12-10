# Planificare globală a unei conjuncții de scopuri

## 1. Problema rezolvată

Scopul poate cere simultan un API pornit și o bază de date migrată. Migrarea cere însă API-ul oprit. Urmărirea primei condiții până la capăt poate porni API-ul prea devreme, obligând apoi motorul să îl oprească. Planificarea globală caută o succesiune ale cărei efecte finale satisfac **toate** condițiile, inclusiv cele deja adevărate la început.

[Catalogul demonstrației](../../examples/global/catalog.sop) descrie trei operații: pornire, oprire și migrare. [Adaptorul](../../examples/global/run.mjs) verifică efectiv precondițiile asupra stării simulatorului. Datele inițiale sunt:

```sop
@api semantic-goal.info concept="service" property="stopped" theme="api"
@db semantic-goal.info concept="database" property="pending" theme="db"
```

[Cererea](../../examples/global/request.sop) cere planificare globală printr-o preferință semantic-goal:

```sop
@task semantic-goal.task concept="deploy" agent=assistant theme="api" instrument="db" given=$global
@global semantic-goal.preference concept="planning" property="mode" theme="global"
```

În catalog, `deploy` are două condiții `goal.want`: `service(theme=?theme, property="running")` și `database(theme=?instrument, property="migrated")`. Ordinea lor în catalog nu obligă executivul global să atingă mai întâi prima condiție.

## 2. Semantica suplimentară declarată pentru efecte

Un `tool.provide` spune că un tool poate produce un rezultat. Pentru a compara stări viitoare, motorul mai are nevoie de un model al modificărilor. Aceste declarații fac parte din catalog, nu din cerere:

```sop
@start_transition tool.transition tool=$start outcome="ok" complete=true
@start_delete tool.effect transition=$start_transition action="delete" pattern=$service_selector
@start_add tool.effect transition=$start_transition action="add" pattern=$running
```

Referințele sunt definite în catalogul complet. `service_selector` identifică starea serviciului prin `theme=?service`; `running` este starea completă `service`, cu aceeași identitate și `property="running"`.

| Tip | Câmpuri | Semnificație |
|---|---|---|
| `tool.transition` | `tool`, `outcome`, `complete`, `description` opțional | Model al unui rezultat de continuare cunoscut al toolului |
| `tool.effect` | `transition`, `action`, `pattern` | Adăugarea unei stări complete sau ștergerea stărilor potrivite unui selector |

`action` este `add` sau `delete`. În profilul implementat, efectele modifică fapte `mode="state"`. Faptele derivate sunt retrase după invalidarea suportului și reconstruite prin reguli.

`complete=true` afirmă că modelul include toate efectele de stare relevante ale rezultatului selectat. Încărcătorul verifică acoperirea observațiilor de stare și a invalidărilor declarate în contract. O invalidare generală nu poate fi ascunsă de un model care șterge doar o resursă. Această verificare compară declarații; adaptorul rămâne responsabil pentru corespondența cu sistemul extern.

Efectele folosesc numai parametri și variabile locale legate din precondiții. O valoare care va fi aflată abia din răspuns nu poate fi inventată în simularea stării viitoare. Pentru un asemenea tool se obține întâi observația, apoi se replanifică.

## 3. Căutarea efectivă

Algoritmul din [global-planner.mjs](../../lib/global-planner.mjs) folosește A* cu o coadă binară și stări persistente:

1. Păstrează conjuncția scopurilor și verifică identitățile incompatibile. Selectează conceptele folosite de scopuri, modele, reguli și politici; include suporturile lor. Nu folosește similaritate aproximativă.
2. Leagă precondițiile prin indexuri și unificare. Domeniul complet de constante este construit numai dacă au rămas parametri liberi; aceștia sunt limitați prin tipuri și bugetul de instanțiere.
3. Aplică politicile și costurile nenegative. Fiecare succesor modifică un overlay al stării părinte, fără clonarea și reindexarea întregii stări. Inferența moștenește cursorul părintelui.
4. Prioritatea este `g+h`. Limita inferioară `h` folosește costul minim al producătorilor direcți ai scopurilor de stare și numărul de identități de stare lipsă raportat la numărul maxim de efecte aditive per acțiune. Scopurile derivate nu contribuie la această numărătoare. Numărul condițiilor lipsă este și criteriu de departajare.
5. Identitatea stării folosește diferențele exacte față de starea inițială, inclusiv suporturile. Frontiera păstrează perechi nedominante cost/adâncime; o cale mai ieftină, dar prea adâncă, nu elimină automat o alternativă mai scurtă.
6. Succesul necesită satisfacerea conjuncției în aceeași stare. Bugetele pot trunchia căutarea; rezultatele sunt relative la modelele și domeniul finit declarate, nu la toate operațiile posibile în lume.

În testul cu 20 de resurse independente, algoritmul găsește 20 de apeluri cu cost total 20, după 20 de expansiuni și 1.010 instanțieri. Acesta este un caz favorabil euristicii, nu o garanție pentru orice planificare.

Modelul are un singur rezultat optimist per tool. Ramurile de eroare sunt tratate de bucla de observație și replanificare, nu ca o politică contingentă exhaustivă în acest algoritm.

## 4. Ce se compilează și ce se execută

Pentru demonstrație, căutarea alege:

| Apel | Precondiții în starea corespunzătoare | Efect prevăzut |
|---|---|---|
| `database.migrate(service="api", database="db")` | API oprit, bază de date în așteptare | Bază de date migrată |
| `service.start(service="api")` | API oprit | API pornit |

Circuitul conține două apeluri, cu o dependență de la migrare la pornire. Numai primul apel este executat. După observația migrării, memoria reală este actualizată și continuarea se calculează din nou. Dacă migrarea nu produce rezultatul prevăzut, efectul ipotetic nu devine fapt confirmat.

Varianta `changed` introduce o modificare concurentă: API-ul pornește după planificare, înaintea primei migrări. Adaptorul întoarce `conflict` și starea observată, fără să migreze. Continuarea globală devine oprire → migrare → pornire. Planul inițial nu este executat mecanic până la capăt.

Un plan global nu încheie cererea prin propria sa existență. `solved` apare doar după ce observațiile și regulile asupra lor susțin simultan toate condițiile cerute.

Urma progresului păstrează un nod `conjunction`, fiecare condiție `requirement` și apelurile candidate. Numai premisele primului apel sunt legate de fapte efectiv confirmate în acel moment. Stările viitoare folosite în căutare nu apar ca fapte observate în memorie.

## 5. Lipsa informației și lipsa unui model

Un tool de citire poate aduce o versiune, o identitate sau un rezultat calculat care lipsește. Executivul poate folosi regresia existentă pentru a găsi un astfel de prim apel, apoi reia căutarea globală după observație. Acest pas de explorare trebuie să fie `read` sau `pure`; nu este permisă executarea unei scrieri în afara planului global pentru a masca lipsa unui model.

Dacă prima operație utilă ar fi o scriere fără un model suficient, cererea globală se oprește explicit. A declara un tool generic de rulare a comenzilor nu furnizează automat efectele tuturor comenzilor. Fiecare operație care participă la planificarea globală trebuie să își descrie efectele relevante sau să fie precedată de un tool care produce o reprezentare verificabilă a lor.

Modul `auto` folosește planificarea globală pentru conjuncții numai dacă analiza conceptelor relevante găsește modele pentru toți furnizorii de scriere relevanți. Analiza urmărește premisele toolurilor și ale regulilor. În celelalte cazuri, păstrează regresia reactivă. Modul `global` cere această disciplină explicit. Alegerea este o politică a cererii, nu o schimbare ascunsă a sensului scopului.

## 6. Contradicție, imposibilitate în model și buget

Aceste rezultate sunt diferite:

- `inconsistent_goal`: de exemplu, același serviciu trebuie să aibă simultan `property="running"` și `property="stopped"`. Cheia declarată în `fact.key` dovedește incompatibilitatea în model.
- `blocked`: căutarea finită s-a închis fără o cale care să satisfacă întreaga conjuncție. Acest rezultat este relativ la modelele și valorile disponibile.
- `budget`: limita de stări, adâncime sau instanțieri a fost atinsă. Nu dovedește inexistența unui plan.
- `not_applicable`: interfața internă a planificatorului nu are scopuri determinate sau modele. Executivul decide dacă poate obține mai întâi o observație ori trebuie să ceară un model.

Bugetele pot fi cerute astfel, prin fire adăugate în `given` al taskului:

```sop
@states semantic-goal.preference concept="planning" property="max-states" quantity=2000
@depth semantic-goal.preference concept="planning" property="global-depth" quantity=30
@groundings semantic-goal.preference concept="planning" property="max-groundings" quantity=50000
```

Valorile sunt numere întregi pozitive. `max-states` limitează stările expandate, `global-depth` numărul de acțiuni dintr-o cale, iar `max-groundings` încercările de legare examinate. Limitele hostului pot restrânge preferințele cererii.

## 7. Reproducere

```sh
node --test tests/global-planning.test.mjs
node examples/global/run.mjs --write
```

Rezultatele generate de această livrare sunt:

| Mod | Rezultat | Apeluri | Efecte ale toolurilor |
|---|---|---:|---:|
| [Global](../../examples/global/results-global/report.sop) | `solved` | 2 | 2 |
| [Reactiv](../../examples/global/results-reactive/report.sop) | `budget` | 40 | 40 |
| [Contradictoriu](../../examples/global/results-conflict/report.sop) | `inconsistent_goal` | 0 | 0 |
| [Inaccesibil în model](../../examples/global/results-unreachable/report.sop) | `blocked` | 0 | 0 |
| [Schimbare concurentă](../../examples/global/results-changed/report.sop) | `solved` | 4 | 3 |

Modul reactiv alternează pornirea și oprirea: după oprirea necesară migrării, prima condiție cere din nou pornirea. Replanificarea globală păstrează conjuncția și rezolvă migrarea înaintea pornirii. Schimbarea concurentă este un incident al mediului; cele trei efecte proprii ale toolurilor sunt oprirea, migrarea și pornirea.

[Testele](../../tests/global-planning.test.mjs) verifică păstrarea conjuncției, ordinea migrării înaintea pornirii, lipsa modificărilor asupra memoriei reale în timpul căutării, contradicțiile, ciclurile finite, bugetele, regulile derivate, politicile și modele cu efecte omise. Execuțiile scriu separat rezultatele modurilor global, reactiv, contradictoriu, inaccesibil și modificat concurent în subfolderele exemplului. Nu se efectuează operații asupra unui API real.
