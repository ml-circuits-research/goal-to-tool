# Contractul comun al bibliotecii

## Fișiere autoritative

| Nivel | Fișier | Consumator |
|---|---|---|
| Schema upstream a cererilor | [semantic-goal.sop](../../schemas/semantic-goal.sop) | Checkerul semantic-goal |
| Schema generică a toolurilor | [tools.sop](../../schemas/tools.sop) | `loadCatalog` |
| Cele 100 de contracte și tipurile lor | [catalog/default/tools.sop](../../catalog/default/tools.sop) | Planner și validator |
| Legătura cu funcțiile reale | [bindings.sop](../../catalog/default/bindings.sop) | Invokerul generic |
| Etichete CNL și sloturi | [interpretation.sop](../../catalog/default/interpretation.sop) | Sesiunea conversațională |
| Descrieri interogabile | [knowledge.sop](../../catalog/default/knowledge.sop) | Query și inventarierea capabilităților |
| Schema manifestului | [schema.sop](../../catalog/default/schema.sop) | Validarea metadatelor și rapoartelor |

`scripts/build-default-catalog.mjs` generează aceste artefacte din definițiile implementate. Fiecare definiție conține nume, familie, argumente, semantica rezultatului, limite, exemplu și implementare. Adăugarea unui tool cere o asemenea definiție sau un contract nativ echivalent; nu cere modificarea algoritmului plannerului.

## Tipurile nu stabilesc singure semantica

Un tip record descrie forma argumentelor. Precondiția și postcondiția descriu utilitatea operației. De exemplu, explicația Horn cere observația completă `logic.horn.forward`, pentru exact aceeași problemă. Plannerul leagă rezultatul în `evidence_deduction`. Implementarea extrage efectiv din acel rezultat numai strămoșii concluziei cerute.

Fragmentul relevant din catalogul generat este:

```sop
@need kb.pattern concept="cognition-result" tool="logic.horn.forward" input=?input usable=true complete=true status="ok" value=?evidence_deduction
```

În catalogul complet, acest pattern este legat prin `tool.need` de toolul explicației, iar variabila are un `tool.param` declarat. Nu există matching textual între descrierile englezești ale celor două funcții.

Cele 100 de tooluri folosesc operații asupra datelor finite: rezultate cognitive, dovezi, ipoteze, frontiere și starea explicită a discuției. Un tool de business poate expune în schimb fapte native de domeniu, precum un fișier existent sau o operație acceptată, folosind aceleași scheme generale.

## Schema observației cognitive

`cognition-result` este un `fact.spec` cu `mode="receipt"`. Câmpurile sunt:

| Câmp | Tip | Semnificație |
|---|---|---|
| `tool` | string | Operația executată |
| `input` | Record | Argumentele efective, ca parte a identității rezultatului utilizabil |
| `status` | enum | `ok`, `partial`, `invalid`, `not-found` |
| `complete` | boolean | A fost încheiată operația declarată; true numai pentru `ok` |
| `usable` | boolean | Poate alimenta un consumator compatibil; true pentru `ok` și `partial` |
| `epistemic` | enum | `entailed`, `hypothesis`, `candidate`, `observed`, `summary` |
| `value` | Record | Rezultatul tipizat intern al algoritmului |
| `evidence` | Records | Dovezi, martori sau proveniență explicită |
| `summary` | string | Propoziție CNL engleză produsă din rezultat |

De exemplu, `logic.abduction.minimal` poate avea `status="ok"`, `complete=true`, `epistemic="hypothesis"`. A calculat explicațiile minimale din universul declarat; nu a stabilit care explicație a avut loc în lume. `guidance.frontier-step` poate avea `status="partial"`, `complete=false`, cu o frontieră care conține drumuri deja verificate.

`not-found` nu satisface obiectivul standard care cere un rezultat complet. Unele tooluri întorc în schimb un rezultat complet cu o proprietate booleană falsă — de exemplu, verificarea unui certificat nevalid. Operația de verificare s-a încheiat, iar rezultatul ei este negativ. Câmpurile specifice fiecărui tool sunt descrise în [reasoning](reasoning.md).

## Legătura cu cererea

Pentru fiecare nume de tool, generatorul produce un `goal.intent` și un `goal.want` pentru o observație cognitivă cu același `tool`, același `input`, `status="ok"` și `complete=true`. `theme` din cerere este transportul literal al problemei. O cerere mai abstractă se leagă printr-un intent de domeniu și postcondițiile sale; nu este necesar ca vocabularul aplicației să folosească numele funcției.

Referințele în `semantic-goal.query` pot rezolva date lipsă din faptele normale ale catalogului. Pentru `cognition-result`, proiecțiile sunt `name→tool`, `topic→input`, `theme→value`, `property→status`, `manner→summary`. Cererea și toate valorile compuse folosesc transportul SOP din [ghidul valorilor](../guides/structured-values.md).

## Dependențe și refolosire

Un consumator cu o dependență strictă cere `complete=true`. Un consumator care poate folosi progres parțial declară `allowPartial`; generatorul elimină acea condiție din necesitate și păstrează `usable=true`. Rendererul de progres este un asemenea consumator.

Rezultatele conversaționale depind și de faptul `conversation-revision`. Orice modificare reușită a workspaceului produce revizia nouă și invalidează chitanțele citirilor conversaționale. O citire identică după corecție este astfel o operație justificată de o altă stare, nu o reutilizare a răspunsului vechi. [Testul acestei secvențe](../../tests/v7-guidance.test.mjs) execută inspectare → retragere → reinspectare → trasarea suportului.

Biblioteca nu transformă proza din `semantics` în axiome. Faptele `cognitive-capability` permit găsirea și explicarea inventarului. Semantica operațională rămâne în contract, în implementare și în verificator. Pentru cunoașterea de domeniu se folosesc [schemele și procedura de import](../knowledge/README.md).

## Limitele validatorului

`Record` este un tip de transport deschis. Fiecare input declară câmpurile obligatorii și tipurile de bază. Invariabile precum unicitatea nodurilor, consistența domeniilor CSP, suma ponderilor sau validitatea unei formule sunt verificate de implementarea concretă. Un câmp suplimentar nu primește automat o semnificație. Un adaptor nou trebuie să declare și să testeze ce acceptă și ce respinge.

Un pachet poate folosi tipuri native închise, liste cu limite și refinements dacă are nevoie de o respingere mai strictă înainte de apel. Nu există o promisiune de verificare statică completă a codului arbitrary; există granițe de tip, observații validate și teste de semantică executată.
