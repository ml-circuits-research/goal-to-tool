# O cerere API urmărită până la efectul confirmat

Acest exemplu folosește un catalog separat de cel pentru fișiere: [workspace/catalog.sop](../../examples/workspace/catalog.sop). Motorul primește un task `activate`; descoperă proprietarul resursei, caută abonamentul, deduce eligibilitatea și execută o activare condiționată de versiune. Operațiile sunt implementate de [un adaptor API cu stare](../../lib/workspace-simulation.mjs), fără condiții după numele scenariului.

Pentru reproducere:

```sh
node --test tests/workspace.test.mjs
node scripts/workspace-demo.mjs
```

Fișierele generate sunt în `runs/workspace/`. [Ghidul de authoring](../guides/tool-authoring.md) explică toate deciziile de modelare; aici urmărim cum acele declarații devin o execuție.

## 1. Ce primește agentul și ce există numai în lume

În [cazul normal](../../examples/workspace/01_normal/request.sop), cererea completă este:

```sop
@task semantic-goal.task concept="activate" agent=assistant theme="workspace-17"
```

[Contextul](../../examples/workspace/01_normal/context.sop) este gol. Starea de mai jos este încărcată numai de simulator; nu este oferită planificatorului:

```sop
@resource workspace.resource name="workspace-17" status="draft" version=1 owner="account-7"
@account workspace.account name="account-7" plan="pro" version=1
```

Acestea sunt fire de configurare a lumii simulate, distincte de faptele `semantic-goal.info` pe care agentul le va primi din apeluri. Agentul nu știe încă dacă resursa există, ce stare are sau cine o deține.

`goal.want` traduce sensul taskului în condiția `workspace` cu `theme="workspace-17"` și `property="active"`. Acesta este rezultatul verificat la final. Nici existența unui plan, nici un răspuns etichetat `ok` nu satisfac singure condiția.

## 2. Cum se desface obligația

Catalogul oferă două capacități relevante pentru starea dorită:

| Candidat | Ce poate aduce | Ce cere înainte |
|---|---|---|
| `workspace.inspect` | O observație a stării curente; resursa ar putea fi deja activă | ID-ul resursei |
| `workspace.activate` | O stare activă după executarea operației | Workspace observat `draft`, versiunea așteptată și eligibilitate |

Prima inspectare este un candidat mai ieftin. Dacă observă `active`, scopul este deja satisfăcut. În acest caz observă `draft`; informația ajută la pregătirea activării, dar nu confirmă scopul.

Pentru activare, precondiția `eligible` este explicată de o regulă, nu de un tool care returnează arbitrar verdictul:

| Obligație | Mod de justificare |
|---|---|
| `workspace-17` trebuie activat | Candidat `workspace.activate` |
| Trebuie cunoscută versiunea curentă a stării `draft` | Observația `workspace.inspect` |
| `workspace-17` trebuie să fie eligibil | Regula `pro-owner-can-activate` |
| Trebuie cunoscut proprietarul | Același fapt `workspace` observat |
| Proprietarul trebuie să aibă abonament `pro` | Un fapt `subscription`, obținut prin `account.inspect` |

Acesta este un arbore de obligații. Alternativele de furnizori sunt ramuri dintre care se alege; precondițiile unui furnizor trebuie satisfăcute împreună. Referințele și variabilele determină datele transmise între ramuri.

Inspectarea resursei leagă proprietarul de `account-7`. Prin variabila comună din regula auxiliară, motorul află ce cont trebuie inspectat. Cererea inițială nu conține acel cont și nici numele toolului `account.inspect`.

## 3. Unde apare inferența și unde apare efectul

O observație a abonamentului `pro`, împreună cu observația proprietarului, justifică faptul:

```sop
@eligibility semantic-goal.info concept="eligible" theme="workspace-17" purpose="activate"
```

Acest fragment arată forma faptului derivat; identificatorul intern al dovezii se găsește în jurnalul de progres. Nu există un apel API suplimentar pentru aplicarea regulii. Memoria păstrează suporturile, astfel încât eligibilitatea poate fi retrasă dacă una dintre premise își pierde valabilitatea.

Activarea poate fi acum compilată cu două argumente determinate: `resource="workspace-17"` și `version=1`. Înainte de apel, executivul verifică din nou precondițiile confirmate. Adaptorul verifică independent versiunea și abonamentul efectiv, schimbă starea în `active`, incrementează versiunea și emite observația rezultatului.

Regula a produs cunoaștere; toolul a produs un efect. Observația acelui efect produce noua stare cunoscută. Separarea poate fi urmărită în trei fișiere: circuitul planului, observația semantic-goal și `world.sop`, starea efectivă a simulatorului.

Execuția normală a produs următoarele trei apeluri:

| Apel | Circuit și observație | Consecință confirmată |
|---|---|---|
| 1. `workspace.inspect` | [Plan](../../runs/workspace/01_normal/iterations/001.plan.sop), [observație](../../runs/workspace/01_normal/iterations/001.observation.sop) | `draft`, versiunea `1`, proprietar `account-7` |
| 2. `account.inspect` | [Plan](../../runs/workspace/01_normal/iterations/002.plan.sop), [observație](../../runs/workspace/01_normal/iterations/002.observation.sop) | Abonament `pro`; regula derivă eligibilitatea |
| 3. `workspace.activate` | [Plan](../../runs/workspace/01_normal/iterations/003.plan.sop), [observație](../../runs/workspace/01_normal/iterations/003.observation.sop) | `active`, versiunea `2` |

Fiecare apel are o amprentă proprie a faptelor relevante. Observația abonamentului nu schimbă informația despre resursă de care depinde `workspace.inspect`, astfel încât acea citire nu este repetată. Această evitare a repetării nu constituie o garanție generală de minimizare a numărului de apeluri.

Observația finală este exact:

```sop
@observation semantic-goal.info concept="tool-result" name="workspace_01_normal_operation_3" property="ok" agent="workspace.activate" given=$observation_fact_1
@observation_fact_1 semantic-goal.info concept="workspace" property="active" quantity=2 theme="workspace-17" possessor="account-7"
```

Faptul al doilea satisface condiția cerută de task. În [jurnalul efectiv](../../runs/workspace/01_normal/events.sop), inferența apare ca eveniment separat de `observed` și de `invoked`.

## 4. Ce înseamnă progres în această execuție

[Jurnalul de progres al cazului normal](../../runs/workspace/01_normal/progress.sop) păstrează evaluarea obligațiilor, justificarea alegerii și modificările suporturilor. El permite întrebări concrete: ce lipsea; de ce era relevant apelul; ce s-a aflat; ce obligație a devenit susținută; și ce dovadă a fost invalidată.

Acest fragment este extras din jurnalul efectiv; referințele sunt definite în documentul complet:

```sop
@inference_60 agent.inference iteration=1 rule="pro_eligibility" conclusion=$known_fact_3
@support_61 agent.support node=$inference_60 fact=$known_fact_1
@support_62 agent.support node=$inference_60 fact=$known_fact_2
```

`known_fact_1` este workspace-ul observat cu proprietarul `account-7`; `known_fact_2` este abonamentul `pro` al acelui cont; `known_fact_3` este eligibilitatea derivată. Aplicarea regulii are astfel două suporturi identificabile. În același fișier, arborele `agent.proof` arată că regula a făcut relevant apelul `account.inspect`, iar evaluarea finală leagă obligația `active` de observația produsă de activare.

Numerele `iteration` pornesc de la zero, iar numele fișierelor din `iterations/` pornesc de la `001`. Câmpul `active` al unui `agent.fact` descrie starea sa la finalul jurnalului; evaluările intermediare referă faptele istorice folosite atunci. Semantica completă a acestor fire este explicată în [documentul despre progres](../architecture/progress.md).

Numărul faptelor nu este un procent de rezolvare. După inspectarea abonamentului pot exista mai multe fapte și o eligibilitate derivată, iar scopul `active` să fie încă nesatisfăcut. Un apel de inspectare poate întoarce aceeași stare și să nu adauge informație; excluderea acelei încercări în aceeași stare permite explorarea altei continuări.

Nici numărul nodurilor din plan nu descrește obligatoriu. Regresia poate înlocui o obligație cu mai multe premise. O schimbare externă poate redeschide o obligație deja susținută. Singura condiție de succes este că obligațiile taskului sunt satisfăcute de memoria confirmată la verificarea finală.

## 5. Conflictul schimbă informația necesară

În [cazul conflictului](../../examples/workspace/04_conflict/events.sop), incidentul este:

```sop
@change workspace.incident handler="workspace.activate" occurrence=1 kind="change" resource="workspace-17" owner="account-8"
```

Incidentul schimbă proprietarul și incrementează versiunea înaintea primei activări. Nu spune motorului ce să apeleze ulterior. Activarea primește versiunea veche și raportează `conflict`, fără efectul solicitat. Observația spune că resursa are acum versiunea `2` și proprietarul `account-8`.

Acesta este [răspunsul efectiv al apelului 3](../../runs/workspace/04_conflict/iterations/003.observation.sop):

```sop
@observation semantic-goal.info concept="tool-result" name="workspace_04_conflict_operation_3" property="conflict" agent="workspace.activate" given=$observation_fact_1 given=$observation_fact_2
@observation_fact_1 semantic-goal.info concept="workspace" property="draft" quantity=2 theme="workspace-17" possessor="account-8"
@observation_fact_2 semantic-goal.info concept="problem" property="conflict" theme="workspace-17"
```

Vechea observație a resursei este înlocuită. Eligibilitatea întemeiată pe proprietarul `account-7` pierde un suport și este retrasă. Faptul că `account-7` are planul `pro` poate rămâne adevărat, însă nu mai justifică activarea acestui workspace.

Regula este reaplicată pentru noul proprietar. Trebuie obținut abonamentul lui `account-8`, apoi activarea poate fi încercată cu versiunea `2`. A doua activare produce starea `active`, versiunea `3`. Testul verifică explicit cele două versiuni transmise și inspectarea noului cont între încercări.

În [execuția înregistrată](../../runs/workspace/04_conflict/events.sop), apelul 5 inspectează `account-8`, iar apelul 6 activează folosind versiunea `2`. Apelul 4 inspectează din nou resursa: conflictul a modificat faptele relevante pentru acea citire. Rezultatul coincide cu informația primită la conflict, astfel încât nu produce fapte noi.

[Jurnalul de progres al conflictului](../../runs/workspace/04_conflict/progress.sop) păstrează explicit retragerea vechii eligibilități:

```sop
@change_101 agent.change iteration=2 kind="invalidated" fact=$known_fact_1
@change_102 agent.change iteration=2 kind="invalidated" fact=$known_fact_3
```

Primul fapt este vechea stare a workspace-ului, iar al doilea este eligibilitatea care depindea de ea. Referințele sunt definite în jurnalul complet. Aceasta este dovada retragerii unei premise intermediare, chiar dacă taskul principal rămâne același.

## 6. Răspunsul pierdut nu justifică repetarea efectului

În [cazul rezultatului incert](../../examples/workspace/05_uncertain/events.sop), activarea este aplicată, dar simulatorul întoarce `uncertain`. Identitatea operației originale rămâne în registru.

Contractul trimite executivul către `operation.status`, cu acea identitate drept argument. Toolul de verificare are propria identitate de apel; confirmarea din conținut trebuie să se refere la activarea originală. Executivul verifică și faptul `workspace active` în raport cu argumentele și precondițiile originale.

Lumea ajunge la versiunea `2`, cu un singur efect de activare. Confirmarea observată permite declararea succesului; lipsa confirmării nu ar putea fi înlocuită cu presupunerea că apelul probabil a reușit.

[Observația apelului de verificare](../../runs/workspace/05_uncertain/iterations/004.observation.sop) arată ambele identități:

```sop
@observation semantic-goal.info concept="tool-result" name="workspace_05_uncertain_operation_4" property="ok" agent="operation.status" given=$observation_fact_1 given=$observation_fact_2
@observation_fact_1 semantic-goal.info concept="operation" property="confirmed" theme="workspace_05_uncertain_operation_3"
@observation_fact_2 semantic-goal.info concept="workspace" property="active" quantity=2 theme="workspace-17" possessor="account-7"
```

Operația `4` confirmă operația `3`. [Jurnalul efectelor](../../runs/workspace/05_uncertain/actual-effects/001.sop) conține o singură activare.

## 7. Cum verifici rezultatele fără a confunda agentul cu simulatorul

Pentru fiecare caz, `report.sop` conține statusul, `events.sop` evenimentele, `progress.sop` justificările, iar `iterations/` perechile plan–observație. `beliefs.sop` este ceea ce știe agentul; `world.sop` este starea efectivă a API-ului virtual. Jurnalul `actual-effects/` verifică modificările aplicate și nu este accesibil direct planificatorului.

[Testele](../../tests/workspace.test.mjs) verifică aceste două perspective separat. Cazul `basic` trebuie să rămână `draft`, fără apel de activare. Cazul deja activ trebuie să aibă zero apeluri. O politică suplimentară care interzice activarea trebuie să păstreze zero efecte chiar dacă lumea conține un abonament `pro`.

Rezultatele generate pentru cele cinci fixture-uri sunt:

| Caz | Status observat | Apeluri | Activări aplicate | Starea finală a resursei |
|---|---|---:|---:|---|
| [Normal](../../runs/workspace/01_normal/report.sop) | `solved` | 3 | 1 | `active`, versiunea `2`, proprietar `account-7` |
| [Deja activ](../../runs/workspace/02_already_active/report.sop) | `solved` | 0 | 0 | `active`, versiunea `4`, proprietar `account-7` |
| [Abonament basic](../../runs/workspace/03_ineligible/report.sop) | `blocked` | 2 | 0 | `draft`, versiunea `1`, proprietar `account-7` |
| [Conflict de proprietar](../../runs/workspace/04_conflict/report.sop) | `solved` | 6 | 1 | `active`, versiunea `3`, proprietar `account-8` |
| [Rezultat incert](../../runs/workspace/05_uncertain/report.sop) | `solved` | 4 | 1 | `active`, versiunea `2`, proprietar `account-7` |

[Rezumatul SOP](../../runs/workspace/summary.sop) este produs de scriptul de demonstrație. Câmpul `expected` din manifest este folosit numai pentru verificare, fără să fie transmis motorului sau adaptorului.

Același mecanism se extinde la alte API-uri printr-un vocabular de stări și relații, contracte pentru operații și adaptoare care raportează rezultatele la aceeași graniță semantică. Catalogul de workspace-uri nu adaugă concepte speciale în nucleul motorului.
