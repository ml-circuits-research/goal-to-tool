# Schemele normative ale implementării v8

V8 păstrează schema upstream și cele 28 de profile generate. `dialogue.pending` adaugă opțional `inputPath` pentru clarificarea unui câmp de argument; detaliile și restaurarea sunt în [protocolul dialogului](../dialogue/protocol.md). Registrul de durate include aliasurile exacte publicate în `control.unit`.

## Profilurile cognitive și de învățare introduse în v7

| Profil | Conținut |
|---|---|
| [default-tools.sop](../../schemas/default-tools.sop) | Manifestul celor 100 de capabilități, dependențe și verificări |
| [conversation-workspace.sop](../../schemas/conversation-workspace.sop) | Snapshotul workspaceului cu fapte, taskuri, întrebări și operații |
| [thinking-session.sop](../../schemas/thinking-session.sop) | Sesiune, joburi reluabile, răspuns exterior și progres |
| [intuition-model.sop](../../schemas/intuition-model.sop) | Model, caracteristici, straturi și ponderi |
| [intuition-data.sop](../../schemas/intuition-data.sop) | Surse, probleme, candidați, etichete |
| [intuition-collection.sop](../../schemas/intuition-collection.sop) | Colecții, splituri de grup, promovări și activări |
| [intuition-feedback.sop](../../schemas/intuition-feedback.sop) | Jurnalul idempotent al comenzilor de feedback |
| [intuition-evaluation.sop](../../schemas/intuition-evaluation.sop) | Fit, metrici, latențe, demonstrații și verificări negative |

Câmpurile sunt definite de modulele sursă și regenerate automat. Verificatoarele aplică separat invariabile precum identitatea problemei, matricea de ponderi, grupurile distincte și suportul unei dovezi. Schema de transport acceptată nu este, singură, o certificare semantică.

## Profilurile conversaționale și de legare din v6

| Profil SOP | Rol | Documentație |
|---|---|---|
| [bindings.sop](../../schemas/bindings.sop) | Descrierea interfeței concrete și proiectarea rezultatelor ordinare în fapte | [Bindinguri](../tools/bindings.md) |
| [interpretation.sop](../../schemas/interpretation.sop) | Aliasuri declarate, surse de argumente, etichete CNL și durata memoriei | [Dialog](../dialogue/README.md) |
| [interpretation-reports.sop](../../schemas/interpretation-reports.sop) | Circuite candidate, editări, probe și motive | [Dialog](../dialogue/README.md) |
| [dialogue.sop](../../schemas/dialogue.sop) | Sesiune, ture, context, observații, întrebări și reluare | [Dialog](../dialogue/README.md) |
| [diagnostics.sop](../../schemas/diagnostics.sop) | Rezultate confirmate, goluri de planificare și CNL explicativ | [Diagnostice](../dialogue/diagnostics.md) |

`query.role` proiectează acum consecvent rolurile semantic-goal ale query-urilor **și ale informațiilor de context** în câmpurile nominale ale aceluiași concept. Două roluri care s-ar proiecta în același câmp cu valori diferite produc o eroare. Faptele `kb.fact` sunt deja nominale și nu sunt proiectate a doua oară.

Marcajele au semnificație lexicală: `location=asked` cere o valoare, iar `name="asked"` caută numele literal respectiv. Slotul `property` din upstream nu admite un atom `asked`; pentru extragerea unui astfel de câmp folosește un `query.binding` sau o proiecție de la un rol care admite atomul. Serializerul de rescrieri primește textul original pentru a păstra distincția.

Numele porturilor canonice `__proto__`, `prototype` și `constructor` sunt respinse explicit. Un API extern poate avea astfel de câmpuri de date; bindingul le poate mapa la un port canonic obișnuit, prin acces la proprietăți proprii. Această restricție de identificatori nu limitează tipurile nominale la cheile originale ale API-ului.

Acest document descrie formatul efectiv acceptat de implementare. [Exemplul cu valori structurate](../guides/structured-values.md) îl urmărește de la cerere până la două apeluri executate. [Ghidul autorului de tooluri](../guides/tool-authoring.md) explică alegerea semanticii.

## 1. Versiuni și niveluri distincte

| Fișier | Versiune | Sursa normativă |
|---|---|---|
| [tools.sop](../../schemas/tools.sop) | Profil v6 | `catalogSchemas`, `loadCatalog`, `types.mjs`, `knowledge.mjs`, `policy.mjs`, `transitions.mjs`, `search.mjs` |
| [runtime.sop](../../schemas/runtime.sop) | Profil v6 | `runtimeSchemas` și `decodeSelectedCall` din `calls.mjs` |
| [simulation.sop](../../schemas/simulation.sop) | Profil v6 | `fixtureSchemas`, `caseSchemas`, `createSimulation` |
| [workspace-simulation.sop](../../schemas/workspace-simulation.sop) | Profil v6 | Schemele și simulatorul domeniului API |
| [runs.sop](../../schemas/runs.sop) | Profil v6 | `runSchemas` din `reporting.mjs` |
| [progress.sop](../../schemas/progress.sop) | Profil v6 | `progressSchemas`, `makeProgressText`, `validateProgress` |
| [checkpoint.sop](../../schemas/checkpoint.sop) | Profil v6 | `checkpointSchemas`, `encodeCheckpoint`, `decodeCheckpoint` |
| [store.sop](../../schemas/store.sop) | Profil v6 | `storeSchemas`, `encodeStorePacket`, `decodeStorePacket` |
| [deployment-simulation.sop](../../schemas/deployment-simulation.sop) | Profil v6 | Modelele fixturelor și cazurilor de planificare globală |
| [knowledge-simulation.sop](../../schemas/knowledge-simulation.sop) | Profil v6 | Incidentele și cazurile sursei paginate |
| [controls.sop](../../schemas/controls.sop) | Profil v6 | `controlSchemas` și registrul generat din `controlDefinitions` |
| [native.sop](../../schemas/native.sop) | Profil v6 | Fapte nominale și protocol de observații |
| [knowledge-package.sop](../../schemas/knowledge-package.sop) | Profil v6 | `packageSchemas`, mapări CSV/SOP și verificări declarative |
| [knowledge-reports.sop](../../schemas/knowledge-reports.sop) | Profil v6 | `knowledgeReportSchemas`, rapoarte de validare/import/query |
| [knowledge-demo.sop](../../schemas/knowledge-demo.sop) | Profil v6 | `knowledgeDemoSchemas`, cazuri și invariante ale demonstrațiilor |
| [semantic-goal.sop](../../schemas/semantic-goal.sop) | Modul upstream 1, 20 de tipuri | Commit `e6fd8303b95fc46b3f527d2d03f7fa4c4ecc3b94`, fixat în `SEMANTIC_GOAL_UPSTREAM` |

Schema upstream nu este modificată. Versiunea 2 a introdus literale structurate, variabile locale și verificarea porturilor. Versiunea 3 adaugă modele ale efectelor, capacități de căutare exhaustivă, preferințe operaționale, checkpointuri și transportul depozitului extern. Nu există negociere automată între versiuni.

`node scripts/build-schemas.mjs` regenerează 27 profile proprii. `node scripts/build-control-options.mjs` generează al douăzeci și optulea profil, `controls.sop`, și registrul [control-options.sop](../../catalog/control-options.sop). Schema upstream rămâne neschimbată. Semantica înregistrărilor de progres și a referințelor către dovezi este descrisă în [ghidul progresului](../architecture/progress.md).

| Nivel | Ce conține |
|---|---|
| Schema | Fire `schema` și `slot` care declară câmpurile unui tip |
| Catalogul | Instanțe `tool.spec`, `tool.param`, `fact.spec`, `sg.pattern`, reguli și politici |
| Circuitul semantic | Cererea utilizatorului, contextul și observațiile toolurilor |
| Circuitul executabil | Apeluri `agent.call`, argumente, porturi viitoare și dependențe |

De exemplu, acesta este un fragment din schema unui tip, nu un tool:

```sop
@tools_schema_tool_spec schema name="tool.spec" closed=true
@tools_schema_tool_spec_name slot schema=$tools_schema_tool_spec name="name" kind="string" required=true order=1
```

Schemele generate reproduc exact structura exportată. Enumerările, referințele valide, unicitatea, tiparea și legarea variabilelor sunt verificate suplimentar de încărcător. Textul `description` ajută cititorul; motorul nu deduce efecte din el.

## 2. Tipurile datelor

Tipurile primitive sunt `string`, `text`, `path`, `integer`, `number`, `boolean` și `null`. Primele trei admit șiruri; `path` identifică intenția portului, iar adaptorul verifică accesul și forma căii. `integer` admite întregi reprezentabili exact; `number` admite numere finite. Nu există conversii implicite între text și număr.

| Fir | Câmpuri obligatorii | Câmpuri opționale |
|---|---|---|
| `type.spec` | `name`, `kind` | `base`, `item`, `closed`, `minimum`, `maximum`, `description`, conform felului |
| `type.enum` | `of`, `value` | — |
| `type.field` | `of`, `name`, `datatype`, `required` | `description` |
| `type.option` | `of`, `datatype` | — |

`kind="scalar"` cere `base`; poate restrânge un tip scalar prin enumerare sau interval numeric. `kind="list"` cere `item`; limitele reprezintă lungimea listei. `kind="record"` declară câmpuri; `closed` este implicit adevărat. `kind="union"` cere alternative distincte. Numele nu pot redefini primitivele. Definițiile necunoscute sau recursive sunt respinse.

```sop
@limit type.spec name="LineLimit" kind="scalar" base="integer" minimum=1 maximum=1000
@mode type.spec name="WriteMode" kind="scalar" base="string"
@replace type.enum of=$mode value="replace"
@append type.enum of=$mode value="append"
@paths type.spec name="Paths" kind="list" item="path" minimum=0 maximum=100
@options type.spec name="ReadOptions" kind="record" closed=true
@options_paths type.field of=$options name="paths" datatype="Paths" required=true
@options_limit type.field of=$options name="limit" datatype="LineLimit" required=true
@maybe type.spec name="OptionalOptions" kind="union"
@maybe_record type.option of=$maybe datatype="ReadOptions"
@maybe_null type.option of=$maybe datatype="null"
```

Aceste nume se folosesc identic în `tool.param`, `tool.output`, `tool.local` și `fact.slot`. Tipurile verifică o valoare întreagă. Nu extrag automat câmpuri dintr-un record și nu execută predicatul unui program exterior.

## 3. Fapte și patternuri

```sop
@content fact.spec concept="content" mode="state"
@content_path fact.slot fact=$content role="theme" datatype="path" required=true
@content_text fact.slot fact=$content role="property" datatype="text" required=true
@content_version fact.slot fact=$content role="quantity" datatype="integer" required=true
@content_key fact.key fact=$content role="theme" order=1
@content_selector sg.pattern concept="content" theme=?path
```

`fact.spec` cere `concept` și `mode`; descrierea este opțională. `fact.slot` cere `fact`, `role`, `datatype`, `required`; poate avea descriere. `fact.key` cere `fact`, `role`, `order`. Schema faptului este închisă. Cheile și câmpurile obligatorii trebuie prezente în faptele efective. Un fapt `state` trebuie să declare cel puțin o cheie.

| Mod | Comportament |
|---|---|
| `state` | Înlocuiește valoarea activă cu aceeași identitate. |
| `derived` | Păstrează suportul justificării; invalidarea premiselor retrage concluzia dependentă. |
| `receipt` | Păstrează evidență istorică fără înlocuire automată pe cheie. |

Un `sg.pattern` este parțial: selectorul de mai sus nu trebuie să inventeze textul sau versiunea fișierului. Rolurile literale sunt verificate după schema faptului. Variabilele se scriu `?nume`. Polaritatea implicită este pozitivă; negația explicită nu satisface un pattern pozitiv.

În profilul curent, un slot are o valoare. O listă este reprezentată printr-un fir de valoare referit. Repetarea directă a aceluiași rol într-un fapt de stare este respinsă. Repetițiile `given` și `depends` își păstrează sensul de legături între fire; nu sunt containere de date.

## 4. Contractul unui tool

| Fir | Câmpuri obligatorii | Câmpuri opționale |
|---|---|---|
| `tool.spec` | `name`, `handler`, `kind`, `cost`, `retries`, `idempotent` | `executable`, `description` |
| `tool.param` | `tool`, `name`, `variable`, `datatype`, `required` | `default`, `description` |
| `tool.output` | `tool`, `name`, `variable`, `datatype` | `scope`, `description` |
| `tool.local` | `tool`, `variable`, `datatype` | `description` |
| `tool.need` | `tool`, `order`, `pattern` | — |
| `tool.provide` | `tool`, `pattern` | — |
| `tool.argv` | `tool`, `order`, `value` | — |

`kind` este `pure`, `read` sau `write`. `handler` numește un adaptor înregistrat. Costul este finit și nenegativ. Limita de retry este întreagă și nenegativă.

Parametrii sunt valori pe care apelantul trebuie să le determine. Ieșirile sunt valori aflate prin observație. Localele sunt variabile legate din precondiții confirmate. Exemplul următor arată numai interfața și legarea precondiției:

```sop
@copy tool.spec name="fs.copy" handler="fs.copy" kind="write" cost=1 retries=0 idempotent=true
@source tool.param tool=$copy name="source" variable=?source datatype="path" required=true
@body tool.local tool=$copy variable=?body datatype="text"
@version tool.local tool=$copy variable=?version datatype="integer"
@source_content sg.pattern concept="content" property=?body quantity=?version theme=?source
@copy_need tool.need tool=$copy order=1 pattern=$source_content
```

Un tool complet declară și rezultatele și observațiile sale; [catalogul concret](../../catalog/tools.sop) conține contractele executate.

Fiecare variabilă din precondiții trebuie declarată ca parametru sau locală. O variabilă de ieșire nu poate apărea în precondiții. Un parametru opțional folosit în semantica toolului ori în `argv` trebuie să aibă valoare implicită explicită. Astfel, omiterea unui argument nu transformă o invalidare într-un selector liber. Ieșirile trebuie să aibă o legare declarată într-o observație.

Tipurile unei variabile sunt verificate la utilizare. Verificarea ține cont de alternativele rezultatelor și de domeniul de legare al ieșirilor:

- `scope="call"`, implicit: aceeași variabilă de ieșire are o singură valoare coerentă în observația unui apel.
- `scope="row"`: valoarea poate diferi între faptele observate. `fs.find` poate întoarce mai multe căi, fiecare în propriul fapt.

`tool.provide` este o promisiune folosită la alegerea toolului. Memoria nu o consideră adevărată înaintea observației.

## 5. Rezultate, invalidări și reconciliere

| Fir | Câmpuri |
|---|---|
| `tool.outcome` | `tool`, `name`, `action`, `applied`; opțional `description` |
| `tool.observe` | `outcome`, `pattern`, `required` |
| `tool.invalidate` | `outcome`, `pattern` |
| `tool.reconcile` | `tool`, `using`, `port`; opțional `receipt` |

Acțiunile sunt `continue`, `retry`, `disable`, `reconcile`, `stop`. Starea efectului este `none`, `yes` sau `unknown`. Retry automat cere `none`; un efect necunoscut cere reconciliere sau oprire. `idempotent=true` nu constituie dovada unui rezultat.

Fiecare fapt primit trebuie să respecte schema sa și un selector permis al rezultatului. Fiecare selector obligatoriu trebuie satisfăcut. Legările cu domeniu `call` trebuie să fie simultan coerente. Observația este validată înaintea modificării memoriei. Selectoarele de invalidare trebuie determinate înaintea invocării; în acest profil variabilele lor provin din parametrii apelului.

```sop
@confirmed sg.pattern concept="operation" theme=?operation property="confirmed"
@write_reconcile tool.reconcile tool=$fs_write using=$operation_status port="operation" receipt=$confirmed
```

Acesta este un fragment cu identificatorii catalogului concret. Selectorul `receipt` folosește numai intrările reconcilerului. Identitatea operației originale trebuie confirmată. Restul faptelor recuperate trebuie să respecte rezultatul de succes original; se aplică și invalidările originale. Fără `receipt`, toate faptele recuperate aparțin rezultatului original.

Un selector de observație poate avea concept și polaritate variabile, pentru un reconciler care citește efecte de mai multe feluri. Faptele rămân limitate la schemele înregistrate. Conceptele variabile nu sunt admise în precondiții sau promisiuni.

## 6. Scopuri, query-uri, reguli și politici

`goal.intent` cere `concept`; descrierea este opțională. Firele `goal.want` cer `intent`, `order`, `pattern`. Variabilele scopului numesc rolurile taskului: `?theme` primește valoarea rolului `theme`. `query.binding` cere `concept` și `role`, declarând valoarea extrasă când query-ul nu are un singur rol `asked` explicit.

| Fir de regulă | Câmpuri |
|---|---|
| `rule.spec` | `name`; opțional `description` |
| `rule.when` | `rule`, `order`, `pattern` |
| `rule.then` | `rule`, `pattern` |
| `rule.guard` | `rule`, `order`, `operator`, `left`, `right` |

Regulile au corp nevid și o singură concluzie completă de tip `derived`. Toate variabilele concluziei și ale condițiilor trebuie legate din corp. Operatorii condițiilor sunt `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `member`. Condițiile verifică valori; nu introduc variabile noi. Comparațiile numerice nu convertesc textul. Un operator `member` poate verifica o listă legată dintr-un fapt structurat.

| Fir de politică | Câmpuri |
|---|---|
| `policy.scope` | `purpose`, `kind`, `allowed`; opțional `description` |
| `policy.forbid` | `tool`; opțional `when`, `purpose`, `description` |
| `policy.penalty` | `tool`, `amount`; opțional `when`, `purpose`, `description` |

`purpose` este `query` sau `task`; pentru reguli asupra unui tool poate fi și `any`. `when` referă un pattern aplicat faptelor confirmate. Variabilele sale provin din intrări obligatorii sau cu valoare implicită. Penalizarea este finită și nenegativă. Politica implicită nu permite tooluri `write` pentru simpla rezolvare a unui query; un catalog poate declara explicit altă politică.

## 7. Valorile și granița semantic-goal

Observația are rădăcină `semantic-goal.info concept="tool-result"`, cu `name` egal cu identitatea operației, `agent` egal cu numele toolului și `property` egal cu rezultatul declarat. Faptele sunt legate prin `given`.

Șirurile lungi folosesc attachmenturi. Șirul gol, numerele, Boolean, null, listele și recordurile au forme explicite descrise în [structured-values.md](../guides/structured-values.md). Toate sunt fire valide după schema upstream. Un record are câmpuri `value-field`; o listă are elemente `value-item` cu poziții explicite. Numărul de elemente, unicitatea și referințele sunt verificate.

Faptele normalizate păstrează listele și recordurile ca valori întregi, opace pentru unificator. Chei precum `$var` rămân date. Nu există reinterpretarea textului attachmenturilor ca program. Firele auxiliare ale valorilor nu devin fapte de cunoaștere.

Numele de concept rezervate protocolului sunt `tool-result`, `evidence`, `search-page`, `value-record`, `value-list`, `value-field`, `value-item`, `value-null`, `number`, `boolean` și `text`. Un catalog nu le poate declara drept concepte de domeniu prin `fact.spec`; încărcătorul respinge această suprapunere.

Un tip declarat nu lărgește sintaxa rolului semantic-goal. `quantity`, de exemplu, rămâne întreg; un rezultat zecimal poate folosi `property` referind un fir numeric. Observațiile acceptă `info` și `attachment`; nu acceptă taskuri sau query-uri injectate.

## 8. Circuitul executabil și simulatorul

| Tip runtime | Conținut |
|---|---|
| `agent.plan` | `execution`, `revision`, `beliefRevision`, `complete`, `cost`, `reason` |
| `agent.call` | `plan`, `tool`, `contract`, `ready`, `selected`; opțional `operation`, `executable` |
| `agent.argument` | `call`, `name`, `value` |
| `agent.output` | `call`, `name`, `datatype` |
| `agent.dependency` | `before`, `after` |
| `agent.argv` | `call`, `order`, `value` |
| `agent.event` | `order`, `kind`, `iteration`, plus detalii opționale |
| `agent.report` | `execution`, `status`, `steps`, `plans`, `observations`, `beliefRevision`, `detail` |

`decodeSelectedCall` citește circuitul efectiv, verifică identitatea contractului, porturile, tipurile, referințele și dependențele, apoi reconstruiește apelul selectat. Există exact un apel selectat, pregătit și cu argumente determinate. Valorile structurate pot referi fire semantic-goal; ieșirile viitoare referă `agent.output`. O astfel de ieșire cere o dependență de producător și nu poate fi consumată încă de apelul selectat. Ciclurile sunt respinse.

Comenzile folosesc `executable` și tokenuri `argv` separate. Tokenurile efective trebuie să coincidă cu șablonul instanțiat din contract. O listă sau un record nu este convertit implicit într-un argument shell. Adaptorul primește valori native; verificarea precondițiilor rămâne responsabilitatea buclei `runAgent`.

`agent.plan.complete` raportează indicatorul planificatorului: în regresie, absența trunchierii explorării; în planificarea globală, existența unui plan finit pentru conjuncția modelată. Un plan global găsit nu afirmă că toate alternativele au fost enumerate. Acest câmp nu dovedește exhaustivitatea unei surse și nici finalizarea taskului. Finalizarea se exprimă prin `agent.report status="solved"`, după confirmarea scopului prin observații.

Simulatorul declară `simulation.directory(path)`, `simulation.file(path,text,version)`, `simulation.event(handler,occurrence,kind)` și `simulation.case(title,folder,maxSteps,expected)`. Evenimentele pot adăuga `path`, `text`, `outcome`. Sunt implementate `fail`, `change`, `uncertain`, `lost`, `invalid`. Fișierele cer director părinte existent și versiune întreagă pozitivă. Datele simulatorului nu sunt automat cunoaștere a planificatorului.

## 9. Modele ale efectelor pentru planificarea globală

| Fir | Câmpuri obligatorii | Câmpuri opționale |
|---|---|---|
| `tool.transition` | `tool`, `outcome`, `complete` | `description` |
| `tool.effect` | `transition`, `action`, `pattern` | — |

`complete` trebuie să fie adevărat. Un model numește un rezultat declarat cu `action="continue"` și efect cunoscut. În profilul curent există cel mult un model per tool; acesta descrie ramura optimistă folosită de căutare. Alternativele execuției sunt tratate prin observație și replanificare.

`action` al efectului este `add` sau `delete`. O adăugare conține un fapt complet de tip `state`; o ștergere poate fi un selector. Variabilele provin din parametri și precondiții, nu din ieșiri viitoare. Efectele trebuie să acopere observațiile de stare și invalidările rezultatului modelat. [Ghidul planificării globale](../architecture/global-planning.md) descrie semantica și testele.

## 10. Capacități de căutare și dovezi de acoperire

| Fir | Câmpuri obligatorii | Câmpuri opționale |
|---|---|---|
| `tool.search` | `tool`, `pattern`, `source` | `cursor`, `pageSize`, `description` |

Toolul trebuie să fie `read` sau `pure`. `pattern` fixează domeniul logic al căutării folosind intrările toolului. `source` este o identitate stabilă a sursei. `cursor` și `pageSize` numesc porturi opționale cu valori implicite; cursorul este șir, iar dimensiunea este întreg pozitiv. Aceste porturi nu pot schimba domeniul logic al căutării.

Un răspuns de căutare folosește un fir `semantic-goal.info concept="search-page"`, legat de rădăcina `tool-result`. Rolurile sunt: `source` pentru sursă, `name` pentru snapshot, `theme` pentru selectorul codificat ca valoare-record, `topic` pentru conceptul căutat, `location` pentru cursorul primit, `destination` pentru cursorul următor, `property="partial"` sau `"complete"`, `quantity` pentru numărul rezultatelor și opțional `time` pentru timpul dovezii. O pagină completă nu are cursor următor.

Pagina este verificată față de apel: sursa, selectorul, cursorul și numărul faptelor trebuie să coincidă. Controlerul validează traversarea de la început și snapshotul comun. Acești purtători de protocol sunt excluși din faptele de domeniu; ei nu devin automat obiecte pe care regulile utilizatorului să le interpreteze.

## 11. Preferințe și metadata dovezilor

Preferințele păstrează tipul upstream `semantic-goal.preference`. `concept` identifică mecanismul, `property` identifică opțiunea, iar `quantity` sau `theme` păstrează valoarea. `topic` poate delimita o preferință la un concept, un query sau un tool. [Ghidul complet](../guides/preferences.md) enumeră fiecare opțiune executată, tipul, valoarea implicită și precedența. Lista normativă este `controlDefinitions` din `controls.mjs`; un concept/proprietate necunoscut este respins.

Registrul SOP folosește `control.option(concept, property, kind, scope, default?, minimum?)`, `control.choice(option, value)` și `control.unit(option, name, factor)`. El descrie cele 46 de opțiuni implementate; nu este o nouă sintaxă a cererii. Cererea continuă să folosească `semantic-goal.preference`.

Un fapt de context poate avea un fir auxiliar `semantic-goal.info concept="evidence"`, cu `theme` referind faptul, `time` exprimând momentul observării și `source` numind originea. Timpul trebuie să fie ISO cu fus orar. Metadata nu modifică schema faptului de domeniu și nu este confundată cu rolul său temporal.

În circuitul de progres, `agent.evidence(fact, revision, iteration, source, observedAt?)` păstrează metadatele istorice ale confirmării. Timpul intern este exprimat în milisecunde Unix. `agent.fact` include metadatele finale, iar `agent.change` distinge `confirmed`, `invalidated` și `reobserved`.

## 12. Checkpointuri și transportul depozitului extern

`checkpoint.snapshot`, `checkpoint.value`, `checkpoint.field` și `checkpoint.item` descriu snapshotul executivului ca graf de valori SOP. Metadatele rădăcinii identifică execuția, generația, intrarea și checksumul. Codec-ul validează forma și referințele înaintea restaurării; jurnalul verifică generația așteptată înaintea înlocuirii. [Documentația persistenței](../architecture/persistence.md) descrie exact granițele salvării și reluării.

Protocolul magazinului folosește `store.packet`, împreună cu valori SOP. Operațiile sunt `query`, `import` și `info`. Parametrii și răspunsurile includ selectorul, paginarea, snapshotul și metadatele dovezilor. [Documentația stocării](../architecture/storage.md) descrie indexurile, SQLite și clientul comun Node/browser. Nu există o reprezentare JSON paralelă a acestor mesaje.

## 13. Limitele precise ale profilului

Tipurile sunt finite și nerecursive. Unificarea recordurilor și listelor compară valoarea întreagă; proiecția unui câmp cere un tool declarat sau fapte separate. Un pattern din catalog poate lega valoarea structurată prin variabilă; constantele structurate și valorile implicite structurate nu au încă sintaxă de catalog. Parametrii scalari pot avea valori implicite.

Aceste restricții sunt verificabile și localizate în contracte. Extinderea unui catalog cu un nou concept sau adaptor nu cere o ramură nouă în motor pentru numele acelui concept sau tool.

## Profil nominal v4

[Schema native.sop](../../schemas/native.sop) declară `kb.fact`, `kb.observation`, `kb.evidence`, `kb.page`. `kb.pattern` și `query.role` apar în [tools.sop](../../schemas/tools.sop). Câmpurile nominale sunt verificate față de `fact.spec`, `fact.slot`, `fact.key` din catalog, nu acceptate arbitrar. Vezi [ghidul de domeniu](../guides/native-domain.md).

## Extensiile de autorare din v5

[Schema pachetelor](../knowledge/package-schema.md) explică toate câmpurile `knowledge.*`, tipurile, mapările și condițiile semantice suplimentare. [Procedura](../knowledge/workflow.md) arată când trebuie adăugate fapte, reguli, interpretări de scop sau contracte de tool. Pachetul de date nu devine un circuit executabil: numai catalogul și motorul interpretează relațiile operaționale declarate. Comentariile schemelor identifică distribuția v6; formatul intern al checkpointului rămâne 3, iar schema semantic-goal upstream este neschimbată.
