# Conversația ca obiect al raționamentului: 30 de tooluri

Acest grup tratează conversația ca date inspectabile și revizuibile. Implementarea este în [conversation.mjs](../../src/default-tools/conversation.mjs), iar starea tranzacțională în [conversation-workspace.mjs](../../src/default-tools/conversation-workspace.mjs). Un tool poate recupera ce a cerut utilizatorul, compara acea cerere cu interpretarea executată, identifica o premisă retrasă sau propune revizuirea unui task. Nu reexecută implicit cererile din arhivă.

## 1. Trei memorii cu sensuri diferite

| Memorie | Ce conține | Cum se modifică |
|---|---|---|
| Istoricul `createDialogue.history` | Ture, original/efectiv, observații acceptate și respinse, întrebări și răspunsuri. | Aceste tooluri primesc un getter numai pentru citire. |
| Workspace conversațional | Fapte despre care se discută, ipoteze în ramuri separate, taskuri curente, întrebări și propuneri. | Prin operații explicite cu `expectedRevision` și identitatea operației. |
| Starea executivului și depozitul domeniului | Fapte canonice care justifică apeluri reale, dovezi și cunoaștere externă. | Prin mecanismele deja existente ale motorului și importului. |

O afirmație păstrată în workspace consemnează ce este acceptat în contextul aplicației. Această clasificare nu autentifică sursa și nu demonstrează singură adevărul extern. `memory.assume` păstrează explicit o ipoteză într-o ramură diferită de `main`. Un rezultat despre acea ipoteză nu devine automat premisă în executiv sau în baza globală.

## 2. Catalogul celor 30 de operații

La operațiile paginate, `limit` este implicit 50 și cel mult 1000, iar `offset` este implicit 0. O pagină incompletă are `status="partial"`, `complete=false` și `nextOffset`; nu certifică parcurgerea întregii surse.

| Tool | Intrarea principală | Rezultatul și contribuția |
|---|---|---|
| `history.list-turns` | `limit`, `offset` opționale | Identități de ture, concepte cerute/efective, statusuri. |
| `history.find-turns` | `text` sau `concept` | Potriviri literale sau pe concept exact; nu caută sensuri necunoscute. |
| `history.get-request` | `turn` | Circuitele original și efectiv și statusul acelei ture. |
| `history.get-observations` | `turn`, opțional `includeRejected` | Observațiile acceptate; cele respinse numai la cerere explicită. |
| `history.get-questions` | `turn` | Întrebările efectiv puse și circuitele lor. |
| `history.get-answers` | `turn` | Răspunsurile efectiv furnizate. |
| `history.get-task-status` | `turn` | Consumă rezultatul `history.get-request` și indică statusul arhivat. |
| `history.compare-requests` | `firstTurn`, `secondTurn` | Diferențe între înregistrările firelor; păstrează și diferența de text exact. |
| `history.provenance` | `operation` | Tura, toolul și acceptarea răspunsurilor unei operații. |
| `history.summarize` | Pagina cerută | Consumă lista completă obținută și formulează numerele pe statusuri. |
| `memory.list-facts` | Opțional `branch`, `includeInactive` | Fapte active din `main` implicit; ipotezele cer ramura explicită. |
| `memory.find-facts` | `concept`, `identity` sau `text` | Selecție exactă și inspectabilă a memoriei de lucru. |
| `memory.inspect-fact` | `factId` | Valoare, sursă, statut, ramură, revizie și suporturi. |
| `memory.find-conflicts` | Opțional `branch` | Valori inegale pentru același concept și aceeași identitate. |
| `memory.trace-support` | `factId`, opțional `maxVisited` | Consumă inspecția și traversează suporturile, raportând lipsuri și invalidări. |
| `memory.propose-change` | `action`, `fact`, `reason`, revizie | Propunere de afirmație nouă sau înlocuire; faptele curente rămân intacte. |
| `memory.apply-change` | `proposalId`, revizie | Aplică propunerea încă actuală și invalidează concluziile dependente. |
| `memory.retract-fact` | `factId`, `reason`, revizie | Retrage faptul și invalidează tranzitiv concluziile derivate. |
| `memory.assume` | `fact`, `branch`, revizie | Introduce o ipoteză separată de contextul confirmat. |
| `memory.compare-branches` | `firstBranch`, `secondBranch` | Identități comune, valori egale și diferențe între ramuri. |
| `task.list` | Opțional `status` | Taskuri, versiuni, părinți și stări ale ciclului de viață. |
| `task.inspect` | `taskId` | Circuitul curent și registrul obligațiilor. |
| `task.add` | `taskId`, `circuit`, opțional `expected`, `parent`, revizie | Creează un task în workspace; nu îl execută automat. |
| `task.propose-revision` | `taskId`, `circuit`, `reason`, revizie | Verifică SG și păstrează preferințele/restricțiile protejate. |
| `task.apply-revision` | `proposalId`, revizie | Aplică o propunere actuală și resetează suportul vechii cereri. |
| `task.suspend` | `taskId`, `reason`, revizie | Suspendă taskul de lucru; nu anulează o operație externă în curs. |
| `task.resume` | `taskId`, `reason`, revizie | Reactivează taskul; nu retransmite apelurile istorice. |
| `task.progress` | `taskId` | Consumă inspecția și compară obligațiile cu suportul înregistrat. |
| `question.list` | Opțional `status` | Întrebări, tipuri și alternativele oferite. |
| `question.resolve` | `questionId`, `answer`, revizie | Înregistrează un răspuns tipat, fără a-l transforma singur în fapt de domeniu. |

`complete` se referă la calculul acestui tool. Un raport complet despre progres poate spune că taskul analizat este incomplet. Câmpul `epistemic` păstrează diferența dintre observație despre workspace, concluzie deductivă despre înregistrări, candidat și rezumat.

## 3. Intrare semantic-goal reală

Cererea următoare folosește carrier-ele structurale upstream pentru argumentul `turn=1`:

```sop
@task semantic-goal.task concept="history.get-request" agent=assistant theme=$v_1
@v_1 semantic-goal.info concept="value-record" quantity=1 theme=$v_2
@v_2 semantic-goal.info concept="value-field" property="turn" theme=1
```

Bindingul îi transmite funcției recordul nativ. Răspunsul conține cele două circuite arhivate ca valori text, nu ca instrucțiuni de executat. CNL-ul fixture-ului este:

```text
Turn 1 requested count-wrods and used count-words.
```

Răspunsul unei întrebări este și el un circuit concret:

```sop
@task semantic-goal.task concept="question.resolve" agent=assistant theme=$v_1
@v_1 semantic-goal.info concept="value-record" quantity=3 theme=$v_2 theme=$v_3 theme=$v_4
@v_2 semantic-goal.info concept="value-field" property="expectedRevision" theme=0
@v_3 semantic-goal.info concept="value-field" property="questionId" theme="q1"
@v_4 semantic-goal.info concept="value-field" property="answer" theme=$v_5
@v_5 semantic-goal.info concept="value-record" quantity=1 theme=$v_6
@v_6 semantic-goal.info concept="value-field" property="value" theme="north"
```

`answer` conține exact un câmp `value`. Tipul acestuia este verificat față de întrebarea existentă: string, number, integer sau boolean. Dacă întrebarea prezintă alternative, valoarea trebuie să fie una dintre ele. Adaptarea unui răspuns liber în acest circuit aparține stratului anterior de analiză.

## 4. Schimbarea faptelor și a taskurilor

Faptele workspace-ului au `id`, `concept`, `identity`, `value`, `source`, `status`, `branch`, `supports` și `revision`. Identitatea pentru conflict este perechea concept/identity în aceeași ramură. Un suport numește ID-ul unui fapt. Retragerea sau înlocuirea unui fapt invalidează tranzitiv înregistrările `derived` care îl folosesc. Versiunea anterioară și schimbarea rămân inspectabile prin jurnalul operației/propunerii.

O modificare are două etape atunci când se folosește mecanismul de propuneri: `propose-change`/`propose-revision`, apoi `apply-change`/`apply-revision`. Propunerea consemnează revizia la care poate fi aplicată. Orice schimbare intermediară o face veche, inclusiv dacă apelantul furnizează ulterior cea mai recentă revizie. Este necesară o propunere nouă pe contextul actual.

Toate scrierile cer `expectedRevision`. Identitatea operației este injectată de gazdă din apelul executivului, nu aleasă din textul cererii. Repetarea aceleiași identități cu exact aceleași argumente întoarce receipt-ul original, fără a repeta mutația. Refolosirea identității cu alte argumente este respinsă. Verificarea replay-ului precede verificarea reviziei, pentru ca reluarea legitimă să funcționeze după schimbarea reviziei.

Revizuirea SG validează ambele circuite și păstrează identitatea firului rădăcină. Nu permite modificarea sau eliminarea firelor `constraint` și `preference`, a carrier-elor lor ori deconectarea lor din `given`. Păstrează și tipul lexical: `"asked"` nu poate fi schimbat în atomul `asked`. Acest operator este conservator; o schimbare intenționată a politicii aplicației se realizează explicit la stratul care deține politica.

Modificarea unui task nu modifică arhiva și nu execută noul circuit. Gazda poate selecta explicit versiunea nouă pentru o nouă execuție. O operație externă incertă rămâne responsabilitatea jurnalului și reconcilierii executivului; `task.resume` nu înlocuiește această procedură.

## 5. Progresul nu este declarat de toolul care dorește succesul

Gazda poate apela `workspace.observeExecution(taskId, result, options)` cu rezultatul real al `runAgent`. Metoda verifică circuitul de progres și acordul dintre receipt, identitatea execuției și status. Extrage ultimele obligații `want` și suportul lor, apoi actualizează taskul. Această metodă este un adaptor al gazdei de încredere, nu unul dintre toolurile prin care agentul își poate atribui singur succes.

`task.progress` produce un rezumat al acestei evidențe. Nu estimează un procent de „distanță semantică” din numărul de cuvinte ori dintr-un scor neuronal. Un buget epuizat poate lăsa suporturi și rezultate intermediare utile, dar nu devine `solved` prin formularea unui rezumat favorabil.

Citirile depind de revizia workspace-ului. Catalogul implicit leagă citirile conversaționale de faptul canonic `conversation-revision`; scrierile reușite observă revizia nouă și invalidează receipt-urile citirilor. Gazda sincronizează și reviziile schimbate prin `observeExecution`. Identitatea inputului singură nu este suficientă pentru cache-ul unui `task.inspect` asupra unei stări schimbate.

## 6. Persistență și limite

`exportText()` emite un document SOP cu un fir `conversation.workspace` și carrier-e SG de valori. Schema rădăcinii este exportată ca `conversationWorkspaceSchemas`; semantica structurii interne este verificată la restaurare. Snapshotul păstrează fapte, taskuri, întrebări, propuneri, evenimente și receipt-uri de idempotentă. Istoricul `createDialogue` rămâne o resursă separată, furnizată prin getter, și se persistă cu API-ul sesiunii.

Restaurarea validează colecțiile, identitățile, reviziile, legătura operație/eveniment și propunerile SG înainte de a înlocui starea curentă. Snapshotul este pentru depozitul de încredere al aplicației; nu este un format cu autentificare criptografică a autorului. Limitele implicite sunt 10000 de înregistrări de workspace și 16 MiB per snapshot. Jurnalul intern este limitat împreună cu restul înregistrărilor și nu se compactează automat.

Getterul de istoric este o integrare demonstrativă cu scanare limitată, nu un index pentru miliarde de fapte. Limita implicită a workspace-ului este 1000 de ture, iar wrapperul toolurilor are același plafon. Cunoașterea de domeniu mare se caută prin store-ul extern și prin indexuri; nu se copiază în acest workspace.

## 7. Verificare

```sh
node --test tests/v7-conversation.test.mjs
```

Cele 19 teste verifică executarea tuturor celor 30 de fixture-uri, dependențe reale, observații respinse, paginare, izolarea copiilor, conflicte, separarea ipotezelor, CAS, replay, invalidarea suporturilor, propuneri vechi, restricții SG, răspunsuri tipate, restaurare și progresul provenit dintr-un `runAgent` real. Fixture-ul creează date inițiale; nu întoarce rezultatul așteptat în locul implementării toolului.
