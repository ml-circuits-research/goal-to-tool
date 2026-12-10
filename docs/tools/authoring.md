# Procedură pentru un coding agent: din cod și documentație în tool executabil

Obiectivul autorului este să producă un pachet declarativ verificabil: vocabularul comun al faptelor, contractul semantic al toolului, bindingul către implementare și cereri demonstrative. Motorul nu trebuie modificat pentru un nou tool care se exprimă în acest profil.

[Ghidul contractelor](../guides/tool-authoring.md) explică toate firele `tool.*`. [Ghidul bindingurilor](bindings.md) definește proiecția către cod. Acest document stabilește procedura care le unește.

## 1. Citește comportamentul care afectează execuția

Nu deduce efectele din numele funcției. Inspectează funcția/exportul/CLI și documentația disponibilă. Scrie explicit în documentația toolului următoarele decizii:

| Întrebare | Decizie care trebuie să apară în pachet |
|---|---|
| Ce argumente primește? | Nume, ordine, tip, unitate, limite, valori implicite și semnificația absenței versus `null`. |
| Ce condiții sunt necesare? | Fapte sau argumente care trebuie confirmate înainte de apel, inclusiv versiuni dacă există concurență. |
| Ce poate rezulta? | Succes, rezultat gol, refuz, conflict, eroare fără efect și efect incert. |
| Ce schimbă în afara funcției? | Clasificare `pure`, `read` sau `write`, efecte observate și invalidări. |
| Ce confirmă succesul? | Valori efectiv returnate, coduri documentate, receipt al operației sau citire de reconciliere. |
| Cum se repetă? | Idempotent sau nu; cheia operației; ce rezultat confirmă că o reluare este admisibilă. |
| Cum se oprește? | Suportul real pentru semnalul de anulare; limitele timeoutului și ale proceselor descendente. |

Documentează separat ipotezele care nu pot fi verificate în cod. O descriere de interfață nu confirmă adevărul datelor externe. Dacă API-ul expune doar text liber fără structură stabilă, autorul trebuie să definească și să testeze un adaptor de observație potrivit acelui text sau să păstreze textul ca attachment; nu inventează fapte din el.

## 2. Reutilizează semantica canonică

Caută mai întâi conceptele și rolurile deja existente în catalog. Dacă două tooluri manipulează aceeași cantitate, folosesc același concept, aceeași unitate și aceleași reguli de identitate. Pentru o nouă stare, declară `fact.spec`, `fact.slot` și `fact.key`. Pentru o dovadă de eveniment, folosește `mode="receipt"`. Pentru o concluzie logică, folosește `mode="derived"` și o regulă care explică suportul.

Separă o listă ca valoare de o mulțime de fapte: o listă tipată are o identitate și o ordine; faptele pe rând pot fi regăsite independent și trebuie legate de sursă/snapshot dacă se cere exhaustivitate. O observație goală nu dovedește automat că întreaga sursă a fost parcursă. Pentru acoperire se folosesc mecanismele documentate în [prospețime și exhaustivitate](../guides/freshness-and-coverage.md).

## 3. Declară întâi condiția de satisfacere a cererii

```sop
@intent goal.intent concept="quote-service"
@wanted kb.pattern concept="quote-report" equipmentId=?theme
@want goal.want intent=$intent order=1 pattern=$wanted
```

Acesta este sensul cererii `quote-service theme="FAN-63"`. Nu enumeră pașii. Tipurile și rolurile lui `quote-report` trebuie declarate separat. Dacă se cere o nouă observație în locul unei dovezi deja existente, condiția de prospețime trebuie exprimată în preferințe sau în identitatea evenimentului cerut.

## 4. Leagă parametrii, premisele și rezultatele

Pentru calculul unui cost, ID-ul echipamentului și parametrii numerici devin `tool.param`; rezultatul numeric devine `tool.output`. Modelul echipamentului poate fi o variabilă locală care leagă echipamentul de procedură.

```sop
@calculate tool.spec name="service.calculate" handler="service.calculate" kind="pure" cost=1 retries=0 idempotent=true
@id tool.param tool=$calculate name="equipmentId" variable=?equipment datatype="string" required=true
@minutes tool.param tool=$calculate name="minutes" variable=?minutes datatype="integer" required=true
@rate tool.param tool=$calculate name="rateCentsPerHour" variable=?rate datatype="integer" required=true
@model tool.local tool=$calculate variable=?model datatype="string"
@cents tool.output tool=$calculate name="cents" variable=?cents datatype="integer"
@eligible kb.pattern concept="service-eligible" equipmentId=?equipment modelId=?model
@procedure kb.pattern concept="procedure" modelId=?model minutes=?minutes rateCentsPerHour=?rate
@estimate kb.pattern concept="service-estimate" equipmentId=?equipment cents=?cents
@need_1 tool.need tool=$calculate order=1 pattern=$eligible
@need_2 tool.need tool=$calculate order=2 pattern=$procedure
@provide tool.provide tool=$calculate pattern=$estimate
@ok tool.outcome tool=$calculate name="ok" action="continue" applied="none"
@observe tool.observe outcome=$ok pattern=$estimate required=true
```

Acest fragment folosește schemele canonice din [catalogul complet](../../examples/tool-bindings/catalog.sop). Planificatorul poate lega costul dorit de această capacitate, apoi caută eligibilitatea și procedura. După apel, rezultatul trebuie să conțină numărul efectiv calculat. `tool.provide` este o promisiune de capacitate, nu o observație anticipată.

O variabilă `tool.local` este un martor obținut din premise; nu este un argument transmis automat funcției. Dacă alegerea unui fișier, record, provider sau proprietar trebuie să controleze ce execută toolul, declară alegerea ca `tool.param`. Dacă valoarea este cunoscută doar după apel, declar-o ca `tool.output`. Nu folosi o variabilă locală pentru a ascunde o alegere care schimbă rezultatul funcției.

## 5. Descrie outcome-urile, nu doar succesul

Pentru un tool care modifică starea:

| Situație documentată | Modelare |
|---|---|
| Efect confirmat de receipt | `applied="yes"`, observații obligatorii și invalidările stării vechi. |
| Refuz confirmat înainte de efect | `applied="none"`; retry numai dacă este justificat și limitat. |
| Conflict de versiune | Observație nouă și replanning; versiunea veche nu rămâne premisă validă. |
| Timeout sau conexiune pierdută după trimitere | Efect incert, păstrarea identității și reconciliere. |

Un exit code 0 poate confirma că un formatter a produs text. Nu confirmă universal că un upload, o migrare sau o tranzacție a ajuns în starea dorită. Autorul trebuie să citească sensul acelui cod pentru toolul respectiv și să modeleze dovezile necesare.

## 6. Scrie bindingul și înregistrează codul

Folosește `binding.arg` pentru ordinea parametrilor, `binding.outcome` pentru selectorii răspunsurilor și `binding.fact`/`binding.field` pentru proiecția în vocabularul comun. În cazul unei comenzi, declară `tool.argv` și înregistrează executabilul la host. [Exemplul](../../examples/tool-bindings/register.mjs) conține numai înregistrarea targeturilor, fără rescrierea algoritmilor și fără ramuri după scenariu.

Dacă interfața cere un protocol special, instanțe de clase, streamuri, callbacks, autentificare, transformări structurale elaborate sau control asupra unui arbore de procese, coding agentul scrie un adaptor la marginea sistemului. Acesta se înregistrează prin `transport="adapter"`, `result="sop"`; motorul rămâne același. Nu adăuga transformări specifice aplicației în planificator sau în unificator.

Valorile compuse se transmit prin porturi tipate și carrier-ele SOP existente. Profilul curent al catalogului nu exprimă un default compus/null direct în câmpul scalar `tool.param.default`; folosește un argument explicit sau un adaptor care are acel default documentat. Absența unui argument și o valoare `null` explicită nu sunt interschimbabile.

## 7. Demonstrează compunerea și defecțiunile relevante

Validarea se face în patru straturi:

1. **Contract și binding:** încărcarea catalogului, schemele închise, țintele înregistrate și raportul `inspectToolBindings` fără lipsuri pentru toolurile activate.
2. **Interfața reală:** cel puțin un apel direct care verifică ordinea parametrilor, tipurile și observarea rezultatului. Include refuzul/eroarea documentată și un rezultat deformat.
3. **Compunere:** o cerere `semantic-goal` care folosește rezultatul unui tool ca premisă/argument pentru altul. Verifică faptele finale și toolurile efectiv apelate.
4. **Controlul buclei:** o situație fără premise, una ambiguă dacă există alegeri, și o schimbare externă/eroare care cere observație sau replanning. Nu lăsa un test de succes să mascheze o cerere executată cu argumentele greșite.

Nu este suficient ca fișierul să se parseze. Nici existența unui plan nu demonstrează că API-ul respectă contractul. Dovada demonstrativă trebuie să includă cererea, contextul, apelurile generate și observațiile acceptate. Toate materialele explicative rămân sub `docs/`; datele și fixture-urile rămân SOP.

## 8. Ce este generic și ce trebuie autorat

Motorul generic realizează legarea variabilelor, regresia prin capabilități și reguli, selecția conform politicilor, compilarea apelurilor, verificarea observațiilor și replanningul. Bindingul generic acoperă apeluri poziționale/de record, argv fără shell, selectori de outcome și proiecții de date finite structurate. Codul toolului poate ascunde un algoritm complex: un solver, o analiză statică, un calcul pe graf sau un client de stocare.

Autorul furnizează semantica: ce înseamnă succes, care sunt premisele, în ce unități sunt valorile și cum se confirmă efectele. Numele, documentația sau schema parametrilor nu înlocuiesc aceste legături. Un coding agent poate pregăti acest pachet din surse și documentație, apoi exemplele executabile îi verifică interpretarea. Odată acceptat pachetul, aceleași mecanisme ale motorului îl compun cu alte tooluri care folosesc vocabularul comun.
