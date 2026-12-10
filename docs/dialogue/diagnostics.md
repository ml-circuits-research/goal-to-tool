# Ce explică motorul când nu găsește un plan

Un rezultat include `status`, `detail`, `failure`, `diagnosis`, `diagnosticText` și `cnlText`. Ultimele două sunt, respectiv, un circuit SOP și o explicație deterministă în engleză. Ele sunt construite din verificări și ramuri efectiv examinate. Nu se generează o poveste despre pași care nu au avut loc.

Implementările sunt în [diagnostics.mjs](../../lib/diagnostics.mjs), [goals.mjs](../../lib/goals.mjs) și [planner.mjs](../../lib/planner.mjs). Schema generată este [diagnostics.sop](../../schemas/diagnostics.sop). [Testele reviewului](../../tests/v6-review.test.mjs) verifică inclusiv un plan parțial, o premisă lipsă, o interdicție și un buget epuizat.

## Ce informație păstrează

| Situație observată | Informație în diagnostic | Continuare justificată |
|---|---|---|
| Task necunoscut | `unknown_intent`, concept și fir | Alegerea unui sens declarat sau adăugarea unui `goal.intent` cu o condiție observabilă |
| Argument absent | `missing_role`, fir și rol | Întrebare de valoare sau propunere susținută de context |
| Mai multe răspunsuri distincte | `ambiguous_query`, rol și valori cu suport | Selectarea explicită a uneia dintre interpretări |
| Premisă fără suport/producător în ramura examinată | `missing_premise`, pattern cu variabilele deja legate | O observație justificată, o regulă aplicabilă ori un tool care poate produce acea informație |
| Parametru necesar nelegat | `unbound_parameter`, tool și parametru | Corectarea contractului sau furnizarea intrării |
| Legătură incompatibilă cu un tip restrâns | `parameter_type` sau `local_type` | Corectarea datelor ori a contractului; apelul nu este executat |
| Tool neînregistrat în host | `adapter_unavailable`, tool și motiv | Înregistrarea bindingului sau folosirea altui provider disponibil |
| Tool interzis/dezactivat | `forbidden_tool` / `disabled_tool`, provider și politici | Explicarea blocajului, fără eliminarea automată a politicii |
| Același apel fără informație nouă | `exhausted_action` | Informație nouă relevantă ori o altă strategie declarată |
| Limita căutării | `budget` / `depth_budget` | Un buget explicit mai mare sau restrângerea spațiului de căutare |
| Efect incert | `needs_observation` | Reluarea operației originale și reconciliere |

Un catalog invalid produce `invalid_catalog` înainte de apeluri. O schemă semantic-goal invalidă păstrează constatările validatorului. Rolurile necunoscute nu sunt șterse pentru a fabrica un plan.

## Exemplu concret: model fără procedură

În [catalogul de mentenanță](../../examples/knowledge-authoring/catalog.sop), un deviz necesită o procedură pentru modelul echipamentului. Contextul poate conține:

```sop
@equipment kb.fact concept="equipment" equipmentId="X" modelId="UNKNOWN" condition="service-needed"
```

Cererea este:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="X"
```

Căutarea leagă echipamentul `X` de modelul `UNKNOWN`, apoi ajunge la o cerință `procedure(modelId="UNKNOWN")`. În acest exemplu nu există nici fapt, nici tool declarat care să o producă. Raportul conține un `diagnostic.issue kind="missing_premise"` legat de un `diagnostic.pattern concept="procedure" modelId="UNKNOWN"`; variabilele care rămân nelegate sunt păstrate. Nu este apelat un calculator cu o durată inventată.

Textul CNL spune că o ramură respinsă cere procedura respectivă. **Nu spune că adăugarea ei garantează întregul deviz**: ulterior poate lipsi și bugetul. Raportul arată golurile găsite în ramuri, nu calculează un set minim și suficient de reparații ale întregii baze de cunoaștere.

## Ce înseamnă progresul

`diagnostic.achievement` provine din ultima evaluare a obligațiilor. `supported` înseamnă susținut acum; `completed` desemnează un subtask deja încheiat potrivit semanticii dependențelor; `bound` reprezintă o referință deja legată. Numărul de apeluri este numit **attempted**, deoarece o invocare poate eșua ori poate întoarce o observație respinsă.

Într-o execuție reactivă care a realizat prima condiție, dar nu poate realiza a doua, raportul păstrează prima condiție ca susținută și descrie separat cerința rămasă. Numărul de pași nu este transformat într-un procent de înțelegere sau de finalizare.

## Limite și semnificația lui `complete`

Planificatorul păstrează cel mult 64 de motive distincte de respingere pentru o căutare, plus contoare. Dacă raportul se trunchiază sau căutarea își epuizează bugetul, `complete=false`. CNL afișează cel mult 12 motive; circuitul SOP păstrează motivele capturate. `complete` descrie diagnosticul acestei căutări, nu exhaustivitatea lumii sau imposibilitatea logică a cererii.

Motivele ramurilor alternative nu trebuie citite ca o conjuncție de condiții pe care utilizatorul trebuie să le furnizeze pe toate. O regulă cu o comparație falsă, o buclă regresivă și o lipsă de fapt pot proveni din alternative diferite. Catalogul nu permite deducerea inexistenței din absența unui fapt.

Pentru căutarea globală, contradicțiile și lipsurile modelului păstrează stările `inconsistent_goal` și `needs_model`; raportul nu inventează o explicație de nesatisfiabilitate mai puternică decât cea produsă de algoritm.

## Analiză fără execuție

`diagnoseRequest({catalogText, requestText, contextText, domainContextText})` poate face o probă limitată fără a apela tooluri. Aplică validarea, proiecțiile declarate, inferența și căutarea regresivă asupra contextului furnizat. Nu interoghează un depozit extern, nu execută tranziții reale și nu înlocuiește planificarea globală a executivului. Un rezultat `planned` arată existența unui front de apel, nu finalizarea cererii.

Când funcția primește `result` de la `runAgent`, returnează diagnosticul execuției efective. Acesta este traseul folosit de sesiunea conversațională. Preferința `execution.report="summary"` modifică detaliile afișate, nu dovezile confirmate care determină memoria sesiunii.
