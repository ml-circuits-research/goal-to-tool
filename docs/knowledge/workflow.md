# Procedură: de la cunoaștere nouă la comportament verificat

## 1. Definește rezultatul pe care îl verifici

Scrie o cerere semantic-goal concretă și criteriul observabil de reușită înainte de import. Pentru exemplul livrat:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="pump-17" given=$external
@external semantic-goal.preference concept="knowledge" property="store" theme="external"
```

Reușita înseamnă un `quote-report` pentru `pump-17`, cu suma calculată din durata și tariful declarate, plus comparația cu bugetul. Nu înseamnă repararea echipamentului. Niciun tool al acestui catalog nu efectuează o reparație. Sensul taskului este declarat în [catalog](../../examples/knowledge-authoring/catalog.sop), iar algoritmii în [adaptoare](../../examples/knowledge-authoring/adapters.mjs).

Separă cererile care trebuie să reușească de cele care trebuie să rămână fără soluție justificată. Include un ID nou, un model necunoscut, o condiție de eligibilitate nesatisfăcută și o valoare de sursă nemapată. Aceste exemple împiedică confundarea memorării unor răspunsuri cu reutilizarea contractelor.

## 2. Identifică exact ce lipsește

| Observație | Modificarea potrivită |
|---|---|
| Conceptul și toolurile există; lipsește echipamentul cerut | Adaugă un lot de fapte, fără a schimba motorul. |
| Două surse numesc același lucru diferit | Declară o mapare cu justificare și teste de coliziune. |
| Faptele necesare există, dar relația lor nu este declarată | Adaugă o regulă în fragmentul logic suportat. |
| Cererea semantică folosește roluri care nu corespund câmpurilor de domeniu | Adaugă `query.role` sau sensul scopului prin `goal.want`. |
| Este necesar un calcul ori un efect care nu are producător | Adaugă un contract și un adaptor; importul de fapte nu inventează calculul. |
| Este cerut un mecanism absent, de exemplu executarea generică pe o colecție | Proiectează acel mecanism sau un tool de lot; nu îl ascunde într-o descriere textuală. |

## 3. Fixează semantica înaintea mapării coloanelor

Pentru fiecare concept, precizează în catalog și în documentația domeniului:

- Ce reprezintă o instanță și ce identifică `fact.key`.
- Sensul fiecărui câmp, unitatea, tipul, valorile admise și politica pentru valori absente.
- Dacă este stare curentă (`state`), dovadă istorică (`receipt`) sau concluzie calculată de reguli (`derived`).
- Sursa autorizată să actualizeze acel fapt și timpul la care informația a fost observată.
- Ce query, regulă sau precondiție consumă informația.

În exemplu, `rateCentsPerHour=8000` este un tarif de 8.000 de eurocenți pe oră. Numărul `8000` nu este automat convertit din euro, lei sau secunde. O sursă cu alte unități cere o conversie explicită în adaptorul de pregătire; maparea CSV livrată nu interpretează unități.

`observedAt` este un număr de milisecunde UTC de la epoch. Momentul importului nu înlocuiește automat momentul observării. Pentru o sursă care nu furnizează un timp justificabil, păstrează timpul necunoscut; nu fabrica prospețime.

## 4. Construiește pachetul și o bază de staging

Un pachet conține manifestul SOP, catalogul complet și fișierele locale declarate în manifest. Căile rămân în directorul pachetului. Nu există cod JavaScript indicat de manifest pentru a fi executat automat. Adaptoarele de tooluri sunt furnizate separat de aplicația gazdă.

Pornește de la [pachetul de mentenanță](../../examples/knowledge-authoring/manifest.sop) și schimbă numai ceea ce presupune noul domeniu. Păstrează sursele originale și descrierea transformărilor. Când un mapping pretinde că două identificatoare denumesc aceeași entitate, înregistrează motivul în revizia pachetului; verificatorul poate valida forma mappingului, nu realitatea echivalenței.

```sh
node scripts/knowledge.mjs validate examples/knowledge-authoring/manifest.sop
node scripts/knowledge.mjs preview examples/knowledge-authoring/manifest.sop --db staging.sqlite
```

`validate` nu deschide o bază. `preview` nu modifică faptele, dar poate crea fișierul bazei și metadatele sale dacă acestea nu există. Pentru evaluare izolată, folosește o cale de staging dedicată. Previzualizarea produce un digest al conținutului pachetului, snapshotul bazei și decizia pentru fiecare intrare: inserare, actualizare, reîmprospătare, neschimbat sau respingere.

## 5. Examinează conflictele, apoi aplică exact lotul verificat

Politicile executate sunt:

| Politică | Fapt nou | Aceeași valoare și sursă | Valoare diferită |
|---|---|---|---|
| `reject-conflict` | Inserează. | Poate reîmprospăta timpul; un replay identic nu modifică generația. | Respinge. |
| `same-source-newer` | Inserează. | Păstrează dovezile mai bune; replay-ul este neschimbat. | Acceptă numai aceeași sursă și un timp cunoscut strict mai nou. |

O sursă diferită nu câștigă automat pentru că are un timestamp mai mare. Un conflict din lot respinge întregul lot. Valorile diferite pentru aceeași identitate în același lot nu sunt rezolvate prin ordinea liniilor. Cunoașterea `derived` nu se importă ca rezultat deja demonstrat; importă premisele și lasă regulile să producă justificarea.

Următoarea comandă este un șablon: înlocuiește cele două valori între unghiuri cu valorile exacte din raportul `preview`.

```sh
node scripts/knowledge.mjs import examples/knowledge-authoring/manifest.sop --db staging.sqlite --snapshot '<snapshot-din-preview>' --digest '<digest-din-preview>'
node scripts/knowledge.mjs check examples/knowledge-authoring/manifest.sop --db staging.sqlite
```

Dacă fișierele s-au schimbat, obții `stale_package`. Dacă baza s-a schimbat, obții `stale_snapshot`. Refă previzualizarea și reevaluează diferențele. Nu înlocui automat tokenurile într-o buclă care ascunde schimbarea de conținut sau conflictele.

`check` rulează după import și nu anulează singur importul dacă o verificare eșuează. De aceea staging-ul și testele de acceptare preced aplicarea în baza utilizată de serviciu.

## 6. Dovedește utilizarea semantică

Execută cel puțin următoarele verificări, adaptate schimbării:

| Tip de schimbare | Test pozitiv | Test de graniță |
|---|---|---|
| Date | Query-ul recuperează valoarea canonică și proveniența. | Alias necunoscut, timestamp vechi, identitate conflictuală. |
| Regulă | Premisele din surse distincte produc concluzia așteptată. | Lipsa unei premise nu produce concluzia; retragerea suportului o invalidează. |
| Tool | Un scop conduce la apelul corect, cu argumentele determinate din fapte. | Rezultat incompatibil, precondiție pierdută, timeout sau efect incert, după natura toolului. |
| Scop/query | Rolurile semantic-goal se proiectează corect și valoarea cerută este legată. | Valori multiple cer clarificare; absența unei valori nu este umplută prin presupunere. |

Pentru fiecare caz păstrează cererea, planurile, observațiile și circuitul de progres. Verifică rezultatul printr-un criteriu independent de simplul `status="solved"`: suma calculată, o stare reală a adaptorului, absența unui apel interzis sau aceeași identitate a efectului după restart. Nu scrie adaptoare care răspund după numele cazului de test.

[Testul livrat](../../tests/v5-knowledge-demo.test.mjs) verifică sursele premiselor, suma de 12.000 de eurocenți, refuzul justificării pentru cazuri neacoperite și reutilizarea aceluiași catalog pentru o entitate adăugată ulterior.

## 7. Declară separat preferințele și politicile

Preferințele operaționale se exprimă prin `semantic-goal.preference` în cerere sau context. [Registrul celor 41 de controale](../../catalog/control-options.sop) și [ghidul preferințelor](../guides/preferences.md) precizează ce interpretează efectiv motorul. De exemplu, această cerere folosește depozitul extern și cere un timeout de două secunde pentru un apel:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="pump-17" given=$external given=$timeout
@external semantic-goal.preference concept="knowledge" property="store" theme="external"
@timeout semantic-goal.preference concept="execution" property="call-timeout" quantity=2 unit="second"
```

Faptele unei surse nu pot înlocui implicit aceste opțiuni. Un rând importat care spune că un echipament este eligibil nu anulează interdicția executării unui tool și nu mărește bugetul aplicației. În catalog, `policy.scope` stabilește categoriile de tooluri admise pentru query sau task, `policy.forbid` exprimă o interdicție, iar `policy.penalty` adaugă un cost unui candidat admis. O penalitate nu anulează o interdicție, iar preferințele cererii nu pot depăși limitele ferme ale gazdei.

Când adaugi o regulă de business, decide dacă ea descrie un fapt derivabil, o condiție de apel sau o politică de utilizare. Nu importa preferințele drept adevăruri factuale derivate. Testează separat modificarea comportamentului de selecție și păstrarea interdicțiilor, folosind aceeași bază de fapte.

## 8. Publică o revizie reproductibilă

Păstrează manifestul, fișierele sursă, catalogul, digestul, raportul de import și rezultatele de acceptare. Versiunea pachetului este un identificator declarat; digestul identifică octeții verificați. Acestea au funcții diferite.

Pentru o bază existentă, repetă previzualizarea pe ținta reală și aplică numai după analiza diferențelor. O copie de staging nu oferă un token de snapshot valabil pentru altă bază. Schimbarea regulilor și contractelor cere și un catalog nou în gazdă; reluarea unui checkpoint cu alt catalog rămâne refuzată de mecanismul existent de identitate a execuției.

Raportul agentului care adaugă cunoașterea trebuie să precizeze: ce surse a folosit, ce echivalări a introdus, ce comportamente noi a demonstrat, ce cazuri rămân neacoperite și ce comenzi refac verificarea. Numărul de fire importate nu ține loc de aceste dovezi.
