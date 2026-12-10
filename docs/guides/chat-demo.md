# Integrarea într-un demo de chat

V8 verifică dialogul dintre o analiză semantic-goal deja produsă și execuția toolurilor. Acest ghid presupune că aplicația deține traducătorul din limbaj natural. Nucleul nu folosește un LLM pentru planificare, clarificări sau execuție.

## 1. Pornire și verificare

Din directorul proiectului:

```sh
node --test tests/*.test.mjs
node scripts/chat-fluency-demo.mjs
node scripts/serve.mjs
```

Deschide `http://127.0.0.1:8080/browser/thinking.html`. Editorul primește SOP; câmpul de răspuns acceptă SOP și comenzile CNL afișate. Catalogul are aceleași 100 de implementări. Panoul rezultatului arată valoarea observată în SOP chiar dacă rezumatul englezesc al toolului este scurt. Întrebarea curentă, circuitul original, circuitul efectiv, apelurile și istoricul sunt inspectabile.

Pentru o conversație despre fișiere, cu afirmații și referințe de domeniu, folosește și `http://127.0.0.1:8080/browser/dialogue.html`. Acolo sunt declarate explicit conceptele `file`, `word-count`, operațiile și proiecțiile rolurilor.

Integrarea minimă în aplicație:

```js
import {createThinkingSession} from './src/thinking-session.mjs';

const session = createThinkingSession();
const response = await session.submitText(semanticGoalFromTranslator);
renderAnswer(response.cnlText);
renderQuestion(response.question);
renderConfirmedValue(response.observation?.value);
```

Păstrează aceeași sesiune pentru aceeași conversație. Dacă aplicația adaugă tooluri, furnizează definițiile și catalogul compilat la construirea sesiunii, conform [ghidului de extensie](../default-tools/extending.md). Gazda trebuie să serializeze mesajele unei sesiuni; două operații concurente asupra aceleiași conversații sunt o eroare de integrare.

## 2. Contractul traducătorului

O cerere executabilă are un task principal, adresat lui `assistant`. Argumentele pot fi literali sau query-uri legate de context. Subtaskurile folosesc `depends`; preferințele locale rămân legate prin `given`. Traducătorul păstrează negația, unitățile, identitățile și restricțiile. Dacă nu știe o valoare, folosește un query sau un slot necunoscut; nu inventează o valoare plauzibilă.

Pentru catalogul implicit, intențiile cognitive au nume declarate, precum `math.integer.gcd`, și un argument `theme` care transportă datele problemei. Aplicația poate declara alte intenții, de exemplu `calculate-divisor`, și legătura lor cu aceeași condiție de rezultat. Asemănarea în limbaj natural dintre un verb și numele unui tool nu constituie singură o asemenea legătură.

Un query rădăcină, precum o întrebare izolată despre o capitală, nu este încă un task executabil al acestui API. Aplicația declară un task de răspuns și cum consumă valoarea query-ului. În catalogul implicit nu există automat ontologia tuturor întrebărilor factuale.

Afirmațiile independente, preferințele și corecțiile recunoscute pot fi trimise ca ture de context. Ele nu declanșează tooluri. Pentru o afirmație de domeniu sunt necesare `fact.spec`, tipurile și proiecțiile `query.role`. Un concept necunoscut produce un diagnostic și rămâne în istoricul mesajului; nu este transformat într-o premisă cu semantică inventată.

## 3. Exemplu complet: greșeală mică și informație lipsă

Traducătorul produce o greșeală în concept și omite al doilea număr:

```sop
@task semantic-goal.task concept="math.integer.gdc" agent=assistant theme=$problem
@problem semantic-goal.info concept="value-record" quantity=1 theme=$a
@a semantic-goal.info concept="value-field" property="a" theme=84
```

Motorul propune `math.integer.gcd`, deoarece este un concept declarat aflat la distanță mică de editare. Această propunere cere confirmare; până atunci sunt zero apeluri. Răspunsul poate fi `Yes.` sau:

```sop
@answer semantic-goal.answer concept="answer" theme=1
```

Pentru o întrebare cu variante numerotate, `theme=1` selectează prima variantă afișată. Dacă există două variante, un simplu `Yes.` nu alege una arbitrar.

După confirmarea conceptului, schema argumentului indică lipsa câmpului `b`. Sistemul întreabă:

```text
Which integer value should I use for theme/b in math integer gcd?
Reply with that value or a semantic-goal.answer circuit.
```

Circuitul efectiv al întrebării este:

```sop
@argument_question semantic-goal.query concept="argument-value" name="theme/b" property="integer" theme=asked topic="math.integer.gcd"
```

`argument-value` este conceptul protocolului de clarificare. Acest circuit descrie întrebarea; nu este introdus ca fapt și nu devine un tool nou. Metadatele întrebării păstrează firul, rolul, calea și tipul cerut.

Utilizatorul răspunde:

```sop
@answer semantic-goal.answer concept="answer" theme=30
```

Circuitul efectiv devine:

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$clarified_input_1
@clarified_input_1 semantic-goal.info concept="value-record" quantity=2 theme=$clarified_input_2 theme=$clarified_input_3
@clarified_input_2 semantic-goal.info concept="value-field" property="a" theme=84
@clarified_input_3 semantic-goal.info concept="value-field" property="b" theme=30
```

Se execută un singur apel, cu 84 și 30. Rezultatul este 6, cu martorul Bézout `84 × (−1) + 30 × 3 = 6`. Originalul cu `gdc` rămâne în istoric. Dacă sesiunea este salvată după prima întrebare sau între completarea lui `a` și `b`, restaurarea păstrează aceeași interacțiune și aceleași restricții.

Dovada reproductibilă este în [execuțiile de chat](../../runs/chat-review-v8/summary.sop), mai ales cazurile `typo-then-missing-field` și `clarification-restart`.

## 4. Toleranța implementată

| Intrare imperfectă | Comportament |
|---|---|
| Alias declarat echivalent | `auto-equivalent` îl poate normaliza; `ask` oferă alegerea. |
| Ordinea rolurilor diferă, valorile sunt păstrate | Poate canoniza ordinea conform modului configurat. |
| Concept necunoscut cu literă greșită | Propune concepte declarate apropiate, sub buget; cere confirmare. |
| Rol necunoscut apropiat de un argument declarat lipsă | Propune redenumirea; nu suprascrie alt rol și nu modifică valoarea. |
| Concept corect, argument absent | Cere valoarea tipată. |
| Record incomplet | Cere primul câmp necesar cunoscut din schemă, apoi următorul. |
| Valoare cu tip greșit | Cere înlocuirea exactă; nu transformă automat `"30"` în 30. |
| Element cu tip greșit într-o listă declarată | Cere acel element, păstrând vecinii. |
| Atomul `asked` într-un argument de task | Îl tratează ca necunoscut. Șirul citat `"asked"` rămâne text. |
| Două entități eligibile pentru un query simplu | Prezintă alternative susținute de fapte; nu alege după ordinea stocării. |
| Răspuns de tip greșit | Păstrează întrebarea și cere un răspuns compatibil. |
| `No.` sau `Cancel.` la clarificare | Închide interacțiunea fără apel, păstrând cererea în istoric. |
| Context nou în timpul clarificării | Reface întrebarea pe contextul actual; un răspuns la identitatea veche nu ocolește verificarea. |
| Salut sau mulțumire | Înregistrează o recunoaștere fără execuție și păstrează clarificarea relevantă. |

Reparația câmpurilor folosește `interpretation.slot` și tipurile declarate `type.spec` / `type.field`. Nu deduce sensul câmpurilor din descrieri în proză. Traversarea pentru întrebări tipate este limitată la 4096 de noduri și adâncime 32. Trunchierea nu declară că o valoare validă este greșită; validarea executivului rămâne activă.

Pentru un record deschis, câmpurile suplimentare sunt păstrate. Pentru un record închis cu un câmp necunoscut, se cere o înlocuire explicită a valorii; sistemul nu șterge automat câmpul. O clarificare nu schimbă alte câmpuri deja valide. Pentru o revizuire intenționată mai largă, trimite un nou circuit.

## 5. Politica de interpretare și bugetele

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$problem given=$mode given=$time
@problem semantic-goal.info concept="value-record" quantity=2 theme=$a theme=$b
@a semantic-goal.info concept="value-field" property="a" theme=84
@b semantic-goal.info concept="value-field" property="b" theme=30
@mode semantic-goal.preference concept="interpretation" property="mode" theme="ask"
@time semantic-goal.preference concept="execution" property="time-budget" quantity=200 unit="ms"
```

`ask` este implicit. `auto-equivalent` automatizează numai echivalențe declarate și normalizări fără schimbarea sensului. Corectările bazate pe asemănare, completările din context și alegerile între entități cer confirmare. `strict` păstrează interpretarea primită și diagnostichează problema. Preferințele, restricțiile și interdicțiile rămân valabile după confirmare.

Unitățile duratelor acceptă și echivalențele enumerate în registru: de exemplu `ms`, `s`, `sec`, `min`, `h`, `hr`, `d` și formele la plural. Valoarea internă este normalizată exact în milisecunde. `m` rămâne neinterpretat, deoarece nu a fost declarat ca unitate de durată; nu există ghicire după prefix.

Bugetul `execution.time-budget` este cooperativ. Nu întrerupe forțat JavaScript sincron, un callback al gazdei sau I/O care ignoră anularea. Pentru o limită tare de timp a interfeței, gazda izolează execuția într-un Worker sau proces. Căutarea de reinterpretări are propriile limite `interpretation.max-candidates`, `max-edits`, `max-probes`; diagnosticul și întrebările nu trebuie prezentate ca având o limită totală tare de 200 ms doar pentru că execuția are această preferință.

## 6. Cum folosește interfața rezultatul

| Stare | Ce afișează și ce face gazda |
|---|---|
| `solved` | Rezultatul confirmat și, dacă există, dovada. |
| `needs_input` cu `question` | Întrebarea, alternativele și identitatea ei. Răspunsul continuă aceeași cerere. |
| `needs_input` fără `question` | Explicația despre inputul neinterpretabil sau răspunsul fără întrebare. Cere o reformulare. |
| `progress` | Rezultatul intermediar confirmat; oferă `Continue` numai dacă `continuationAvailable` este adevărat. |
| `budget` | Bugetul s-a terminat. Nu afirmă progres dacă nu există o observație care îl susține. |
| `blocked` / `no_capability` | Ce s-a stabilit și ce semnificație, premisă ori capabilitate lipsește. |
| `remembered` / `acknowledged` | Context sau reacție înregistrată, fără apel de tool. |
| `cancelled` | Clarificarea a fost respinsă; nu înseamnă anularea unui efect extern deja trimis. |
| `needs_observation` / `needs_reconciliation` / alte stări suspendate | Nu lansa altă operație pentru a ascunde incertitudinea. Folosește `Resume` și jurnalul original. |

`Continue` reia o căutare de drum cu frontieră păstrată. Nu este un mecanism universal de continuare pentru toate cele 100 de tooluri. `Resume` reia executivul suspendat prin jurnal și păstrează identitatea operațiilor. Cele două comenzi au semnificații diferite.

Rezumatul CNL al toolului și `observation.value` sunt complementare. De exemplu, un tool poate spune că a găsit trei ture; lista concretă se află în valoarea observată. Pentru răspunsuri finale personalizate ale aplicației se declară un renderer sau un tool de răspuns. Un scor neuronal de relevanță nu devine o certitudine și nu schimbă statusul unui rezultat.

## 7. Limitele de fluență rămase

**Semnificație greșită, dar bine tipată.** Dacă traducătorul scrie 48 în loc de 84, iar ambele sunt întregi validați, nu există în contract un indiciu suficient pentru a reconstitui intenția. Același lucru se aplică unui concept greșit care este totuși declarat. Corectarea trebuie să vină din context explicit, cunoaștere de domeniu sau întrebare.

**Referințe conversaționale.** „La fel pentru celălalt” necesită ca stratul anterior să exprime persoana, obiectul, taskul sau query-ul corect. Meniul de dezambiguizare acoperă interogări cu filtre literale; nu generează toate reinterpretările unor query-uri imbricate arbitrar.

**Acoperirea domeniului.** Cele 100 de tooluri oferă operații finite, nu toate conceptele unei conversații generale. Contextul executivului, workspace-ul conversațional și arhiva au roluri distincte. Un `info` reținut de executiv nu este copiat implicit în orice colecție `memory.*`. Aplicația declară ce informație aparține fiecărei memorii și ce query o poate folosi. Vezi [memoriile conversației](../default-tools/conversation.md).

**Mai multe fire de discuție.** Există o singură clarificare activă. Un task nou înlocuiește interacțiunea de clarificare curentă; istoricul rămâne. Aplicația poate păstra taskuri în workspace, dar nu există o stivă generală care reia automat toate subiectele întrerupte.

**Acoperirea validării.** Tipurile declarate verifică structura. Condițiile matematice sau de domeniu pe care autorul le-a lăsat numai în implementarea toolului sunt diagnosticate după apel. Pentru a le verifica înainte, autorul descrie intervale, enumerări, precondiții sau validatoare explicite. Motorul nu inventează o corecție doar pentru a face toolul executabil.

**Latență și volum.** Istoricul sesiunii este limitat; cunoașterea mare se caută prin indexuri externe. Măsurătorile SQLite din v7 rămân istorice pentru workloadul lor. Reviewul de fluență nu reprezintă un nou benchmark pe miliarde de fapte sau pe conversații umane adnotate.

## 8. Criteriul pentru demonstrație

Un demo convingător prezintă întâi domeniile și intențiile descrise, apoi arată cereri incomplete, corecții, observații, rezultate intermediare și continuarea lor. Include cel puțin un caz pe care sistemul îl diagnostichează fără să inventeze un răspuns. Astfel, utilizatorul vede atât compunerea și raționamentul reale, cât și cum poate contribui la rezolvare.

Execuțiile [chat-fluency-demo](../../scripts/chat-fluency-demo.mjs) și testele `v8-*` reproduc aceste granițe. [Reviewul v8](../review/version-8.md) leagă defectele de remediile și dovezile livrate.
