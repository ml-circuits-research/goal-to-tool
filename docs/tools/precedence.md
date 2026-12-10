# Probă independentă: un algoritm de precedență și un răspuns CNL

Acest exemplu a fost autorat separat de implementarea bindingurilor, pornind de la două funcții JavaScript obișnuite și de la comportamentul lor documentat. Funcțiile nu cunosc SOP, planificatorul sau bucla agentică. Pentru integrare au fost adăugate numai contractul, bindingurile, cererile și testele. Nu a fost adăugată o ramură pentru grafuri în motor.

Exemplul răspunde unei cereri concrete: „produce o ordine a taskurilor care respectă toate precedențele date și exprimă ordinea în engleză controlată”. Calculul efectiv folosește algoritmul lui Kahn în [codul sursă](../../examples/precedence/precedence-tools.mjs); alegerea și legarea celor două tooluri folosesc motorul generic.

## Fișierele și cele trei niveluri

| Nivel | Fișier | Rol |
|---|---|---|
| Codul existent | [precedence-tools.mjs](../../examples/precedence/precedence-tools.mjs) | `analyzePrecedence` calculează; `renderPrecedence` produce text. |
| Semantica declarată | [catalog.sop](../../examples/precedence/catalog.sop) | Tipuri, identitatea faptelor, condiția de satisfacere, premise, rezultate și erori. |
| Legătura către interfața reală | [bindings.sop](../../examples/precedence/bindings.sop) | Parametri poziționali, selectori pentru răspuns și proiecția câmpurilor returnate. |
| Apeluri compilate | [primul plan](../../runs/precedence/linear-plan-1.sop) și [al doilea plan](../../runs/precedence/linear-plan-2.sop) | Date generate pentru această cerere; conțin porturi, dependențe și identitățile operațiilor. |
| Verificare reproductibilă | [precedence-demo.mjs](../../scripts/precedence-demo.mjs), [teste](../../tests/v6-precedence.test.mjs) | Șase execuții complete și verificări ale algoritmului. |

## 1. Ce a fost citit în cod și ce semantică rezultă

`analyzePrecedence(graph)` primește un record cu `nodes`, lista numelor de taskuri, și `edges`, o listă de recorduri cu `before` și `after`. O muchie înseamnă că primul task trebuie să apară înaintea celui de-al doilea. Numele trebuie să fie unice și nevidate; ambele extremități trebuie să existe în `nodes`. Graful nu este modificat și funcția nu produce I/O. Contractul limitează inputul la 64 de noduri și 256 de muchii; limita aparține acestui exemplu, nu algoritmului generic de planificare.

Funcția elimină repetat taskurile cu grad de intrare zero. Când sunt mai multe, alege primul nume în ordinea lexicografică JavaScript. Muchiile duplicate nu schimbă sensul. Dacă a eliminat toate nodurile, returnează `status` egal cu `ok` și lista `order`. Dacă rămân noduri, returnează `status` egal cu `cycle` și lista `remaining`. Aceasta conține nodurile neeliminate, inclusiv eventualele taskuri blocate în aval de un ciclu; nu este declarată drept ciclu minim.

Un endpoint necunoscut sau nume duplicate produc o excepție cu proprietatea proprie `code` egală cu `INVALID_GRAPH` și un mesaj. Această eroare este clasificată explicit. Alte excepții rămân erori de transport/implementare.

`renderPrecedence(order)` primește numai lista confirmată a taskurilor și returnează text de forma `Perform "build", then "test", then "ship".`. Lista vidă produce `There are no tasks.`. Funcția nu execută taskurile numite. Ambele tooluri sunt `pure`, idempotente și fără retry.

Deciziile de modelare sunt astfel verificabile:

| Comportament din cod | Cunoaștere autorată |
|---|---|
| Graful este input imutabil | Portul `graph` are tipul `PrecedenceGraph`; valoarea întreagă identifică rezultatul calculului. |
| Ordinea se cunoaște după calcul | `order` este `tool.output`, nu un parametru ghicit de planificator. |
| Rendererul necesită o ordine | Premisa este faptul `precedence-order` pentru același graf. |
| `status="cycle"` nu oferă ordine | Outcome-ul `cycle` oprește ramura și emite numai `precedence-cycle`. |
| Codul `INVALID_GRAPH` identifică o eroare fără efect | Bindingul de excepție selectează exact acel cod și emite `precedence-invalid`. |
| Raportul trebuie legat de graful cerut | `precedence-report.graph` păstrează inputul, chiar dacă funcția de text primește doar lista ordonată. |

## 2. Cererea exactă în semantic-goal

Pentru exemplul liniar, inputul este [acest circuit complet](../../runs/precedence/linear-request.sop):

```sop
@task semantic-goal.task concept="order-precedence" agent=assistant theme=$graph_value_1
@graph_value_1 semantic-goal.info concept="value-record" quantity=2 theme=$graph_value_2 theme=$graph_value_7
@graph_value_2 semantic-goal.info concept="value-field" property="nodes" theme=$graph_value_3
@graph_value_3 semantic-goal.info concept="value-list" quantity=3 theme=$graph_value_4 theme=$graph_value_5 theme=$graph_value_6
@graph_value_4 semantic-goal.info concept="value-item" quantity=1 theme="ship"
@graph_value_5 semantic-goal.info concept="value-item" quantity=2 theme="build"
@graph_value_6 semantic-goal.info concept="value-item" quantity=3 theme="test"
@graph_value_7 semantic-goal.info concept="value-field" property="edges" theme=$graph_value_8
@graph_value_8 semantic-goal.info concept="value-list" quantity=2 theme=$graph_value_9 theme=$graph_value_13
@graph_value_9 semantic-goal.info concept="value-item" quantity=1 theme=$graph_value_10
@graph_value_10 semantic-goal.info concept="value-record" quantity=2 theme=$graph_value_11 theme=$graph_value_12
@graph_value_11 semantic-goal.info concept="value-field" property="before" theme="build"
@graph_value_12 semantic-goal.info concept="value-field" property="after" theme="test"
@graph_value_13 semantic-goal.info concept="value-item" quantity=2 theme=$graph_value_14
@graph_value_14 semantic-goal.info concept="value-record" quantity=2 theme=$graph_value_15 theme=$graph_value_16
@graph_value_15 semantic-goal.info concept="value-field" property="before" theme="test"
@graph_value_16 semantic-goal.info concept="value-field" property="after" theme="ship"
```

Ordinea listei `nodes` este intenționat diferită de ordinea soluției. Schema upstream `semantic-goal` rămâne aceeași; recordurile și listele sunt transportate prin carrier-ele deja documentate în [valori structurate](../guides/structured-values.md).

## 3. Cum se obține compunerea

Condiția de satisfacere din catalog este:

```sop
@intent goal.intent concept="order-precedence" description="Produce an English CNL ordering that respects all supplied precedence edges."
@want goal.want intent=$intent order=1 pattern=$wanted
@wanted kb.pattern concept="precedence-report" graph=?theme
```

Faptul dorit poate fi produs de `precedence.render`. Acest tool cere `precedence-order` pentru același `graph`. `precedence.analyze` declară că poate produce acel fapt. Unificarea lui `?graph` propagă valoarea cererii; unificarea lui `?order` leagă outputul algoritmului de inputul rendererului. Aceasta este întreaga legătură dintre tooluri. Numele funcțiilor și textul descrierilor nu sunt interpretate ca instrucțiuni de execuție.

Bindingul primului tool, în [fișierul complet](../../examples/precedence/bindings.sop), include:

```sop
@analyze binding.spec tool="precedence.analyze" target="analyzePrecedence" transport="function" result="project"
@analyze_arg binding.arg binding=$analyze order=1 source="argument" name="graph"
@ordered binding.outcome binding=$analyze name="ordered" source="return" path="/status" equals="ok"
@order binding.fact outcome=$ordered concept="precedence-order"
@order_graph binding.field fact=$order role="graph" source="argument" name="graph"
@order_value binding.field fact=$order role="order" source="result" path="/order"
```

`/status` și `/order` sunt căi de proprietăți proprii în valoarea returnată de funcție. Nu sunt expresii executabile. Funcția este înregistrată de host prin `loadNodeFunctions`, cu un fișier local și un export explicit. Nu există un wrapper particular care să genereze observația: proiecția de mai sus folosește `createBoundInvoker`.

În [primul circuit de apel](../../runs/precedence/linear-plan-1.sop), fragmentul care leagă porturile este:

```sop
@p0_call_1 agent.call plan=$plan_0 tool="precedence.analyze" contract="analyze" ready=true selected=true operation="precedence_linear_operation_1"
@p0_call_1_output_order agent.output call=$p0_call_1 name="order" datatype="TaskNames"
@p0_call_2 agent.call plan=$plan_0 tool="precedence.render" contract="render" ready=false selected=false
@p0_call_2_arg_order agent.argument call=$p0_call_2 name="order" value=$p0_call_1_output_order
@p0_call_2_depends_0 agent.dependency before=$p0_call_1 after=$p0_call_2
```

Acesta este un extras: fișierul complet conține și rădăcina planului, argumentele `graph` și carrier-ele lor. Doar primul apel este executat. Outputul lui produce o [observație validată](../../runs/precedence/linear-observation-1.sop). Motorul planifică din nou cu ordinea confirmată, apoi invocă rendererul. [Al doilea plan](../../runs/precedence/linear-plan-2.sop) conține lista reală, nu o presupunere despre rezultat. [Observația finală](../../runs/precedence/linear-observation-2.sop) conține propoziția CNL efectiv returnată.

## 4. Cele șase execuții

| Caz | Rezultat observat | Apeluri efective |
|---|---|---|
| `linear` | `Perform "build", then "test", then "ship".` | analiză, renderer |
| `branch` | `Perform "build", then "integration-test", then "unit-test", then "release".` | analiză, renderer |
| `empty` | `There are no tasks.` | analiză, renderer |
| `cycle` | `tool_stopped`, fapt `precedence-cycle`; `remaining` este `A, B, C` | numai analiza |
| `unknown-endpoint` | `tool_stopped`, fapt `precedence-invalid` cu mesajul endpointului necunoscut | numai analiza |
| `duplicate-node` | `tool_stopped`, fapt `precedence-invalid` cu mesajul numelor duplicate | numai analiza |

În cazul cu ciclu, planul inițial poate conține rendererul ca pas viitor, dar observația nu confirmă premisa lui. Prin urmare, rendererul nu este apelat și nu apare un raport de succes. Și `C` este în `remaining`, fiind blocat de ciclul dintre `A` și `B`. Testul verifică exact această semnificație; nu descrie greșit lista ca pe un ciclu minim.

Pentru fiecare caz, [directorul de execuții](../../runs/precedence/) păstrează cererea, planurile, observațiile, starea finală, raportul și circuitul de progres. Primele trei cereri se rezolvă cu câte două apeluri; ultimele trei produc fiecare o observație de oprire după un singur apel.

## 5. Reproducere și întinderea demonstrației

Din rădăcina proiectului:

```sh
node scripts/precedence-demo.mjs
node --test tests/v6-precedence.test.mjs
```

Procedura de autorare este [ghidul pentru coding agent](authoring.md): citește codul și sensul outcome-urilor, declară vocabularul și tipurile, declară condiția cererii, apoi scrie bindingul și verifică interfața reală. Proba independentă a necesitat corectarea unei așteptări de test de la `stopped` la numele efectiv al statusului, `tool_stopped`; nu a necesitat schimbarea motorului sau o nouă regulă procedurală pentru grafuri.

Aceasta demonstrează compunerea unui algoritm real și a unui renderer prin contractele publice și bindingurile generice. Corectitudinea semanticii autorate rămâne verificată prin inspecția sursei și teste: motorul nu demonstrează din corpul JavaScript teorema sortării topologice. Pentru rezultate ambigue sau corecții conversaționale se folosește stratul de dialog; aici cererile conțin graful complet și precis.
