# Adăugarea cunoașterii și semanticii toolurilor

Acest ghid descrie o procedură executabilă: surse → mapări explicite → fapte canonice SOP → verificarea importului → teste de utilizare prin `semantic-goal` și tooluri. Adăugarea datelor nu învață automat sensul unei operații; catalogul declară legăturile pe care motorul le poate folosi.

## Ce citești și ce rulezi

| Scop | Document sau comandă |
|---|---|
| Instruiesc un coding agent pentru această muncă | [Skillul și sarcina recomandată](skill-guide.md) |
| Adaug o sursă, o regulă sau o capacitate | [Procedura de lucru](workflow.md) |
| Scriu manifestul, mapările și verificările | [Schema pachetului](package-schema.md) |
| Explic de ce informația permite un apel | [Semantica și legăturile](semantics.md) |
| Pregătesc SQL, RDF, SKOS, OWL sau multe loturi | [Surse și import în masă](sources.md) |
| Folosesc skillul pe o sursă nouă, cu alte unități | [Facility register: utilizare independentă](facility-register.md) |
| Integrez funcții JavaScript obișnuite și compun un răspuns în engleză | [Disponibilitate: normalizare, selecție și răspuns](availability/README.md) |
| Urmăresc o demonstrație completă | [Mentenanță: de la CSV la răspuns](walkthrough.md) |

Din rădăcina proiectului:

```sh
node scripts/knowledge.mjs validate examples/knowledge-authoring/manifest.sop
node scripts/knowledge-demo.mjs
node --test tests/v5-knowledge-demo.test.mjs tests/v5-knowledge.test.mjs tests/v5-store.test.mjs
```

Prima comandă validează datele, tipurile și mapările. A doua creează un depozit SQLite temporar, importă și redeschide baza, execută șapte cereri, verifică două importuri conflictuale și scrie [urmele generate](../../runs/knowledge-authoring/summary.sop). Nu modifică o bază existentă. Testele verifică separat pipeline-ul, deciziile de import și compunerea toolurilor.

## Patru modificări distincte

| Modificare | Reprezentare | Verificarea necesară |
|---|---|---|
| Entități și stări noi | `kb.fact`, `kb.evidence`, `knowledge.dataset` | Tipuri, identitate, sursă, timp, conflicte și query de control. |
| Relație deductivă nouă | `rule.spec`, `rule.when`, `rule.then`, gărzi | Concluzie corectă, contraexemplu și retragerea suportului. |
| Sens executabil al unei cereri | `goal.intent`, `goal.want`, `query.role` | O cerere semantic-goal produce obiectivul și legările așteptate. |
| Capacitate nouă | `tool.spec`, parametri, precondiții, rezultate, adaptor | Comportamentul adaptorului corespunde contractului, inclusiv erorile și efectele incerte. |

Un pachet poate furniza date și un catalog complet care conține aceste declarații. Importarea datelor în SQLite nu schimbă automat catalogul unei execuții aflate în curs. Gazda furnizează explicit catalogul potrivit la `runAgent`.

## Granița verificărilor

`validate` verifică reprezentarea și contractele statice. `preview` compară un lot cu un snapshot al bazei. `import` aplică atomic acel lot, după verificarea digestului fișierelor și a snapshotului. `check` verifică numărul faptelor stocate care satisfac patternuri declarate. Niciuna dintre aceste comenzi nu înlocuiește un test care execută o cerere cu `runAgent` și observă apelurile rezultate.

Fișierele publice de contract și raport sunt SOP. Intrarea CSV este un format de sursă acceptat. Nu există un importator universal de ontologii, un crawler sau un mecanism de inducere a regulilor în acest pipeline.
