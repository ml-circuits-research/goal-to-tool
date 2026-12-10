# Valori structurate: un exemplu executat integral

Exemplul [examples/structured](../../examples/structured) primește o configurație cu record imbricat, listă, enumerări și un număr zecimal. Motorul compune `settings.validate` cu `settings.apply`. Primul tool elimină modulele duplicate și le ordonează; al doilea aplică configurația rezultată într-o aplicație simulată.

Fișierele complete sunt [catalogul](../../examples/structured/catalog.sop), [cererea validă](../../examples/structured/request.sop), [cererea invalidă](../../examples/structured/request-invalid.sop) și [adaptoarele executabile](../../examples/structured/run.mjs). Testul de integrare este în [structured.test.mjs](../../tests/structured.test.mjs).

## 1. Cererea semantic-goal efectivă

```sop
@configure semantic-goal.task concept="configure" agent=assistant theme=$settings_1
@settings_1 semantic-goal.info concept="value-record" quantity=4 theme=$settings_2 theme=$settings_3 theme=$settings_4 theme=$settings_9
@settings_2 semantic-goal.info concept="value-field" property="workspace" theme="/work/project"
@settings_3 semantic-goal.info concept="value-field" property="mode" theme="safe"
@settings_4 semantic-goal.info concept="value-field" property="modules" theme=$settings_5
@settings_5 semantic-goal.info concept="value-list" quantity=3 theme=$settings_6 theme=$settings_7 theme=$settings_8
@settings_6 semantic-goal.info concept="value-item" quantity=1 theme="audit"
@settings_7 semantic-goal.info concept="value-item" quantity=2 theme="cache"
@settings_8 semantic-goal.info concept="value-item" quantity=3 theme="audit"
@settings_9 semantic-goal.info concept="value-field" property="limits" theme=$settings_10
@settings_10 semantic-goal.info concept="value-record" quantity=2 theme=$settings_11 theme=$settings_12
@settings_11 semantic-goal.info concept="value-field" property="retries" theme=2
@settings_12 semantic-goal.info concept="value-field" property="timeout" theme=$settings_13
@settings_13 semantic-goal.info concept="number" property="1.25"

```

Rădăcina cere un task `configure`, cu un singur argument semantic `theme`. Argumentul referă un record. Recordul are patru câmpuri: calea aplicației, modul de execuție, lista de module și limitele de execuție. Valoarea `1.25` folosește un fir numeric deoarece rolul `theme` nu admite direct un număr zecimal.

Nu sunt introduse tipuri noi în schema upstream. `value-record`, `value-field`, `value-list` și `value-item` sunt concepte ale unor fire obișnuite `semantic-goal.info`, cu o interpretare de protocol precisă.

## 2. Semnificația exactă a formelor

| Formă | Câmpuri specifice | Valoare |
|---|---|---|
| `value-record` | `quantity`, zero sau mai multe referințe `theme` | Record cu atâtea câmpuri |
| `value-field` | `property`, `theme` | Cheia textuală și valoarea unui câmp |
| `value-list` | `quantity`, zero sau mai multe referințe `theme` | Listă cu atâtea elemente |
| `value-item` | `quantity`, `theme` | Poziție începând cu 1 și valoarea elementului |
| `value-null` | Niciun alt rol | Null |
| `boolean` | `property="true"` sau `property="false"` | Boolean |
| `number` | `property` cu reprezentare numerică finită | Număr |
| `text` cu `quantity=0` | Niciun alt rol | Șir gol |
| `semantic-goal.attachment` | `text` | Text literal nevid |

Pentru un record, fiecare `theme` trebuie să refere un `value-field`. Cheile trebuie să fie șiruri distincte. O cheie cu spații sau șirul gol se reprezintă printr-o referință din `property` la un attachment sau la firul pentru text gol. Poziția firului în document nu schimbă cheia.

Pentru o listă, fiecare `theme` trebuie să refere un `value-item`; pozițiile trebuie să fie distincte și să acopere exact intervalul de la 1 la `quantity`. Lista goală are `quantity=0` și nu are `theme`. Lista cu un element rămâne listă. Recordul gol rămâne record. Repetarea directă a unui rol de stare nu este folosită pentru aceste cazuri.

```sop
@empty_list semantic-goal.info concept="value-list" quantity=0
@empty_record semantic-goal.info concept="value-record" quantity=0
@nothing semantic-goal.info concept="value-null"
@empty_text semantic-goal.info concept="text" quantity=0
```

Acestea sunt forme individuale; în cerere sau observație trebuie referite din valoarea pe care o descriu. Decodorul respinge numărări greșite, chei duplicate, poziții duplicate, referințe lipsă, cicluri și fire auxiliare nefolosite. Traseele de valoare nu pot conduce la taskuri sau query-uri. Există limite pentru adâncime, traversare și dimensiunea valorii expandate.

## 3. Schema configurației verifică datele

Catalogul declară tipul `Settings` ca record închis. Câmpurile sale obligatorii sunt:

| Câmp | Tip | Restricție |
|---|---|---|
| `workspace` | `path` | Șirul oferit adaptorului |
| `mode` | `ExecutionMode` | `safe` sau `fast` |
| `modules` | `Modules` | Între 1 și 6 valori dintre `search`, `cache`, `audit` |
| `limits` | `ExecutionLimits` | Record închis cu `retries` și `timeout` |
| `limits.retries` | `RetryCount` | Întreg între 0 și 3 |
| `limits.timeout` | `TimeoutSeconds` | Număr între 0.1 și 10 |

Fragmentele corespunzătoare sunt:

```sop
@retries type.spec name="RetryCount" kind="scalar" base="integer" minimum=0 maximum=3
@timeout type.spec name="TimeoutSeconds" kind="scalar" base="number" minimum=0.1 maximum=10
@limits type.spec name="ExecutionLimits" kind="record" closed=true
@limits_retries type.field of=$limits name="retries" datatype="RetryCount" required=true
@limits_timeout type.field of=$limits name="timeout" datatype="TimeoutSeconds" required=true
```

Validarea lucrează recursiv în tipul declarat. Un câmp suplimentar într-un record închis, un modul necunoscut, textul în locul unui întreg ori o limită depășită este respins. Nu există conversia automată a textului numeric.

## 4. De unde rezultă cele două apeluri

Sensul taskului este declarat prin:

```sop
@configure goal.intent concept="configure"
@configured sg.pattern concept="settings-applied" theme=?theme
@configure_want goal.want intent=$configure order=1 pattern=$configured
```

Scopul este, așadar, un fapt `settings-applied` despre configurația primită. Catalogul conține următoarele legături:

```sop
@validated sg.pattern concept="settings-validated" theme=?original property=?canonical
@validate_provide tool.provide tool=$validate pattern=$validated
@apply_need tool.need tool=$apply order=1 pattern=$validated
@applied sg.pattern concept="settings-applied" theme=?original property=?canonical
@apply_provide tool.provide tool=$apply pattern=$applied
```

`settings.apply` produce faptul dorit și cere o validare anterioară. `settings.validate` poate produce acea validare. Parametrul `input` al validatorului este configurația originală. Portul său de ieșire `settings` este configurația canonică încă necunoscută. Parametrul `settings` al celui de-al doilea tool depinde de acest port.

[Primul circuit compilat](../../examples/structured/results/plan-1.sop) conține ambele apeluri, portul viitor și dependența producător–consumator. Numai validarea este selectată. Adaptorul primește recordul și listele native, produce modulele `audit`, `cache`, apoi întoarce [prima observație](../../examples/structured/results/observation-1.sop), cu două recorduri: originalul și rezultatul canonic.

După validarea observației, faptul `settings-validated` intră în memorie. [Al doilea circuit](../../examples/structured/results/plan-2.sop) are argumentele concrete pentru aplicare. Adaptorul scrie configurația în starea simulată și întoarce [observația confirmării](../../examples/structured/results/observation-2.sop). Faptul `settings-applied` satisface scopul.

Fiecare circuit este deserializat prin `decodeSelectedCall` înaintea invocării. Prin urmare, argumentele executate provin din circuitul SOP emis. Precondițiile și cunoașterea confirmată rămân verificate de bucla agentică.

## 5. Rezultatele verificabile

Rulare:

```sh
node examples/structured/run.mjs --write
node examples/structured/run.mjs --invalid --write
node --test tests/typed-values.test.mjs tests/structured.test.mjs
```

Raportul cazului valid este:

```sop
@report agent.report execution="structured_valid" status="solved" steps=2 plans=2 observations=2 beliefRevision=2 detail=""
```

Aplicația simulată primește exact o aplicare. Lista de module are două valori, `audit` și `cache`; repetarea inițială a lui `audit` a fost eliminată. Modul rămâne `safe`, calea rămâne `/work/project`, iar limitele sunt 2 și 1.25.

Cererea invalidă schimbă numai `limits.retries` în 9. Taskul este respins cu `invalid_input` înaintea oricărui apel; nu există efect de aplicare. Testul verifică explicit numărul de invocări și lista efectelor.

[Raportul valid](../../examples/structured/results/report.sop) și [urmele sale de progres](../../examples/structured/results/progress.sop) sunt separate de [raportul intrării incorecte](../../examples/structured/results-invalid/report.sop). Regenerarea unui caz nu suprascrie rezultatele celuilalt.

## 6. De ce datele nu devin instrucțiuni

În interiorul motorului, o valoare structurată este marcată ca dată opacă. Un câmp numit `$var`, `$ref` sau `$data` dintr-un record nu devine variabilă logică, referință de circuit sau control. Testele verifică și cheia goală, cheia cu spații, `__proto__`, null, liste și recorduri goale, liste cu un element și structuri imbricate.

Unificatorul poate lega o variabilă la un record întreg și poate compara două valori structurate. Nu interpretează conținutul recordului ca pattern logic. Dacă un tool ulterior cere un câmp interior, catalogul trebuie să declare un adaptor de proiecție sau să producă acel câmp și ca fapt distinct. Astfel, structura datelor, operațiile efective și cunoașterea utilizată la planificare au semantici explicite.
