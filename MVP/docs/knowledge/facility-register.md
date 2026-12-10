# Registrul de clădire: conversia unităților și reutilizarea devizului

Pachetul [examples/facility-register](../../examples/facility-register/manifest.sop) adaugă cinci fapte într-un depozit SQLite izolat: două echipamente, o procedură și două bugete. Reutilizează catalogul de mentenanță fără a-i modifica vreun octet și importă implementarea existentă `createMaintenanceInvoker`. Motorul, regula de inferență, sensul scopului și adaptoarele toolurilor rămân aceleași.

## Contractul sursei și maparea

Cele trei exporturi CSV originale sunt păstrate în [source/equipment.csv](../../examples/facility-register/source/equipment.csv), [source/procedures.csv](../../examples/facility-register/source/procedures.csv) și [source/budgets.csv](../../examples/facility-register/source/budgets.csv). Cerința acestui exemplu stabilește `source="facility-register"` și `observedAt=1796803200000` pentru fiecare export. Toate cele cinci afirmații păstrează aceste valori după import și după redeschiderea bazei. Datele sunt sintetice; URI-ul și descrierea licenței din manifest sunt metadate, fără a autentifica originea sau a declara drepturi asupra unei surse externe.

| Câmp sau valoare din sursă | Interpretare canonică |
|---|---|
| `ExternalID` al echipamentului | `equipment.equipmentId`; cheia stării curente. |
| `ExternalID` al bugetului | `service-budget.equipmentId`; aceeași identitate de echipament. |
| `FAN-63`, `FAN-64` | Aliasuri explicite pentru `fan-63`, respectiv `fan-64`, în ambele mapări. |
| `Model` al echipamentului | `equipment.modelId`; se păstrează exact `F-300`. |
| `Model` al procedurii | `procedure.modelId`; cheia și valoarea de legătură `F-300`. |
| `SERVICE_DUE`, `OK` | Conversie explicită la `service-needed`, respectiv `ready`. |
| `Minutes` al procedurii | `procedure.minutes=75`; întreaga valoare trebuie să reprezinte un număr întreg. |
| `HourlyEUR=110.50` | `procedure.rateCentsPerHour=11050`; eurocenți pe oră. |
| `LimitEUR=150.00` | `service-budget.maxCents=15000`; eurocenți. |

[Adaptorul de pregătire](../../examples/facility-register/prepare.mjs) folosește `parseCsv`, `parseKnowledgePackage` și `convertKnowledgeDataset` din motor. Conversia sumelor are loc înaintea conversiei declarate la tipul întreg: adaptorul separă cifrele zecimale și folosește aritmetică `BigInt`, fără înmulțire în virgulă mobilă binară. Acceptă sume nenegative în euro, cu cel mult două cifre zecimale, și respinge precizia suplimentară, notația exponențială, virgula zecimală, textul suplimentar, valorile negative și rezultatele întregi care nu se pot reprezenta exact. Catalogul verifică separat intervalul tipului `EuroCents`.

Dicționarele de identificatori și valori enumerate sunt declarate prin `knowledge.value` în manifest. O etichetă sau un alias necunoscut produce respingere; identitatea nu este dedusă prin schimbarea literelor mari în mici sau prin similaritate semantică. Mapările manifestului sunt intrări executabile pentru adaptorul de pregătire. Loaderul obișnuit al pachetului consumă dataseturile SOP rezultate, fiecare cu `kb.evidence` explicit; nu efectuează el însuși conversia din euro în eurocenți.

[Raportul pregătirii](../../examples/facility-register/preparation.sop) înregistrează hashurile SHA-256 ale fiecărui export brut și dataset SOP canonic. Digestul pachetului identifică manifestul, catalogul și dataseturile SOP importate. Hashurile surselor permit verificarea octeților folosiți, fără a autentifica singure originea acestora. Pregătirea validează întregul pachet normalizat înaintea scrierii dataseturilor, inclusiv conflictele între identități canonice duplicate.

## Circuitul semantic-goal și rezultatul observabil

Ambele cereri folosesc sensul existent `quote-service` și preferința de acces la depozitul extern. Diferă numai valoarea `theme`:

```sop
@task semantic-goal.task concept="quote-service" agent=assistant theme="fan-63" given=$external
@external semantic-goal.preference concept="knowledge" property="store" theme="external"
```

Scopul cere un `quote-report` observat pentru echipamentul solicitat. Regula existentă `needs-service-with-known-procedure` leagă starea `service-needed` de procedura modelului și derivă `service-eligible`. Această concluzie permite `service.calculate`; devizul observat și bugetul importat permit `budget.compare`; devizul și decizia observată permit `quote.render`. Eligibilitatea, estimările, deciziile și rapoartele nu sunt importate ca afirmații ale sursei.

| Cerere | Apeluri efective | Rezultat observat |
|---|---|---|
| [fan-63](../../examples/facility-register/requests/quote-fan-63.sop) | `service.calculate` → `budget.compare` → `quote.render` | `solved`; `quote-report` cu `cents=13813`, `withinBudget=true`. |
| [fan-64](../../examples/facility-register/requests/quote-fan-64.sop) | Niciun apel. | `blocked`; nu sunt fabricate eligibilitatea, devizul, decizia sau raportul. |

Calculul existent rotunjește în sus la un eurocent întreg: `ceil(75 × 11050 / 60) = 13813`, adică 138,13 €. Suma se încadrează în plafonul de 150,00 €. Starea `ready` a lui `fan-64` nu satisface premisa `service-needed`. Niciuna dintre cereri nu execută și nu autorizează o reparație; toate adaptoarele reutilizate sunt operații pure de calcul sau prezentare a devizului.

Verificările executabile inspectează apelurile și argumentele efective, ordinea lor, eligibilitatea derivată și faptul final care conține devizul. Ele confirmă și că depozitul extern păstrează cele cinci afirmații și aceeași generație după calcularea devizului.

## Reproducerea importului și a demonstrației

Din rădăcina proiectului:

```sh
node examples/facility-register/prepare.mjs
node scripts/facility-register-demo.mjs
```

A doua comandă creează un director nou sub `runs/facility-register-*`, păstrează baza SQLite de staging și afișează calea împreună cu un rezumat SOP. Un argument opțional selectează un director de staging gol. O bază deja importată nu este resetată. Dovezile execuției livrate sunt păstrate în [runs/facility-register/summary.sop](../../runs/facility-register/summary.sop). Baza originală a încercării a rămas în mediul izolat al validării; scriptul creează o bază nouă când reproduci demonstrația.

Scriptul execută efectiv secvența CLI de mai jos, citește rapoartele SOP și transmite la import exact digestul și snapshotul din previzualizare. Pentru rulare manuală, înlocuiește valorile `SNAPSHOT_FROM_PREVIEW` și `DIGEST_FROM_PREVIEW` cu cele obținute din raport:

```sh
node scripts/knowledge.mjs validate examples/facility-register/manifest.sop
node scripts/knowledge.mjs preview examples/facility-register/manifest.sop --db NEW_STAGING.sqlite
node scripts/knowledge.mjs import examples/facility-register/manifest.sop --db NEW_STAGING.sqlite --snapshot 'SNAPSHOT_FROM_PREVIEW' --digest 'DIGEST_FROM_PREVIEW'
node scripts/knowledge.mjs check examples/facility-register/manifest.sop --db NEW_STAGING.sqlite
```

Prima previzualizare a identificat cinci inserări, fără actualizări, reîmprospătări sau respingeri; previzualizarea însăși nu a inserat fapte. Importul a salvat cinci afirmații la generația 1. Cele cinci verificări asupra faptelor stocate au trecut, cu traversarea completă a selectorilor lor. Repetarea pachetului a produs cinci decizii `unchanged` și zero fapte importate, fără schimbarea generației. Aceste verificări privesc cunoașterea stocată; verificările ulterioare cu `runAgent` demonstrează separat comportamentul.

## Verificări executate și dovezi

[Scriptul demonstrației](../../scripts/facility-register-demo.mjs) păstrează rapoarte SOP pentru validare, previzualizare, import, repetarea importului, verificări, respingeri și circuitele semantic-goal executate. [Testele specifice](../../tests/facility-register.test.mjs) verifică și conversia exactă a sumelor, câmpurile CSV între ghilimele, aliasurile și etichetele necunoscute, tipurile scalare greșite, sumele în afara intervalului și conflictele de identitate canonică.

```sh
node --test tests/facility-register.test.mjs tests/v5-knowledge-demo.test.mjs tests/v5-knowledge.test.mjs tests/v5-store.test.mjs
node scripts/verify-package.mjs
```

În încercarea izolată inițială, pe Node v24.22.3 și Linux x64, au trecut **25 de teste focalizate, fără eșecuri**. Acesta este rezultatul istoric al încercării skillului, nu numărul total al testelor v5. Rezultatul autoritativ al suitei finale integrate este în [runs/review-v5/test-run.txt](../../runs/review-v5/test-run.txt). Demonstrația folosește ceasul fix `1796889600000` și păstrează timpul observării furnizat de sursă, fără a fabrica prospețime.

Regresiile de actualizare resping un digest greșit, un snapshot de bază devenit vechi, o observație conflictuală mai veche din `facility-register` și o observație conflictuală mai nouă din altă sursă. Ultimele două folosesc pachete izolate de test cu politica `same-source-newer`; faptele, proveniența și generația rămân neschimbate. Pachetul principal păstrează politica `reject-conflict`.

În aceeași încercare inițială a trecut și verificarea generală a consistenței: scheme generate, integritatea schemei semantic-goal upstream, parsarea SOP, circuite de progres și legături din documentație. Prima invocare a întâlnit o pagină de documentație încă în lucru; verificarea a fost repetată cu succes după disponibilitatea fișierelor respective. Rezultatele acelei încercări sunt consemnate în [verification.sop](../../runs/facility-register/verification.sop).

Demonstrația verifică importul și compunerea pentru un snapshot sintetic de cinci fapte. Ea nu adaugă un operator de execuție, aliniere automată de ontologii, autentificarea provenienței, precedență între surse în afara politicii declarate sau dovezi de performanță la scară de producție.
