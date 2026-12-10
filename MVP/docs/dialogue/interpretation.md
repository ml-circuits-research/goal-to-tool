# Cum sunt generate și verificate reinterpretările

V8 separă două operații concrete: repararea propusă a unei interpretări și completarea unui argument cu tip declarat. Ambele păstrează cererea originală și produc un circuit efectiv verificabil. Niciuna nu introduce un parser liber de limbaj natural.

## Declarațiile necesare

Schema este în [schemas/interpretation.sop](../../schemas/interpretation.sop). Metadatele unui domeniu sunt distincte de contractele operaționale:

```sop
@alias interpretation.alias kind="task" from="word-count" to="count-words" equivalent=true reason="The application defines both names as the same task."
@target interpretation.slot concept="count-words" role="theme" fromConcept="file" fromRole="path" label="file"
@destination interpretation.slot concept="copy-file" role="destination" datatype="string" label="destination path"
@count cnl.intent concept="count-words" verb="count words"
@file_role cnl.role concept="count-words" role="theme" label="file"
@file_name cnl.concept concept="file" label="file"
```

`interpretation.alias` leagă două concepte. Ținta trebuie să existe în catalog. `equivalent=true` este o declarație semantică a autorului domeniului; `equivalent=false` permite numai o propunere de confirmat.

`interpretation.slot` declară un argument al intenției. Cu `fromConcept/fromRole`, îi leagă valoarea de un rol al faptelor eligibile; tipul provine din `fact.slot`. Cu `datatype`, cere explicit un tip existent în catalog. Acesta poate fi scalar, record sau listă. Pentru un record, clarificatorul folosește câmpurile `type.field`; pentru o listă, tipul elementelor și limitele declarate. O metadată pentru întregul rol este suficientă pentru întrebări despre câmpurile imbricate.

`cnl.intent`, `cnl.role` și `cnl.concept` furnizează etichetele mesajului. Semantica executabilă provine din contractele și observațiile toolurilor. O etichetă englezească nu creează o capacitate.

## Parcursul efectiv

1. Se verifică structura circuitului și intențiile declarate. Pentru argumentele literale cu tip cunoscut, clarificatorul identifică prima valoare obligatorie absentă sau nevalidă **înaintea apelurilor**. Un rol de task cu atomul `asked` este de asemenea necunoscut. Erorile de semnificație neacoperite, precum o negație de task fără interpretare declarată, rămân explicite.
2. Dacă intrarea este executabilă, executivul rezolvă query-urile folosind contextul, store-ul și toolurile disponibile. Un query necompletat nu este înlocuit cu un șir inventat de clarificatorul literalelor.
3. Pentru `invalid_input`, `no_capability`, `needs_input` sau `blocked`, se generează variante printr-o agendă ordonată după costul editărilor. `budget`, efectele incerte și observațiile invalide nu autorizează schimbarea intenției.
4. Fiecare variantă trece prin checker și compilator. O variantă care corectează conceptul, dar încă are un argument obligatoriu absent, rămâne eligibilă pentru confirmare. După confirmare urmează întrebarea tipată, fără să se reia cererea de la zero.
5. Proba construiește o stare izolată, aplică proiecțiile, politicile și inferența limitată, apoi planifică obligația curentă. Verifică și disponibilitatea bindingurilor. Nu invocă tooluri și nu consultă rețeaua.
6. Propunerile care au un pas planificabil sunt ordonate înaintea celor care încă au nevoie de date. CNL este derivat din fiecare circuit. În `auto-equivalent`, numai o variantă echivalentă unică, dintr-o explorare completă, poate fi aplicată automat. Valorile omise și presupunerile continuă să necesite răspuns.
7. La răspuns, se aplică numai alegerea sau valoarea confirmată. Circuitul, tipurile și politicile sunt reverificate înaintea execuției. Cererea originală, pașii consumați și observațiile anterioare rămân în același turn.

Catalogul pregătit este reutilizat între probe, fiecare probă primind o instanță izolată a politicilor. Aceasta evită reparsarea repetată a celor 100 de contracte la fiecare alegere.

## Transformări implementate

| Transformare | Condiție | Decizie |
|---|---|---|
| Ordinea rolurilor | Eroare exclusiv de ordine sau ordine canonizată după o reparare confirmată | Valorile și tipurile lexicale sunt păstrate. Canonizarea singură este echivalentă. |
| Alias de concept | Declarație `interpretation.alias` | Automat numai dacă este declarat echivalent și modul permite. |
| Concept necunoscut apropiat | Nume declarat, distanță de editare cel mult 2 | Cere confirmare, inclusiv la o simplă diferență de majuscule. |
| Cheie de rol necunoscută apropiată | Argument declarat al taskului, distanță cel mult 2, fără coliziune cu un rol existent | Propune redenumirea cheii; păstrează exact valoarea. Cere confirmare. |
| Argument omis | Slot declarat și fapt eligibil sau tip cunoscut | Propune valori din evidență ori pune o întrebare tipată. |
| Câmp literal absent sau cu tip greșit | `interpretation.slot` și schema tipului | Cere poziția exactă; nu convertește automat tipul și nu modifică frații valizi. |
| Agent omis | Task cunoscut fără `agent` | Propune `assistant` cu confirmare. Nu schimbă `agent=user`. |
| Query ambiguu | Potriviri reale și binding declarat | Cere alegerea unei valori și păstrează filtrele query-ului. |

O cheie semantică deja validă, precum `source`, nu este schimbată în `destination` doar pentru că astfel s-ar putea executa toolul. Negația, entitățile, preferințele și condițiile nu sunt relaxate pentru a obține un plan. Referințele rupte și erorile structurale fără o transformare permisă primesc diagnosticul lor.

### Corecție de concept urmată de o valoare

```sop
@g semantic-goal.task concept="doubl" agent=assistant
```

Dacă domeniul declară `double(quantity)`, se propune conceptul `double`. Răspunsul `Yes.` confirmă numai această reinterpretare. Urmează întrebarea pentru întregul lipsă; răspunsul semantic este:

```sop
@answer semantic-goal.answer concept="answer" theme=12
```

Circuitul efectiv devine:

```sop
@g semantic-goal.task concept="double" quantity=12 agent=assistant
```

Niciun tool nu este apelat înaintea completării. Exportul și restaurarea pot avea loc între oricare dintre cele două întrebări. În cazul aliasului declarat echivalent `word-count` → `count-words`, modul `auto-equivalent` poate face normalizarea și cere direct argumentul lipsă.

### Alegerea unui obiect

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme=$f
@f semantic-goal.query concept="file" theme=asked
```

După alegerea unui fișier eligibil:

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme=$f
@f semantic-goal.query concept="file" theme="notes.txt"
```

Bindingul `file` → `path` spune ce valoare furnizează query-ul concret. Se păstrează celelalte filtre, sursa și prospețimea cerută. Dacă două valori sunt eligibile, un simplu `Yes` nu decide între ele.

## Clarificarea datelor structurate

[src/input-clarification.mjs](../../src/input-clarification.mjs) inspectează numai argumente literale ale unor sloturi declarate. Nu interpretează obiectele sau query-urile din domeniu ca recorduri literale. Produce o întrebare cu `wire`, `role`, `datatype` și `inputPath`; exemplul complet pentru `theme/b` se află în [protocol](protocol.md).

La răspuns, poziția este recalculată din cererea curentă. Un câmp valid vecin nu poate fi modificat ca efect secundar al completării. Transportatorii literali vechi sunt eliminați numai dacă au devenit inaccesibili; dacă o preferință sau alt task îi referă, acea valoare rămâne intactă. Un câmp necunoscut al unui record închis nu este șters automat. Traversarea este limitată la 4.096 de noduri și adâncime 32.

Validarea de tip nu înlocuiește validarea semantică a algoritmului: doi întregi pot respecta schema, dar încălca o condiție proprie problemei. Acea condiție trebuie declarată sau verificată de tool, iar rezultatul observat rămâne autoritatea pentru continuarea execuției.

## Bugete și sensul unei probe

Implicit: 8 variante, 2 editări pe variantă, 16 probe, 128 ramuri și 2.000 de comparații de vocabular. Distanța de editare este limitată la tokenuri de 256 de caractere. O probă are cel mult 16 runde de inferență, 10.000 de potriviri, 1.000 de concluzii și 1.500 de expandări, reduse de preferințele mai restrictive.

`probe="planned"` descrie următoarea obligație în modelul disponibil; nu demonstrează efectele viitoare ale toolurilor. `probe="needs_input"` poate indica un concept corectat pentru care încă lipsește un rol obligatoriu. `complete=false` indică oprirea generării la un buget. O singură variantă rămasă vizibilă după trunchiere nu justifică automatizarea.

## CNL și verificarea la restaurare

Pentru un candidat concret:

```text
Did you mean the following request? Please count words with file "notes.txt".
Reply: Yes, No, or Choose 1.
```

Pentru un câmp lipsă, se afișează direct întrebarea de valoare. Preferințele locale apar în formularea `Keep ...`. Valorile structurate sunt redate prin `record(...)` și `list(...)`, cu trimitere la circuit când sunt mari.

La restaurare, mesajele și fezabilitatea variantelor sunt recalculate. Se verifică relația dintre original și circuitul efectiv, inclusiv completările tipate și păstrarea constrângerilor. Textul CNL stocat nu autorizează execuția. Formatul precis al răspunsurilor, refuzurilor și reviziilor de context este în [protocol](protocol.md).
