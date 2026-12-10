# De la cerere imprecisă la apeluri: exemplu executat

Lumea demonstrată este un mic depozit de documente. Toolurile pot găsi un fișier după etichetă, număra cuvintele conținutului său, produce o propoziție cu rezultatul și copia un fișier. Există și o funcție numerică directă, folosită pentru a demonstra că întrebările de clarificare sunt tipate, fără logică specială pentru fișiere.

Codul funcțiilor de calcul se execută efectiv. Depozitul de fișiere și căutarea externă sunt simulări deterministe; această demonstrație nu scrie fișierele utilizatorului. [Adaptorul](../../examples/dialogue/adapter.mjs) nu conține interpretare lingvistică, alegere de planuri sau generare de întrebări.

## 1. Datele inițiale

```sop
@file semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="one two three"
```

Declarațiile `query.role` transformă `theme/name/topic` în `path/label/content`. Schema nominală și toolurile sunt integral în [catalog.sop](../../examples/dialogue/catalog.sop).

Cererea are o literă inversată:

```sop
@g semantic-goal.task concept="count-wrods" agent=assistant theme="notes.txt"
```

Catalogul declară numai `count-words`. Execuția inițială termină cu `no_capability`, fără apel de tool. Generatorul de variante găsește numele apropiat, dar nu presupune că este echivalent.

## 2. Varianta verificată

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme="notes.txt"
```

Generatorul CNL produce:

```text
Did you mean the following request?
Please count words with file "notes.txt".
Reply: Choose 1.
```

Circuitul original, circuitul propus, tipul editării și rezultatul probei apar în [artefactele pasului de întrebare](../../runs/dialogue/03-typo-confirmation/step-01). Nu s-a apelat încă niciun tool.

Utilizatorul răspunde `Choose 1.`. API-ul verifică identitatea întrebării și revizia contextului. Circuitul propus devine circuit efectiv, iar originalul rămâne neschimbat în istoric.

## 3. De ce rezultă exact aceste apeluri

Intenția `count-words(theme)` cere un `count-report(path=theme)`. Toolul `answer.count` poate observa un asemenea raport, dar are nevoie de un `word-count(path, total)`. Toolul `words.count` produce această stare și are nevoie de conținutul unui `file(path, content)`.

Faptul `file` este deja în context. Unificarea fixează `path="notes.txt"` și `content="one two three"`. Numărul nu este încă disponibil: planul îl reprezintă ca ieșire viitoare a primului apel. Executivul apelează `words.count`, primește `total=3`, validează observația, integrează faptul și planifică din nou. Acum `answer.count` are argumentele concrete.

| Apel | Parametri concreți | Observație |
|---|---|---|
| `words.count` | `path="notes.txt"`, `content="one two three"` | `word-count(path="notes.txt", total=3)` |
| `answer.count` | `path="notes.txt"`, `total=3` | `count-report(..., text="notes.txt contains 3 words.")` |

Planurile și observațiile executate se găsesc în [pasul confirmat](../../runs/dialogue/03-typo-confirmation/step-02). Sunt circuite de apel reale ale motorului, nu diagrame redactate separat de implementare.

## 4. O ambiguitate reală

Cu două fișiere în context:

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme=$f
@f semantic-goal.query concept="file" theme=asked
```

Query-ul are două valori distincte. Executivul nu le confundă și nu îl alege pe primul. Variantele păstrează query-ul și adaugă `theme="draft.txt"`, respectiv `theme="notes.txt"`. Utilizatorul vede cele două circuite și două propoziții CNL. Acest caz este executat în [simularea 5](../../runs/dialogue/05-ambiguous-query).

Dacă query-ul numește `name="archive"`, iar contextul nu cunoaște fișierul, toolul `file.lookup` poate rezolva obiectul. În [simularea 8](../../runs/dialogue/08-external-query), motorul face trei apeluri: căutare, numărare, redare. Nu întreabă utilizatorul despre un fapt pe care îl poate obține printr-un tool disponibil.

## 5. Corecție, efect și memorie

În [simularea 9](../../runs/dialogue/09-corrected-context), prima numărare produce 3. Utilizatorul înlocuiește conținutul prin `semantic-goal.correction`; următorul task produce 4. Vechiul raport rămâne în istoric, dar nu satisface cererea nouă.

În [simularea 10](../../runs/dialogue/10-write-then-query), copierea produce un nou fapt `file(path="out.txt", ...)`. Politica `dialogue.memory` permite reutilizarea acestei stări. Un task ulterior numără cuvintele din `out.txt`. Copierea istorică nu este reexecutată.

## Cele 16 simulări

| Nr. | Caz | Rezultat verificat | Apeluri totale |
|---|---|---|---:|
| 1 | Cerere exactă | Calcul și răspuns | 2 |
| 2 | Query într-un task ulterior | Context păstrat; receipt vechi nefolosit ca rezultat nou | 4 |
| 3 | `count-wrods` | Întrebare, confirmare, execuție | 2 |
| 4 | Alias declarat echivalent | Reinterpretare automată cerută explicit | 2 |
| 5 | Două fișiere eligibile | Selecție explicită | 2 |
| 6 | Argument omis | Propunere din context, apoi confirmare | 2 |
| 7 | Număr lipsă | `Set quantity to 12.`; rezultat 24 | 1 |
| 8 | Obiect absent din context | Căutare prin tool înaintea clarificării | 3 |
| 9 | Corecție de conținut | Recalcul cu valoarea nouă | 4 |
| 10 | Copiere urmată de query | Observație reutilizată; o singură scriere | 3 |
| 11 | Copiere interzisă | Propunerea păstrează interdicția; blocaj explicat | 0 |
| 12 | Concept fără capabilitate apropiată | Lipsa semnificației este explicată | 0 |
| 13 | Context schimbat după întrebare | Întrebare nouă, zero apeluri la răspunsul expirat | 2 |
| 14 | Restart în timpul clarificării | Alegerea continuă din snapshot | 2 |
| 15 | Buget comun mai multor tentative | Se oprește la două apeluri cumulate | 2 |
| 16 | Raport `summary` | Efectul copiei rămâne corect în memorie | 3 |

Aceste numere sunt verificări funcționale ale unei lumi mici. Nu măsoară latența unui serviciu extern, comparația cu un LLM sau capacitatea unui store cu miliarde de înregistrări. Pentru fiecare afirmație de comportament există o execuție salvată și teste în [v6-dialogue.test.mjs](../../tests/v6-dialogue.test.mjs), [v6-dialogue-review.test.mjs](../../tests/v6-dialogue-review.test.mjs) și [testul paginii browser](../../tests/v6-dialogue-browser.test.mjs).
