# Relevanță dintr-un depozit extern: selecție indexată, bugete și ranking

Implementarea [relevance-store.mjs](../../knowledge/relevance-store.mjs) leagă depozitul extern de modelul antrenat `intuition-relevance`. Ea caută prin selectori pe concept și roluri, formează o colecție limitată de fapte distincte și aplică modelul pe această colecție. Numărul total de fapte din depozit nu este un argument al modelului.

Sunt trei rezultate distincte: **faptele recuperate**, **ordinea propusă de model** și **dovada obținută ulterior de solver**. Acest adaptor produce primele două. Un scor mare nu este o dovadă, o probabilitate calibrată de adevăr sau un certificat că nicio altă premisă relevantă nu există.

## 1. Locul în arhitectură

```mermaid
flowchart TD
    G["Obligație și premise lipsă"] --> S["Selectori pe concept și roluri"]
    S --> D["Depozit indexat; un snapshot"]
    D --> P["Colecție limitată și deduplicată"]
    P --> M["Features și model antrenat"]
    M --> V["Verificator sau planificator simbolic"]
    V -->|"Premisă lipsă"| S
    V -->|"Dovadă verificată"| R["Rezultat susținut"]
```

`enumerateRetrievalFrontiers` din [retrieval-frontiers.mjs](../../knowledge/retrieval-frontiers.mjs) poate produce patternuri din obiectiv și precondițiile toolurilor/regulilor. Gazda selectează patternurile utile și le transmite adaptorului. Modelul poate prioritiza faptele efectiv găsite; nu poate recupera prin scoring o premisă pe care selectorii nu au adus-o.

Acesta este un adaptor independent. Wrapperul de chat decide când îl apelează, ce rezultate verifică și ce fapte acceptă în starea executivului. Adaptorul nu schimbă istoricul, nu integrează implicit faptele recuperate și nu declară goal-ul rezolvat.

## 2. Schema faptelor și conversia explicită în candidați

Pentru exemplul cu grafuri, schema canonică poate fi:

```sop
@edge fact.spec concept="edge" mode="state"
@edge_id fact.slot fact=$edge role="edgeId" datatype="string" required=true
@edge_from fact.slot fact=$edge role="fromNode" datatype="string" required=true
@edge_to fact.slot fact=$edge role="toNode" datatype="string" required=true
@edge_cost fact.slot fact=$edge role="cost" datatype="integer" required=true
@edge_key fact.key fact=$edge role="edgeId" order=1

@ab kb.fact concept="edge" edgeId="ab" fromNode="a" toNode="b" cost=1
@bz kb.fact concept="edge" edgeId="bz" fromNode="b" toNode="z" cost=1
@ab_source kb.evidence fact=$ab observedAt=100 source="fixture"
@bz_source kb.evidence fact=$bz observedAt=100 source="fixture"
```

Schema este încărcată separat ca un catalog, iar faptele se importă în depozit prin API-ul de import. Depozitul întoarce ID-ul său de înregistrare, faptul canonic, sursa și momentul observației. Callbackul `toCandidate(record, {goal})` realizează următoarea conversie, documentată de aplicație:

| Element canonic | Element pentru ranking | Semnificație |
|---|---|---|
| ID-ul înregistrării | `candidate.id` | Identitate stabilă în acest depozit. |
| `concept="edge"` | `candidate.concept="edge"` | Familia structurală cunoscută de features. |
| `fromNode` | `candidate.roles.from` | Nod de plecare. |
| `toNode` | `candidate.roles.to` | Nod de sosire. |
| `cost` | `candidate.roles.cost` | Cost local nenegativ, dacă domeniul îl definește astfel. |
| Sursa înregistrării | `candidate.source` | Proveniență, păstrată și în recordul original. |

Callbackul este sincron și determinist, are un `mapperId` versionat și poate întoarce `null` pentru un tip de fapt pe care nu îl reprezintă. Numărul acestor excluderi rămâne în raport. Două fapte distincte nu pot primi același `candidate.id`.

Această conversie nu este o presupunere că orice relație din orice domeniu înseamnă `from/to`. Pentru reguli Horn, adaptorul domeniului poate construi `concept="rule"`, `roles.head` și `roles.body`; pentru afirmații, `concept="assertion"` și `roles.atom`. Rolurile folosite de extractor sunt definite în [features.mjs](../../lib/intuition/features.mjs). Un concept necunoscut antrenării rămâne un caz nou pentru model, iar rezultatele trebuie verificate simbolic.

## 3. Cerere SOP completă

`retrieveText` folosește schema `store.packet` și carrier-ele structurale `semantic-goal.info` deja existente în [fact-store.mjs](../../knowledge/fact-store.mjs). `operation="relevance-query"` identifică cererea. Acesta este mesajul intern al adaptorului; `goal` este proiecția pentru features a obligației aflate în lucru, obținută după analiza circuitului semantic-goal al utilizatorului.

Exemplul caută muchii care pleacă din `a` și muchii care ajung în `z`, cu cel mult patru pagini și 1024 de înregistrări examinate în ferestrele indexului:

```sop
@packet store.packet operation="relevance-query" status="request" payload=$store_value_1
@store_value_1 semantic-goal.info concept="value-record" quantity=4 theme=$store_value_2 theme=$store_value_7 theme=$store_value_23 theme=$store_value_29
@store_value_2 semantic-goal.info concept="value-field" property="goal" theme=$store_value_3
@store_value_3 semantic-goal.info concept="value-record" quantity=3 theme=$store_value_4 theme=$store_value_5 theme=$store_value_6
@store_value_4 semantic-goal.info concept="value-field" property="concept" theme="path"
@store_value_5 semantic-goal.info concept="value-field" property="start" theme="a"
@store_value_6 semantic-goal.info concept="value-field" property="target" theme="z"
@store_value_7 semantic-goal.info concept="value-field" property="selectors" theme=$store_value_8
@store_value_8 semantic-goal.info concept="value-list" quantity=2 theme=$store_value_9 theme=$store_value_16
@store_value_9 semantic-goal.info concept="value-item" quantity=1 theme=$store_value_10
@store_value_10 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_11 theme=$store_value_12
@store_value_11 semantic-goal.info concept="value-field" property="id" theme="outgoing-a"
@store_value_12 semantic-goal.info concept="value-field" property="pattern" theme=$store_value_13
@store_value_13 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_14 theme=$store_value_15
@store_value_14 semantic-goal.info concept="value-field" property="concept" theme="edge"
@store_value_15 semantic-goal.info concept="value-field" property="fromNode" theme="a"
@store_value_16 semantic-goal.info concept="value-item" quantity=2 theme=$store_value_17
@store_value_17 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_18 theme=$store_value_19
@store_value_18 semantic-goal.info concept="value-field" property="id" theme="incoming-z"
@store_value_19 semantic-goal.info concept="value-field" property="pattern" theme=$store_value_20
@store_value_20 semantic-goal.info concept="value-record" quantity=2 theme=$store_value_21 theme=$store_value_22
@store_value_21 semantic-goal.info concept="value-field" property="concept" theme="edge"
@store_value_22 semantic-goal.info concept="value-field" property="toNode" theme="z"
@store_value_23 semantic-goal.info concept="value-field" property="budgets" theme=$store_value_24
@store_value_24 semantic-goal.info concept="value-record" quantity=4 theme=$store_value_25 theme=$store_value_26 theme=$store_value_27 theme=$store_value_28
@store_value_25 semantic-goal.info concept="value-field" property="maxPages" theme=4
@store_value_26 semantic-goal.info concept="value-field" property="maxExamined" theme=1024
@store_value_27 semantic-goal.info concept="value-field" property="maxCandidates" theme=128
@store_value_28 semantic-goal.info concept="value-field" property="maxMillis" theme=200
@store_value_29 semantic-goal.info concept="value-field" property="rankLimit" theme=8
```

Răspunsul păstrează același envelope cu `status="ok"` pentru schimbul de mesaje reușit. În payload există separat `status`, care poate fi `partial` dacă bugetul nu a permis încheierea selecției sau rankingului. Payloadul, continuarea și toate valorile publice sunt reprezentate prin fire SOP; formatul nu cere fișiere de date într-o a doua notație.

## 4. API și bugete precise

Factory: `createStoreRelevanceRetriever({store, model, toCandidate, mapperId, catalog, clock})`. `store` oferă contractul `query(pattern, options)` al depozitului existent. `model` este încărcat din SOP prin `loadModel`; adaptorul își copiază greutățile din sursă. `catalog` permite validarea schemei și deduplicarea după cheile declarate ale faptelor de stare. În absența catalogului, identitatea este conținutul complet al faptului normalizat. `clock` este opțional și trebuie să fie monoton; implicit folosește `performance.now()`.

Metodele sunt `retrieve(request)` pentru integrarea în cod și `retrieveText(requestSop, {signal})` pentru mesaje SOP. Cererea conține `goal`, `selectors`, opțional `budgets`, `rankLimit`, `continuationText` și semnalul de anulare în API-ul nativ. Sunt acceptați între 1 și 128 de selectori diferiți, fiecare cu un concept legat și valori ground pentru rolurile prezente.

| Buget | Implicit | Unitate și efect |
|---|---:|---|
| `maxPages` | 8 | Apeluri `query` încercate în această invocare. |
| `maxExamined` | 4096 | Totalul rândurilor din ferestrele candidate ale indexului în această invocare. |
| `maxReturned` | 1024 | Înregistrări întoarse de pagini în această invocare, inclusiv duplicate. |
| `maxRecords` | 1024 | Fapte distincte reținute cumulativ, inclusiv cele excluse de mapper. |
| `maxCandidates` | 512 | Candidați reținuți cumulativ; cel mult 10000 și cel mult `maxRecords`. |
| `pageSize` | 128 | Înregistrări solicitate într-o pagină; se reduce la bugetul rămas. |
| `pageExamined` | 512 | Fereastra maximă de examinare a unei pagini; se reduce la bugetul rămas. |
| `maxMillis` | 200 | Deadline cooperativ al invocării. |
| `maxRecordBytes` | 65536 | Dimensiunea canonică maximă a unui record primit, verificată înaintea conversiei. |
| `maxPoolBytes` | 4194304 | Dimensiunea canonică maximă a faptelor, candidaților și legăturilor lor reținute. |
| `maxCheckpointBytes` | 16777216 | Dimensiunea SOP maximă a unei continuări citite sau emise. |
| `rankLimit` | 32 | Câți candidați ordonați sunt întorși; nu reduce colecția reținută în continuare. |

Primele trei bugete se reînnoiesc la fiecare invocare. Limitele colecției se aplică și datelor restaurate din continuare. Astfel, o continuare nu permite acumularea ascunsă a milioane de fapte în memoria modelului.

Deadline-ul anulează prin `AbortSignal` I/O cooperativ. Un apel sincron SQLite, un mapper sincron sau calculul features/ranking nu poate fi întrerupt de timer în mijlocul instrucțiunilor JavaScript. Dacă una dintre aceste secțiuni sau serializarea depășește deadline-ul, raportul consemnează timpul observat și `stopReason="time_budget"`. Cerința pentru un plafon strict de latență necesită izolarea acestor secțiuni într-un worker/proces terminabil. Dimensiunile finite ale paginilor și colecției rămân obligatorii și în acel caz.

## 5. Pașii executați și integritatea continuării

1. Adaptorul validează cererea și leagă continuarea prin SHA-256 de goal, selectori, versiunea mapperului, schema identităților și sursa exactă a modelului.
2. Alege prin rotație următorul selector incomplet. O cerere generală nu consumă toate paginile înainte ca selectorii mai preciși să primească o oportunitate.
3. Prima pagină fixează snapshotul. Paginile următoare trimit snapshotul și cursorul specific selectorului. Un snapshot diferit, un cursor nemișcat/ciclic în aceeași fereastră sau un cursor necorespunzător query-ului este respins.
4. Verifică limitele raportate, schema și potrivirea fiecărui fapt cu selectorul. Deduplică după identitatea canonică, păstrează sursa și selectorii care au recuperat faptul și respinge valori incompatibile pentru aceeași identitate în același snapshot.
5. Convertește numai faptele noi și verifică limitele colecției. O pagină se comite atomic: dacă nu încape în bugetul de memorie sau timpul expiră în conversie, cursorul nu este avansat peste o porțiune eliminată. O reluare cu buget suficient recitește pagina.
6. Construiește features pe întreaga colecție reținută și apelează `rankCandidates` cu modelul antrenat. Graful local pentru features este cel al colecției, nu graful bazei globale.
7. Emite un raport și o continuare SOP `operation="relevance-continuation"`. Reluarea revalidează și reconvertește candidații pentru a verifica acordul lor cu faptele și mapperul curent.

Depozitul SQLite leagă opac fiecare cursor de ID-ul depozitului, generație și semnătura query-ului; vezi [fact-store-sqlite.mjs](../../knowledge/fact-store-sqlite.mjs). O schimbare a depozitului între pagini produce `stale_cursor`. Adaptorul nu amestecă apoi automat faptele vechi cu noua generație; gazda reîncepe achiziția.

Continuarea este un checkpoint al aplicației, destinat stocării de încredere. Digestul leagă parametrii, dar nu este un MAC și nu autentifică autorul întregului payload. Pentru continuări returnate de clienți neîncrezuți, gazda păstrează checkpointul server-side sau îi adaugă autentificare înainte de a-l accepta. Nu trebuie acceptată o declarație editată manual că un selector este complet.

Un pool deja recuperat integral poate fi reordonat cu un `rankLimit` mai mare fără I/O. În acel caz `coverage.snapshotValidated=false`: raportul descrie snapshotul reținut, fără să afirme că acesta este încă generația curentă. Prospețimea sursei externe nu este dedusă din această generație; se evaluează separat din `record.observedAt` și contractul sursei.

## 6. Cum se citește raportul

| Câmp | Ce certifică |
|---|---|
| `complete=false`, `coverage.globalComplete=false` | Adaptorul nu certifică exhaustivitatea cunoașterii globale. Aceste valori sunt intenționat false și când toate query-urile s-au terminat. |
| `coverage.selectorsComplete` | Toți selectorii expliciți au ajuns la final în snapshotul indicat. Nu înseamnă că selectorii includ toate premisele necesare. |
| `coverage.rankingComplete` | Features și scoring au fost calculate pentru întreaga colecție reținută. |
| `coverage.returnedAllCandidates` | Rezultatul conține toți candidații reținuți, fără tăiere prin `rankLimit`. |
| `coverage.excludedRecords` | Fapte recuperate pe care mapperul a refuzat explicit să le reprezinte. |
| `candidates` | Candidat, scor, rang, record original, identitate canonică și selectorii de proveniență. |
| `records` | Recordurile originale corespunzătoare candidaților returnați. |
| `accounting` | Pagini încercate/raportate, rânduri examinate/returnate, duplicate și timpi pe etape. |
| `stopReason` | Bugetul care a oprit lucrul; nu este tradus în „nu există soluție”. |
| `continuationText`, `resumable` | Starea necesară pentru o reluare care păstrează snapshotul și cursorii. |

La timeout, costul exact al unei pagini fără răspuns nu este cunoscut. `unreportedExaminedUpperBound` și `unreportedReturnedUpperBound` păstrează limitele cerute acelei pagini; valorile zero ale contoarelor raportate nu înseamnă că serverul nu a lucrat. Dacă backendul ignoră propriul contract de buget, clientul nu poate demonstra cât I/O intern a făcut.

`maxCheckpointBytes` poate împiedica exportul. În acest caz `resumable=false`, continuarea este absentă și recomandarea este reluarea achiziției cu un buget adecvat. Nu se oferă un cursor din care ar dispărea fapte reținute anterior.

## 7. Costul real: index, transfer, features, model

Implementarea SQLite alege identitatea exactă când sunt legate toate cheile unui fapt de stare. Altfel folosește un index pe concept sau o ancoră de rol. Înaintea filtrelor reziduale, materializează o fereastră limitată la `maxExamined`. Pentru alegerea unei ancore, verifică cel mult 33 de intrări pentru fiecare rol legat; aceste probe, navigarea indexurilor și verificările reziduale nu sunt numărate ca rânduri ale ferestrei. Contorul `examined` nu este un contor al tuturor operațiilor SQL sau al paginilor de disc.

Un rol foarte comun poate determina folosirea indexului de concept. Atunci apar pagini goale, dar finite, înainte de rezultatele relevante. Testul cu 60 de muchii inițiale nepotrivite și 40 de muchii potrivite verifică acest comportament și reluarea fără pierderea potrivirilor. O pagină goală incompletă nu justifică absența unui fapt.

Pe fiecare pagină sunt plătite și citirea, decodarea SOP, validarea, copierea și deduplicarea datelor. `maxRecordBytes` verifică un record după recepție/decodare; nu înlocuiește o limită de dimensiune a răspunsului HTTP la nivelul serverului sau transportului. Contractul serverului trebuie să aplice aceleași limite înainte de a produce un răspuns mare.

Modelul demonstrativ are 32 de features, 24 de unități ascunse și 817 parametri. Pentru fiecare candidat, rețeaua face 768 de produse în stratul ascuns și 24 în stratul de ieșire, plus activări și adunări. Acesta este numai costul scoringului. Extracția construiește grafuri locale, proximități de cel mult patru pași, suprapuneri de roluri și termeni; apoi ordonarea costă în funcție de numărul candidaților. Implementarea de referință copiază și recalculează dimensiunea colecției la comiterea paginilor, deci multe pagini mici pot crește costul de administrare. Acest cost rămâne limitat de pagini și de dimensiunea colecției, dar trebuie măsurat în aplicație.

Prin urmare, un benchmark util raportează separat timpul query-urilor, conversiei, rankingului și checkpointului, dimensiunea bazei, selectivitatea selectorilor și cache-ul cald/rece. Latența rețelei neuronale singură nu reprezintă latența recuperării dintr-o bază cu milioane de fapte. Adaptorul nu apelează `store.info()` pe calea de interogare; nu numără întreaga bază pentru a selecta câteva fapte.

## 8. Lărgire controlată și răspunsuri intermediare

Pentru goal-ul `a → z`, selecția inițială poate aduce `a → b` și `y → z`. Verificatorul stabilește că încă lipsește o legătură între frontiere. Gazda poate formula corect: „I found an edge from a to b and an edge from y to z. I have not verified a path from b to y.” Apoi adaugă selectori pentru `fromNode="b"` și `toNode="y"`, în limita unui nou buget. Acesta este un pas orientat de structura problemei, cu premise păstrate și o lipsă explicită.

Sunt trei operații diferite:

- Creșterea `rankLimit` recuperează mai mulți candidați din aceeași colecție. Ajută dacă dovada există în pool, dar a fost tăiată de selecția inițială.
- Continuarea paginării mărește colecția pentru aceiași selectori și același snapshot. Ajută dacă premisa se află după o frontieră de paginare.
- Adăugarea selectorilor schimbă aria căutării. Se începe o nouă achiziție, deoarece continuarea precedentă este legată de selectorii originali. Gazda poate compara rezultatele, dar nu presupune aceeași generație fără verificare.

Lista `widening` propune aceste operații; nu le execută fără bugetul gazdei. Nici epuizarea unui buget, nici rankingul slab nu devine dovadă de imposibilitate.

## 9. Milioane și miliarde de fapte

Limita arhitecturală implementată este reală: modelul vede o colecție finită recuperată prin index, iar selecția unei cereri nu cere scanarea întregii baze globale. Testele acestui modul folosesc SQLite real și verifică un caz cu 1003 fapte, trei rezultate distincte și patru înregistrări examinate în cele două query-uri suprapuse. Acesta verifică protocolul și selectivitatea cazului, nu demonstrează performanța la un miliard de fapte.

La o bază distribuită mare, aplicația trebuie să furnizeze un backend care păstrează contractul: rutare către partiții după tenant/concept/cheie, indexuri adecvate, pagini limitate, identități canonice și un snapshot coerent. Adaptorul curent presupune un singur depozit logic și un singur token de snapshot. Nu implementează rutare între shards, snapshoturi distribuite sau un index vectorial global. Un serviciu extern le poate ascunde în același contract, cu propriile garanții și măsurători.

În browser, același adaptor folosește `createRemoteFactStore` și transportul SOP; SQLite rulează pe server. Modulul nu copiază baza în browser. În Node poate apela direct `openSqliteFactStore`. Separarea permite schimbarea backendului fără schimbarea algoritmului de ranking sau a circuitelor publice, dacă noul backend respectă contractul și bugetele.

## 10. Verificare

```sh
node --test tests/v7-relevance-store.test.mjs
```

Testele verifică query-uri SQLite și scoruri ale modelului antrenat, deduplicare, rotație, pagini goale, limite distincte, continuări legate de cerere/model/mapper, snapshoturi schimbate, cursor blocat, conflicte de identitate, rollback atomic al paginilor, timeout, transport SOP și intrări invalide. Compararea scorurilor folosește direct `rankCandidates` asupra colecției efectiv recuperate; nu înlocuiește modelul cu un clasament prestabilit.
