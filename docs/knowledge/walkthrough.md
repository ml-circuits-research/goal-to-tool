# Demonstrație: registre de mentenanță → răspuns controlat

## Date și comandă de reproducere

Exemplul folosește date sintetice, trei surse și o bază SQLite reală temporară. Toolurile sunt funcții deterministe de calcul și redare; nu se apelează servicii externe și nu se efectuează reparații. [Scriptul](../../scripts/knowledge-demo.mjs) nu transmite identificatorul cazului către adaptoare.

```sh
node scripts/knowledge-demo.mjs
node --test tests/v5-knowledge-demo.test.mjs
```

Scriptul importă opt fapte, verifică repetarea idempotentă a importului, închide și redeschide baza, rulează șase cereri, verifică două conflicte și apoi adaugă două fapte pentru o entitate nouă. Ultima cerere folosește același catalog și aceleași funcții. Ceasul injectat al demonstrației este fix; timestampurile sunt proprietăți ale fixture-ului, nu informații despre starea prezentă a unor echipamente reale.

## 1. Sursa are propria terminologie

[Registrul CSV](../../examples/knowledge-authoring/equipment.csv) conține:

```csv
Asset,Model,State
PUMP-A,P-100,NEEDS_SERVICE
PUMP-B,P-100,NEEDS_SERVICE
PUMP-C,P-100,READY
PUMP-D,P-999,NEEDS_SERVICE
```

[Manifestul](../../examples/knowledge-authoring/manifest.sop) proiectează `Asset` la `equipmentId`, `Model` la `modelId` și `State` la `condition`. Dicționarele de valori stabilesc `PUMP-A → pump-17` și `NEEDS_SERVICE → service-needed`. Nu se folosesc similaritate textuală sau conversii presupuse.

Catalogul de proceduri spune că `P-100` cere 90 de minute la 8.000 de eurocenți pe oră. Biroul de bugete permite 15.000 de eurocenți pentru `pump-17` și 10.000 pentru `pump-18`. Faptele au surse separate și sunt legate prin identificatori canonici. [Ieșirea normalizată](../../runs/knowledge-authoring/canonical-input.sop) include fapte și dovezi per fapt.

## 2. Importul produce o decizie examinabilă

[Previzualizarea](../../runs/knowledge-authoring/preview.sop) identifică opt inserări. [Importul](../../runs/knowledge-authoring/import.sop) aplică lotul. [Repetarea](../../runs/knowledge-authoring/repeat-import.sop) modifică zero fapte și păstrează generația. [Verificările stocate](../../runs/knowledge-authoring/check.sop) confirmă aliasul canonic, unitățile numerice și bugetul pentru același echipament.

Aceste verificări nu calculează încă devizul. Ele confirmă că premisele au intrat în baza de cunoaștere în forma așteptată.

## 3. Cele șapte cereri

| Caz | Ce demonstrează | Rezultat | Apeluri |
|---|---|---|---:|
| `01-known-condition` | Query pentru valoarea unui fapt importat, apoi răspuns controlat. | `The condition is service-needed.` | 1 |
| `02-derived-eligibility` | Join între registru și catalogul de proceduri, prin regula de eligibilitate. | Explicație pentru `pump-17` și modelul `P-100`. | 1 |
| `03-composed-quote` | Compunerea calculului, comparației și redării. | 12.000 de eurocenți, în buget. | 3 |
| `04-over-budget` | Aceeași compunere produce o concluzie negativă explicită. | 12.000 de eurocenți, peste buget. | 3 |
| `05-not-service-needed` | Starea `ready` nu satisface premisa `service-needed`. | `blocked`, fără deviz inventat. | 0 |
| `06-missing-procedure` | Modelul `P-999` nu are o procedură cunoscută. | `blocked`, fără estimare inventată. | 0 |
| `07-new-entity` | Două fapte noi permit folosirea aceluiași catalog pentru `pump-21`. | 6.000 de eurocenți, în buget. | 3 |

Rezultatele și numărul de înregistrări recuperate sunt în [summary.sop](../../runs/knowledge-authoring/summary.sop). Cazul 3 recuperează trei fapte: echipament, procedură, buget. Eligibilitatea și rezultatele toolurilor se adaugă ulterior în memoria activă; nu sunt descărcate din surse ca răspunsuri pregătite.

`blocked` nu înseamnă că s-a demonstrat imposibilitatea mentenanței în lumea reală. Înseamnă că nu există o continuare justificată de informațiile, regulile și toolurile acestui catalog. Cazul cu `withinBudget=false` este diferit: acolo există suficiente date pentru a produce un rezultat negativ calculat, iar execuția este `solved`.

## 4. De unde apar cei trei pași

Cererea pentru `pump-17` cere `quote-report`. Acesta este produs de `quote.render`, care cere `service-estimate` și `service-decision`. `budget.compare` produce decizia din deviz și buget. `service.calculate` produce devizul din eligibilitate și procedură. Regula de eligibilitate cere echipamentul și existența procedurii modelului.

După legarea `equipmentId="pump-17"`, aceeași identitate este transmisă tuturor premiselor. Modelul `P-100` leagă procedura la minutele și tariful ei. Compararea nu poate utiliza bugetul lui `pump-18`, deoarece variabila comună pentru echipament ar avea două valori incompatibile.

Planul inițial exact:

```sop
@plan_7 agent.plan execution="knowledge_03-composed-quote" revision=7 beliefRevision=4 complete=true cost=3 reason="achieve_task"
@p7_call_1 agent.call plan=$plan_7 tool="service.calculate" contract="calculate" ready=true selected=true operation="knowledge_03-composed-quote_operation_1"
@p7_call_1_arg_equipmentId agent.argument call=$p7_call_1 name="equipmentId" value="pump-17"
@p7_call_1_arg_minutes agent.argument call=$p7_call_1 name="minutes" value=90
@p7_call_1_arg_rateCentsPerHour agent.argument call=$p7_call_1 name="rateCentsPerHour" value=8000
@p7_call_1_output_cents agent.output call=$p7_call_1 name="cents" datatype="integer"
@p7_call_2 agent.call plan=$plan_7 tool="budget.compare" contract="compare" ready=false selected=false
@p7_call_2_arg_equipmentId agent.argument call=$p7_call_2 name="equipmentId" value="pump-17"
@p7_call_2_arg_cents agent.argument call=$p7_call_2 name="cents" value=$p7_call_1_output_cents
@p7_call_2_arg_maxCents agent.argument call=$p7_call_2 name="maxCents" value=15000
@p7_call_2_output_withinBudget agent.output call=$p7_call_2 name="withinBudget" datatype="boolean"
@p7_call_2_depends_0 agent.dependency before=$p7_call_1 after=$p7_call_2
@p7_call_3 agent.call plan=$plan_7 tool="quote.render" contract="render_quote" ready=false selected=false
@p7_call_3_arg_equipmentId agent.argument call=$p7_call_3 name="equipmentId" value="pump-17"
@p7_call_3_arg_cents agent.argument call=$p7_call_3 name="cents" value=$p7_call_1_output_cents
@p7_call_3_arg_withinBudget agent.argument call=$p7_call_3 name="withinBudget" value=$p7_call_2_output_withinBudget
@p7_call_3_output_text agent.output call=$p7_call_3 name="text" datatype="string"
@p7_call_3_depends_0 agent.dependency before=$p7_call_2 after=$p7_call_3
@p7_call_3_depends_1 agent.dependency before=$p7_call_1 after=$p7_call_3
```

Sursa fragmentului este [plan-1.sop](../../runs/knowledge-authoring/03-composed-quote/plan-1.sop). Argumentele viitoare referă porturi, nu valori presupuse. Executivul apelează numai nodul selectat, validează [observația calculului](../../runs/knowledge-authoring/03-composed-quote/observation-1.sop), actualizează memoria și emite planul următor. [Circuitul de progres](../../runs/knowledge-authoring/03-composed-quote/progress.sop) păstrează obligațiile și dovezile.

## 5. Importurile care trebuie respinse

[Lotul vechi](../../examples/knowledge-authoring/manifest-stale.sop) pretinde că `pump-17` este `ready`, dar cu un timp anterior observației existente. [Lotul din altă sursă](../../examples/knowledge-authoring/manifest-cross-source.sop) schimbă și modelul, și condiția. Politica `same-source-newer` nu autorizează niciuna dintre înlocuiri.

Scriptul încearcă efectiv importul ambelor loturi și verifică eroarea, valoarea originală, proveniența și generația neschimbate. Rapoartele sunt [rejected-stale.sop](../../runs/knowledge-authoring/rejected-stale.sop) și [rejected-cross-source.sop](../../runs/knowledge-authoring/rejected-cross-source.sop).

## 6. Extindere numai prin date

[Pachetul suplimentar](../../examples/knowledge-authoring/manifest-extension.sop) adaugă echipamentul `pump-21`, model `P-200`, și bugetul de 7.000 de eurocenți. Procedura lui `P-200` era deja cunoscută: 30 de minute la 12.000 de eurocenți pe oră. Fără o regulă sau un handler nou, motorul obține devizul de 6.000 și confirmă încadrarea în buget.

Acesta este sensul concret al extinderii prin cunoaștere: noi entități și valori într-o semantică deja declarată. Dacă se cere repararea efectivă, rezervarea unui tehnician sau optimizarea mai multor intervenții, se adaugă contractele și mecanismele necesare acelor obiective.
