# Legarea unui contract SOP de codul existent

Un **contract semantic** explică ce poate obține un tool, în ce condiții și ce dovadă trebuie să întoarcă. Un **binding** explică ce funcție sau comandă existentă trebuie apelată și unde se găsesc valorile relevante în răspuns. Circuitul `agent.call` este produsul planificatorului. Acestea sunt trei reprezentări distincte, toate descrise explicit.

Implementarea portabilă este [tool-bindings.mjs](../../tools/tool-bindings.mjs). Ajutoarele pentru înregistrarea modulelor și comenzilor Node sunt în [tool-bindings-node.mjs](../../tools/tool-bindings-node.mjs). [Exemplul complet](../../examples/tool-bindings/bindings.sop) înlocuiește adaptoarele scrise manual ale domeniului de mentenanță cu funcții JavaScript obișnuite și un proces CLI real.

## 1. Exemplu integral al legăturii

Funcția existentă este `serviceCost(minutes, rateCentsPerHour)`. Întoarce un record cu membrul `amountInCents`. Calculul efectiv este în [modulul aplicației](../../examples/tool-bindings/maintenance-tools.mjs); acesta nu importă motorul SOP.

Contractul `service.calculate` are parametrii `equipmentId`, `minutes`, `rateCentsPerHour` și produce o observație `service-estimate(equipmentId, cents)`. Funcția de calcul nu are nevoie de ID-ul echipamentului: acesta este folosit pentru a lega rezultatul de cerere.

```sop
@cost binding.spec tool="service.calculate" target="serviceCost" transport="function" result="project"
@minutes binding.arg binding=$cost order=1 source="argument" name="minutes"
@rate binding.arg binding=$cost order=2 source="argument" name="rateCentsPerHour"
@ok binding.outcome binding=$cost name="ok" source="return" always=true
@estimate binding.fact outcome=$ok concept="service-estimate"
@equipment binding.field fact=$estimate role="equipmentId" source="argument" name="equipmentId"
@cents binding.field fact=$estimate role="cents" source="result" path="/amountInCents"
```

`always=true` înseamnă „după o întoarcere normală, aceasta este categoria de rezultat”. Nu transformă o excepție în succes. Este justificat aici de codul unei funcții pure care întoarce exact rezultatul calculului sau aruncă o excepție. Pentru un API care întoarce și refuzuri se declară selectori separați după codul răspunsului.

După apelul cu `minutes=75`, `rateCentsPerHour=11050`, `equipmentId="FAN-63"`, bindingul emite:

```sop
@observation kb.observation operation="example-op" tool="service.calculate" outcome="ok"
@fact_1 kb.fact concept="service-estimate" equipmentId="FAN-63" cents=13813 polarity="positive"
```

Identitatea operației provine din apelul real. Fragmentul de mai sus folosește `example-op` numai pentru lizibilitate. Motorul verifică observația față de contract, o integrează și poate planifica următorul tool: compararea cu bugetul.

## 2. Schemele bindingurilor

| Tip de fir | Câmpuri | Semnificație |
|---|---|---|
| `binding.spec` | `tool`, `target`, `transport`, `result`, `description?` | Unește numele unui tool din catalog cu un nume înregistrat de host. Un singur binding pentru fiecare tool. |
| `binding.arg` | `binding`, `order`, `source`, `name?`, `value?` | Un argument pozițional al unei funcții. Pozițiile sunt consecutive de la 1. |
| `binding.outcome` | `binding`, `name`, `source`, `path?`, `equals?`, `always?` | Alege un outcome declarat de contract dintr-o întoarcere normală sau o eroare clasificată. |
| `binding.fact` | `outcome`, `concept`, `each?`, `polarity?` | Produce un fapt sau câte un fapt pentru fiecare element al unei liste returnate. |
| `binding.field` | `fact`, `role`, `source`, `name?`, `path?`, `value?`, `codec?`, `optional?` | Leagă un rol al faptului de un argument, un rezultat ori o constantă explicită. |
| `binding.report` | `status`, `declared`, `ready`, `missing` | Raportul de pregătire a toolurilor pentru execuție. |
| `binding.issue` | `report`, `tool`, `code`, `detail` | Identifică un binding absent sau un target neînregistrat. |

Primele cinci tipuri apar în descrierea bindingurilor. Ultimele două apar în raportul produs de `inspectToolBindings`. Schemele sunt închise: un câmp necunoscut, repetat sau o referință fără proprietar provoacă o eroare la încărcare.

`transport` este `function`, `command` sau `adapter`. `result` este `project` sau `sop`.

### Argumentele unei funcții

| `source` în `binding.arg` | Valoarea transmisă |
|---|---|
| `argument`, cu `name` | Parametrul declarat cu acel nume. Un parametru opțional absent devine argumentul JavaScript `undefined`. |
| `arguments` | Întregul record de parametri ai toolului. |
| `operation` | Identitatea stabilă a operației curente. |
| `signal` | Semnalul de anulare al apelului. |
| `context` | Recordul host cu `operation`, `signal`, `tool`. |
| `literal`, cu `value` | O constantă scalară explicită. |

Astfel sunt acoperite funcțiile poziționale, funcțiile care primesc un record de opțiuni și cele care primesc separat un context de execuție. Semnalul este un obiect host; nu se serializează ca fapt. Bindingul păstrează un instantaneu al argumentelor pentru dovezi și transmite funcției o copie separată. O funcție care sortează o listă primită în loc nu schimbă identitatea intrării folosite la validarea observației.

### Alegerea outcome-ului

Pentru `source="return"` se verifică rezultatul obișnuit. Pentru `source="throw"` se verifică datele proprii ale erorii, precum `code`; stiva nu este transformată în date de domeniu. Un selector are fie `always=true`, fie `path` și `equals`. Dacă `path` lipsește, se compară valoarea întreagă.

```sop
@found binding.outcome binding=$lookup name="found" source="return" path="/status" equals="found"
@absent binding.outcome binding=$lookup name="absent" source="return" path="/status" equals="absent"
@missing binding.outcome binding=$lookup name="absent" source="throw" path="/code" equals="NOT_FOUND"
```

Aceste rânduri sunt un fragment: `$lookup` și outcome-urile `found`, `absent` trebuie declarate în binding și contract. Nu există o ordine de prioritate care ascunde suprapuneri. Selectorii identici sunt respinși înainte de apel; dacă două condiții distincte se potrivesc simultan unui rezultat, observația este respinsă. O excepție neclasificată rămâne o eroare de transport. Pentru un write, bucla păstrează incertitudinea efectului și aplică mecanismul existent de reconciliere.

Nu este permis `always=true` pentru erori. Autorul trebuie să declare exact codul de eroare al cărui efect îl cunoaște. Faptul că o promisiune a fost respinsă nu dovedește că operația externă nu s-a executat.

### Proiecția valorilor returnate

`binding.field.source` poate fi `argument`, `result`, `row`, `literal`, `operation` sau `null`. `name` selectează un parametru pentru `argument`; `value` descrie constanta pentru `literal`. `null` este o valoare explicită, distinctă de un câmp lipsă. Schema faptului trebuie să o admită, de exemplu printr-un tip uniune.

O cale este o succesiune de proprietăți proprii: `""` înseamnă întreaga valoare, `/total` înseamnă membrul `total`, `/rows/0/name` selectează un element de listă și apoi numele. `~1` reprezintă slash, iar `~0` tilda. Nu există expresii, cod, wildcarduri sau acces la proprietăți moștenite. Membrii proprii numiți `constructor` sau `__proto__` rămân date obișnuite; accesul folosește descriptori de proprietate, fără traversarea prototipurilor. Getterele nu se execută.

`codec` este implicit `identity`. Conversiile explicite disponibile sunt:

| Codec | Comportament |
|---|---|
| `trim` | Elimină spațiul de la capetele unui text. |
| `integer` | Acceptă un întreg sigur sau text decimal întreg, cu spațiu exterior opțional. |
| `number` | Acceptă un număr finit sau text decimal finit, inclusiv exponent. |
| `boolean` | Acceptă o valoare booleană sau exact textul `true` / `false`, cu spațiu exterior opțional. |

Nu se fac conversii de unități sau echivalări de concepte implicit. Dacă este nevoie de euro în euro-cenți, transformarea are o funcție/adaptor explicit și teste de rotunjire.

`optional=true` permite omiterea unei proprietăți absente doar dacă rolul faptului este opțional. Un `null` prezent se validează ca valoare. Un rol obligatoriu nu poate fi omis. Constantele și incompatibilitățile evidente dintre tipul parametrului și rolul proiectat sunt verificate la încărcare.

Pentru o colecție de rezultate:

```sop
@rows binding.fact outcome=$found concept="search-item" each="/items"
@name binding.field fact=$rows role="name" source="row" path="/label"
@score binding.field fact=$rows role="score" source="row" path="/score"
```

Acest fragment cere un concept `search-item` declarat. Dacă ieșirile diferă de la rând la rând, porturile contractului au `scope="row"`. O listă tipată poate fi păstrată și ca o singură valoare: se proiectează întreaga listă într-un rol cu un tip `list`. Alegerea afectează consumatorii și trebuie făcută explicit.

## 3. Comenzi și funcții înregistrate de host

În acest profil de binding, `tool.executable` este un nume logic înregistrat de host, de exemplu `quote-cli`; calea executabilului este furnizată explicit lui `createNodeCommand`. `binding.spec.target` trebuie să coincidă cu acel nume. Argumentele vin din firele `tool.argv`, deja compilate în `agent.argv` și verificate încă o dată înainte de execuție. Bindingul nu importă un modul și nu execută o cale descoperită din cunoaștere.

```sop
@quote binding.spec tool="quote.render" target="quote-cli" transport="command" result="project"
@ok binding.outcome binding=$quote name="ok" source="return" path="/exitCode" equals=0
```

Rezultatul unui command are `exitCode`, `signal`, `stdout`, `stderr`. În exemplul complet cu `result="project"`, `/stdout` devine textul raportului după `codec="trim"`, iar un exit code neacoperit de selector nu devine succes. Câmpurile factuale ale raportului sunt legate de argumentele efectiv apelate. Pentru `result="sop"`, comanda livrează circuitul de observație în stdout și outcome-ul din acel circuit determină rezultatul; dacă protocolul cere clasificare suplimentară după exit code, autorul folosește proiecții explicite sau un adaptor înregistrat.

`createNodeCommand` folosește un vector de argumente fără shell. Semnele de punctuație dintr-un argument rămân text. Hostul alege executabilul absolut, argumentele prefix, directorul și mediul. Se poate limita volumul total stdout + stderr, implicit un MiB. Ieșirea trebuie să fie UTF-8 valid.

Anularea încearcă oprirea procesului copil direct, apoi escaladează după perioada de grație. Nu demonstrează oprirea întregului arbore de procese. Comenzile care pornesc procese descendente sau joburi externe necesită un adaptor de joburi dacă aplicația cere această garanție. Timeoutul buclei rămâne cooperativ și nu preemptă o funcție JavaScript sincronă care blochează threadul.

`loadNodeFunctions` importă numai module locale înregistrate explicit de host și expune funcțiile numite. Codul înregistrat este cod al aplicației, nu un sandbox. În browser, hostul importă modulul în mod normal și transmite un registru de funcții către `createBoundInvoker`; modulul portabil nu depinde de Node.

## 4. Validare și integrare

API-ul este:

```js
const bindings = loadToolBindings(bindingText, { catalog });
const inspection = inspectToolBindings({ catalog, bindings, functions, commands, adapters });
const invoke = createBoundInvoker({ catalog, bindings, functions, commands, adapters });
const result = await runAgent({ catalogText, requestText, domainContextText, invoke });
```

Registrele sunt `Map` sau obiecte JavaScript care asociază nume cu funcții. [Înregistrarea exemplului](../../examples/tool-bindings/register.mjs) arată codul concret. Bindingurile încărcate aparțin catalogului folosit la verificare. Datele lor compilate sunt păstrate privat, astfel încât modificarea unei reprezentări de inspecție nu schimbă execuția.

Invokerul expune metadate nemodificabile: `availability` enumeră toate toolurile catalogului și motivele `registered`, `missing_binding` sau `missing_target`; `catalogSource` păstrează catalogul exact verificat. Bucla poate evita planificarea unui tool indisponibil și poate respinge asocierea accidentală cu altă versiune de catalog înainte de apel. Un apel direct către un tool fără implementare înregistrată este respins. Prezența unui tool în catalog nu înseamnă că hostul a încărcat implementarea lui.

Ordinea verificărilor este: schema bindingurilor → raportul de disponibilitate → excluderea din planificare a toolurilor fără implementare înregistrată → argumentele apelului → rezultatul și selectorul outcome-ului → tipurile fiecărui fapt → compatibilitatea cu footprintul și observațiile obligatorii ale contractului → observație SOP → verificarea buclei față de precondițiile și politicile reale. Absența unui target nu împiedică folosirea altor tooluri disponibile din catalog. Binderul nu primește toate legăturile locale ale precondițiilor; verificarea finală a motorului rămâne autoritatea asupra acestora.

`result="sop"` permite un adaptor înregistrat care întoarce direct un circuit de observație existent, `kb.observation` sau `semantic-goal.info concept="tool-result"`. Identitatea operației, toolul, outcome-ul și faptele sunt verificate. Este punctul de extindere pentru protocoale speciale, paginare, autentificare, streamuri ori normalizări care nu sunt simple proiecții. Nu se modifică planificatorul pentru a adăuga acel adaptor.

Implicit, un rezultat proiectat poate avea cel mult 10.000 de fapte, 100.000 de noduri de date, adâncime 64 și 8 MiB de text. Hostul poate reduce aceste plafoane prin `limits`. Sunt limite locale de protecție a unei observații, nu dimensiunea bazei externe de cunoaștere.

## 5. Reproducere

```sh
node scripts/tool-bindings-demo.mjs
node --test tests/v6-tool-bindings.test.mjs
```

Cererea din [request.sop](../../examples/tool-bindings/request.sop) produce trei apeluri: `service.calculate`, `budget.compare`, `quote.render`. Pentru datele din [context.sop](../../examples/tool-bindings/context.sop), rezultatul calculat este 13.813 euro-cenți, sub bugetul de 15.000. Primele două apeluri folosesc funcții obișnuite, iar al treilea pornește procesul CLI. Dovezile generate sunt în `runs/tool-bindings/`.
