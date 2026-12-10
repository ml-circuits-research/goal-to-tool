# Protocolul unei sesiuni

Acesta este protocolul actual, consolidat în v8. `createDialogue` gestionează conversația și execuțiile unei aplicații cu un catalog declarat. [createThinkingSession](../architecture/thinking-session.md) îl folosește pentru catalogul implicit și lucrul reluabil din demo.

## API și responsabilitățile hostului

`createDialogue` primește `catalogText`, `interpretationText`, `invoke`, opțional un `sessionId` stabil, contextul semantic și nominal, `clock`, limitele sesiunii și `runOptions`. Pentru restaurare se păstrează identitatea din snapshot și aceleași contracte.

| Operație | Date | Efect |
|---|---|---|
| `submit` | `requestText`, opțional context nou | Execută un task nou sau înregistrează un mesaj semantic de context. |
| `remember` | `contextText`, `domainContextText` | Integrează atomic afirmații, corecții și preferințe; nu creează un turn de chat și nu execută taskuri. |
| `reply` | `questionId` și `choice` sau `answerText` | Continuă taskul întrebării curente. Răspunsul poate produce încă o întrebare. |
| `cancel` | Opțional `questionId`, `reason` | Închide clarificarea curentă fără apeluri; păstrează cererea originală în istoric. |
| `resume` | Jurnalul original din `runOptions` | Reia o execuție suspendată cu aceeași identitate. |
| `exportText`, `restoreText` | Snapshot SOP | Salvează la o frontieră stabilă și restaurează într-o sesiune nouă, goală. |
| `history`, `context` | Gettere | Copia istoricului, respectiv preferințele și stările eligibile. |
| `pendingQuestion`, `suspendedExecution` | Gettere | Întrebarea sau execuția suspendată, respectiv `null`. |

Hostul trimite răspunsul la întrebare prin `reply`, cu identitatea afișată. O altă cerere de task trimisă prin `submit` pornește un turn nou. Sesiunea are **o singură clarificare activă**: o cerere nouă înlocuiește interacțiunea în așteptare; cererea și schimburile anterioare rămân inspectabile în istoric. Nu există o stivă implicită de dialoguri paralele.

`runOptions` transmite opțiunile executivului, inclusiv `knowledgeStore`, `journal`, `limits`, `signal`, `onEvent`. `onState` este utilizat intern; callbackul hostului primește controlul după capturarea unei copii independente. `execution.report="summary"` reduce raportul public, fără să reducă evidența folosită pentru memoria conversației.

## Mesaje de context și taskuri

Următorul mesaj poate fi dat direct lui `submit`:

```sop
@file semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="one two three"
```

Catalogul trebuie să declare schema nominală `file` și proiecțiile:

```sop
@path query.role concept="file" semantic="theme" field="path"
@name query.role concept="file" semantic="name" field="label"
@content query.role concept="file" semantic="topic" field="content"
@value query.binding concept="file" role="path"
```

Un mesaj cu rădăcina `info`, `preference` sau `correction`, valid pentru contractele aplicației, primește `status="remembered"`, intră în istoric și nu apelează tooluri. O corecție explicită înlocuiește o identitate canonică existentă:

```sop
@fix semantic-goal.correction concept="replace" theme=$new
@new semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="one two three four"
```

Un mesaj `@hello semantic-goal.expressive concept="hello"` primește `acknowledged`, fără a deveni fapt despre lume. Un concept de cunoaștere necunoscut produce o explicație și `needs_input`; aplicația trebuie să adauge schema sau maparea. Contextul furnizat simultan și afirmațiile `given` se validează atomic: dacă una este invalidă, niciuna dintre aceste actualizări nu este păstrată parțial.

Un task poate apoi căuta obiectul în context:

```sop
@g semantic-goal.task concept="count-words" agent=assistant theme=$f
@f semantic-goal.query concept="file" name="notes" theme=asked
```

Acestea sunt aceleași proiecții pentru query și `info`. Cererile executabile au rădăcină `task`. O întrebare izolată cu rădăcină `query` necesită o interpretare declarată într-un task de răspuns; motorul nu inventează automat acea intenție.

## Întrebări și rezultate

Răspunsul include `status`, `originalRequestText`, `effectiveRequestText`, `cnlText` și `responseText` SOP. `result` apare când a fost parcursă calea executivului; un simplu mesaj de context nu are un rezultat de tool. Circuitele originale rămân exacte și separate de cele confirmate sau canonizate.

| Câmp din `question` | Semnificație |
|---|---|
| `id`, `revision` | Identitatea întrebării și revizia contextului. |
| `kind` | `choice` pentru variante; `value` pentru un argument. |
| `cnl` | Întrebarea deterministă în engleză. |
| `choices` | Număr, circuit complet, CNL, echivalență și rezultat de probă pentru fiecare variantă. |
| `circuit` | Circuit semantic de întrebare valid; pentru alegere cere un număr din intervalul afișat. |
| `wire`, `role`, `datatype` | Taskul, rolul și tipul valorii cerute. |
| `inputPath`, opțional | Poziția într-un argument literal: `""` pentru întregul rol, `"/b"` pentru câmpul `b`, `"/system/right/0"` pentru un element imbricat. |

`inputPath` este metadată a protocolului de clarificare, stocată opțional în `dialogue.pending`; nu extinde schema upstream `semantic-goal`. Se regenerează și se verifică la restaurare. Separatorii `/` și `~` din numele câmpurilor sunt reprezentați prin `~1`, respectiv `~0`.

### Exemplu: un câmp omis într-o problemă

Catalogul implicit declară argumentul `theme` pentru `math.integer.gcd` drept înregistrare cu întregii obligatorii `a` și `b`. Intrarea omite `b`:

```sop
@g semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$input
@input semantic-goal.info concept="value-record" quantity=1 theme=$a
@a semantic-goal.info concept="value-field" property="a" theme=84
```

Înaintea oricărui apel, sesiunea cere `theme/b`, cu `datatype="integer"` și `inputPath="/b"`. Circuitul întrebării este:

```sop
@argument_question semantic-goal.query concept="argument-value" name="theme/b" property="integer" theme=asked topic="math.integer.gcd"
```

Răspunsul poate fi:

```sop
@answer semantic-goal.answer concept="answer" theme=30
```

Sesiunea înlocuiește numai poziția cerută, păstrează `a=84` și verifică din nou întregul task. Dacă lipsește și alt câmp, pune întrebarea următoare. Nu apelează toolul cu date parțiale. Pentru un record absent complet, începe cu primul câmp obligatoriu; pentru o listă obligatorie cere valoarea tipată, fără să îi inventeze lungimea sau elementele.

## Replici CNL și răspunsuri structurate

| Situație | Forme acceptate |
|---|---|
| O singură variantă | `Yes.`, `Confirm.`, `Choose 1.`, `1` |
| Mai multe variante | `Choose 2.`, `2`; `Yes` cere în continuare o alegere precisă |
| Refuzul variantelor | `No.`, `None.`, `Reject.` |
| Închiderea clarificării | `Cancel.`, `Stop.` |
| Întreg cerut | `12` sau `Set quantity to 12.` |
| Text cerut | `notes.txt` sau `Set destination to "out.txt".` |
| Boolean cerut | `true`, `false`, `yes`, `no` |

Comenzile nu diferențiază majusculele. Într-o întrebare de valoare booleană, `no` înseamnă `false`; nu refuză un candidat. Valorile textuale care coincid cu o comandă se trimit citate sau prin `semantic-goal.answer`. Tipul nu este convertit pentru a face răspunsul acceptabil: numărul `12` nu devine implicit șirul `"12"`.

Un răspuns semantic poate folosi transportatori literali conectați la `theme`, inclusiv recorduri și liste. Același `semantic-goal.answer theme=2` selectează varianta 2 când întrebarea curentă este de tip `choice`. Fire neconectate sau taskuri strecurate în răspuns sunt respinse explicit. Pentru „nu, mă refeream la raportul de ieri”, stratul anterior trebuie să producă o nouă cerere sau o corecție semantică.

Atomul `asked` într-un rol de task declarat este o valoare necunoscută și declanșează clarificarea. Șirul citat `"asked"` rămâne conținut literal. Generatorul păstrează această diferență inclusiv după răspuns și restaurare.

## Preferințe și context modificat

Preferințele din context persistă între cereri; cele legate prin `given` sunt locale taskului și rămân în toate tentativele lui:

```sop
@g semantic-goal.task concept="word-count" agent=assistant theme="notes.txt" given=$mode given=$budget
@mode semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"
@budget semantic-goal.preference concept="execution" property="max-steps" quantity=4
```

| Mod | Comportament |
|---|---|
| `strict` | Păstrează interpretarea primită; raportează argumentele nevalide sau lipsă fără propuneri de reparare. |
| `ask` | Pune întrebări tipate și propune interpretări apropiate pentru confirmare. Implicit. |
| `auto-equivalent` | Aplică numai o echivalență eligibilă unică, după o explorare netrunchiată. Dacă mai lipsesc valori, le cere. O asemănare de nume nu este echivalență. |

Confirmarea nu resetează bugetele de pași și cost ale taskului și nu elimină restricții de scriere, sursă ori prospețime. Politica `strict` persistă chiar dacă alt rol din traducere este invalid.

Un mesaj de context trimis prin `submit` reface imediat întrebarea curentă folosind noile date. Hostul afișează noul `question.id`; niciun tool nu este apelat doar pentru această actualizare. `remember`, API-ul fără turn de chat, marchează vechea întrebare prin schimbarea reviziei; următorul `reply` o reface înaintea execuției. O simplă mulțumire nu invalidează o întrebare neschimbată. Identitățile înlocuite produc `stale_question`.

O execuție cu efect incert blochează taskurile noi până la reconciliere. `cancel` închide o clarificare, nu anulează o operație externă deja trimisă. `resume` folosește jurnalul original; vezi [persistența executivului](../architecture/persistence.md).
