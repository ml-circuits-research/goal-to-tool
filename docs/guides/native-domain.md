# Fapte nominale, contracte și adaptarea toolurilor în v4

**Semantic-goal este limbajul cererii, nu schema universală a tuturor datelor.** În v4 un domeniu definește câmpuri cu nume proprii. Reprezentarea rămâne SOP. Nu se schimbă schema upstream și nu se introduce un format public JSON. Faptele vechi semantic-goal continuă să funcționeze.

## 1. Vocabularul comun al domeniului

Exemplu din [catalogul ledger](../../examples/real-sqlite/catalog.sop):

```sop
@account fact.spec concept="account" mode="state"
@account_id fact.slot fact=$account role="accountId" datatype="string" required=true
@account_balance fact.slot fact=$account role="balance" datatype="integer" required=true
@account_version fact.slot fact=$account role="version" datatype="integer" required=true
@account_key fact.key fact=$account role="accountId" order=1
```

Faptul operațional:

```sop
@a kb.fact concept="account" accountId="account-1" balance=100 version=1
```

Identitatea este `accountId`, nu combinația tuturor proprietăților. O observație nouă asupra aceleiași identități înlocuiește starea. `fact.slot` declară nominal câmpurile admise, tipurile și obligativitatea. Sursele diferite trebuie normalizate la același contract de domeniu înainte de integrare; un nume asemănător nu dovedește echivalență semantică. Importul se poate face cu `store.importSop` sau loturi de valori native prin adaptor. Nu încărca întregul corpus în `domainContextText`.

O mapare între interfața NLU și domeniu este explicită:

```sop
@balance_map query.role concept="account" semantic="quantity" field="balance"
@account_map query.role concept="account" semantic="theme" field="accountId"
@balance_binding query.binding concept="account" role="balance"
```

`query.role` mapează roluri de intrare și proiecție la câmpuri nominale. `query.binding` stabilește valoarea extrasă când contractul o cere. Nu sunt conversii automate între concepte necunoscute. `goal.intent` și `goal.want` interpretează scopurile, de exemplu:

```sop
@post_intent goal.intent concept="post-credit"
@post_goal kb.pattern concept="credit" transactionId=?theme accountId=?recipient amount=?quantity status="posted"
@post_want goal.want intent=$post_intent order=1 pattern=$post_goal
```

## 2. Toolul și rezultatul real

Un tool declară schema parametrilor (`tool.param`), ce trebuie să fie adevărat (`tool.need`), ce poate produce (`tool.provide`), ieșirile necunoscute înaintea execuției (`tool.output`) și toate rezultatele observabile (`tool.outcome`, `tool.observe`, `tool.invalidate`). Pentru planificare globală, adaugă `tool.transition` și `tool.effect` atunci când efectele de succes sunt cunoscute. Nu deduce din numele unei comenzi că este pură, idempotentă sau atomică.

Exemplul real are un tool `account.inspect` care produce versiunea contului și un `credit.post` care cere acea versiune. Contractul complet declară și rezultatul `conflict`, care furnizează versiunea și soldul actual. Pentru detalii ale tuturor câmpurilor consultă [ghidul general](tool-authoring.md). Adaptorul răspunde cu un protocol SOP separat:

```sop
@observation kb.observation operation="op1" tool="account.inspect" outcome="ok"
@fact_1 kb.fact concept="account" accountId="account-1" balance=100 version=1
```

`kb.evidence` și `kb.page` au câmpuri de protocol proprii, inclusiv `observedAt`, `source`, `snapshot`, `cursor`, `nextCursor`, `complete`. Valorile complexe continuă să utilizeze literal-carriers existenți, fără a interpreta acele valori ca taskuri. Validarea structurală este urmată de verificarea contractului outcome. Intrarea native separată este `domainContextText`; `contextText` rămâne semantic-goal. Checkpointul include identitatea exactă a ambelor contexte.

## 3. Scurtarea contractelor, fără presupuneri ascunse

`author.tool` este o sintaxă de autorare SOP minimală pentru tooluri **pure/read** cu un singur răspuns de succes `ok`. Câmpurile sunt `name`, `handler`, `kind`, `cost`, zero sau mai multe `needs=$pattern`, unul sau mai multe `provides=$pattern`. Parametrii și ieșirile se declară normal prin `tool.param` și `tool.output`, referind ID-ul toolului. Exemplu de înlocuire a declarației `inspect` din catalog (dacă adaptorul garantează că resursa există):

```sop
@inspect author.tool name="account.inspect" handler="ledger.inspect" kind="read" cost=1 provides=$inspect_result
```

Compilatorul emite `tool.spec` cu `retries=0`, `idempotent=true`, condițiile `tool.need`, `tool.provide`, un `tool.outcome` `ok/continue/none` și câte un `tool.observe required=true` pentru fiecare rezultat promis. Nu inventează parametri, mapări, efecte sau tratarea erorilor. Toate declarațiile expandate trec prin `loadCatalog`. Dacă adaptorul poate răspunde `missing`, ca în exemplul ledger real, păstrează contractul explicit al acelui caz. Scrierile nu sunt permise prin această scurtătură. Testele verifică și respingerea referințelor lipsă.

```sh
node scripts/compile-catalog.mjs author.sop catalog.sop
```

Nu este încă un compilator complet OpenAPI/TypeScript. Importul unei semnături poate automatiza tipurile și parametrii, nu condițiile de adevăr sau semantica efectelor. Un LLM poate propune catalogul; verificarea statică și testele adaptorului rămân obligatorii.

## 4. Exemplu fără simulator de efecte

```sh
node scripts/real-ledger-demo.mjs
```

Adaptorul lucrează cu o bază SQLite locală, date sintetice și tranzacții SQL reale. Pornește de la soldul 100. Un update extern incrementează versiunea după inspecție, înaintea primei postări. Agentul observă conflictul, schimbă versiunea argumentului și replanifică. Postarea +7 este confirmată, iar redeschiderea bazei și repetarea aceluiași `transactionId` nu dublează efectul. Rezultatul este sold 107, o singură tranzacție. Nu sunt accesate conturi sau servicii financiare externe. [Urma SOP](../../runs/review-v4/real-ledger/verification.sop) și [dovada](../../runs/review-v4/real-ledger/progress.sop) sunt generate de script.
