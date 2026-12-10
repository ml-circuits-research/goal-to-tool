# Extensie independentă: media ponderată și pregătirea unei iterații offline

Această integrare aplică skillurile personale `sop-add-knowledge` și `sop-train-intuition` la două sarcini verificabile. Funcția existentă [weightedMean](../../examples/learning-extension/weighted-mean.mjs) este accesibilă prin plannerul și bindingurile reale, iar colecția existentă este pregătită pentru analiză fără modificarea ponderilor, spliturilor înghețate sau datelor sursă. **Colecția nu este pregătită pentru antrenare ori promovare.**

## 1. Contractul sursei și decizia de integrare

[Documentația sursei](weighted-mean-source.md) și implementarea definesc o operație pură, sincronă, `weightedMean(samples)`. Media calculată este `sum(value × weight) / sum(weight)`, prin operațiile `Number` din JavaScript. Nu este un estimat al incertitudinii statistice și nu este aritmetică rațională exactă.

| Element | Semnificație păstrată de integrare |
|---|---|
| `samples` | Listă ordonată de 1–10.000 de recorduri; nu există valoare implicită. |
| `value` | Număr finit; toate valorile trebuie interpretate în aceeași unitate de către aplicație. Adaptorul nu deduce ori convertește unități. |
| `weight` | Număr finit nenegativ, interpretat drept pondere relativă fără unitate; zero este permis pentru un eșantion. |
| `mean` | Valoarea efectiv întoarsă de sursă, în unitatea valorilor. |
| `weightSum` | Suma efectivă a ponderilor; trebuie să fie finită și strict pozitivă. |
| `count` | Numărul tuturor eșantioanelor, inclusiv cele cu pondere zero. |
| `TypeError` | Listă lipsă/nevalidă, dimensiune nevalidă, valori nefinite sau ponderi negative. |
| `RangeError` | Sumă a ponderilor nulă ori overflow al sumei ponderilor sau al sumei ponderate. |
| Efecte și repetare | Nu există acces la fișiere, rețea, conturi ori memorie conversațională. Repetarea este sigură pentru aceeași intrare. |
| Anulare | Sursa nu primește semnal și nu poate fi preemptată în interiorul buclei sincrone. Limita de 10.000 de rânduri rămâne aplicabilă. |

Schimbarea necesară este un contract de tool și un adaptor de interfață. Nu este necesară o regulă logică nouă, o modificare a plannerului sau un import în SQLite. Blocul de import `knowledge validate/preview/import/check` din skill se aplică pachetelor de fapte; această sarcină nu pretinde că a importat un asemenea pachet. Metadatele mici `cognitive-capability` sunt generate de compilatorul existent.

## 2. Descriere, binding și apel: trei niveluri distincte

[application.mjs](../../examples/learning-extension/application.mjs) declară două definiții de aplicație:

| Definiție | Intrare | Premisă | Rezultat |
|---|---|---|---|
| `learning.weighted-mean` | Record cu `samples: Records` | Nicio premisă externă | Rezultatul funcției originale, într-un envelope observat. |
| `learning.weighted-mean.compare` | Același record, cu `threshold: number` | Rezultat complet și utilizabil al primului tool pentru exact aceeași intrare | `below`, `equal` sau `above`, derivat din valoarea confirmată și prag. |

Aplicația construiește `[...defaultTools, ...learningExtensionTools]` și folosește numai `buildToolCatalog`, `registerToolDefinitions`, `cognitiveRequest` și `runAgent`. Biblioteca implicită rămâne la **100 de definiții**; catalogul acestei aplicații are **102**. Raportul [binding-inspection.sop](../../runs/skill-forward/extension/binding-inspection.sop) confirmă 102 bindinguri disponibile și zero probleme.

Compilatorul reutilizează `cognition-result`, `tool.need`, `tool.provide`, `tool.observe`, `goal.intent` și `goal.want`. Condiția de satisfacere cere un receipt cu toolul solicitat, **intrarea completă egală cu cea cerută**, `status="ok"` și `complete=true`. Astfel, un rezultat calculat pentru alte ponderi nu poate satisface o cerere nouă. Recordul complet este păstrat conservator, inclusiv pragul în cererile compuse; nu se introduce o echivalență între intrări diferite pentru optimizarea reutilizării.

Bindingul generic transmite recordul de parametri, identitatea operației și semnalul către wrapperul înregistrat. `evaluateWeightedMean` apelează efectiv `weightedMean(input.samples)`. Nu reimplementează formula. Excepțiile documentate devin observații `invalid`, `complete=false`; o altă excepție este propagată. Identitatea operației păstrează proveniența apelului, fără a pretinde existența unui jurnal de reconciliere în funcția pură.

Consumatorul citește `context.evidence.mean`. Nu recalculează media din eșantioane. Plannerul îi furnizează valoarea observată a predecesorului prin parametrul generat `evidence_mean`. Un predecesor indisponibil sau un rezultat `invalid` împiedică executarea comparației. Egalitatea numerică folosește comparația JavaScript exactă a valorilor binary64, fără toleranță implicită.

Artefactele exacte sunt separate: [contracte](../../runs/skill-forward/extension/catalog/tools.sop), [bindinguri](../../runs/skill-forward/extension/catalog/bindings.sop), [metadate](../../runs/skill-forward/extension/catalog/knowledge.sop), [manifest](../../runs/skill-forward/extension/catalog/manifest.sop) și circuite efective pentru fiecare cerere. Toate rămân SOP.

## 3. Cerere compusă și verificare independentă

[Cererea completă](../../runs/skill-forward/extension/composed-above/request.sop) este un circuit `semantic-goal.task` pentru `learning.weighted-mean.compare`. Inputul conține eșantioanele `(10, 1)` și `(20, 3)`, plus pragul `17`. Recordurile și lista folosesc carrier-ele `value-record`, `value-list`, `value-field` și `value-item` ale limbajului existent.

Plannerul produce două apeluri: `learning.weighted-mean`, apoi `learning.weighted-mean.compare`. Prima funcție întoarce `mean=17.5`, `weightSum=4`, `count=2`. A doua primește exact această valoare confirmată și întoarce `relation="above"`. [Apelurile efective](../../runs/skill-forward/extension/composed-above/calls.sop), [prima observație](../../runs/skill-forward/extension/composed-above/observations/1.sop) și [a doua observație](../../runs/skill-forward/extension/composed-above/observations/2.sop) permit inspectarea argumentelor și provenienței.

[Verificatorul numeric independent](../../examples/learning-extension/verification.mjs) nu importă funcția sursă. Pentru exemplele cu valori și ponderi întregi sigure, calculează produsele și sumele exact cu `BigInt`, apoi compară rezultatul observat cu raportul matematic. Testul respinge explicit o implementare care ar ignora ponderile. Exemplul nou `(-7, 2), (13, 5), (4, 3)` are numărătorul `63`, numitorul `10` și media `6.3`.

| Verificare | Rezultat observat |
|---|---|
| Media inițială, date noi, ponderi schimbate, rând cu pondere zero | 4 cereri rezolvate, câte un apel. |
| Comparațiile `above`, `equal`, `below` | 3 cereri rezolvate, câte două apeluri; premisa transmisă coincide cu observația confirmată. |
| Listă goală, pondere negativă, valoare nenumerică | `TypeError` clasificat; `tool_stopped`, fără succes. |
| Sumă nulă, overflow | `RangeError` clasificat; `tool_stopped`, fără succes. |
| Comparație cu premisă eșuată | Numai primul tool este apelat; comparația nu are rezultat fabricat. |
| `samples` lipsă sau tipul listei greșit | `blocked`, zero apeluri native. |

[Demonstrația](../../runs/skill-forward/extension/summary.sop) are **15/15 cazuri verificate și 16 apeluri**. [Testele dedicate](../../tests/v7-extension-skill.test.mjs) verifică suplimentar ponderi fracționare, nemodificarea intrării, respingerea reutilizării unui receipt cu alte ponderi, lipsa furnizorului, consumarea efectivă a premisei, limitele 10.000/10.001, erori neclasificate și reverificarea etichetelor colectate. Verificarea a trecut cu 24 de teste, dintre care 15 sunt subcazurile demonstrației. Aceste rezultate nu constituie un benchmark de volum ori o garanție de precizie pentru toate intrările IEEE-754.

## 4. Colecția pregătită: conținut și proveniență

Intrarea este [events.sop](../../data/intuition/collection-demo/events.sop), sesiunea `offline_collection_example`, cu trei evenimente: deschidere, selecție și verificare. Hashul SHA-256 este `6dba631dc3410423fcb43e95f39aea7e4ea863d73aa7c32295a944c2e8a1d2df`. [Snapshotul păstrat](../../runs/skill-forward/intuition/source/events.sop) și [manifestul conversiei](../../runs/skill-forward/intuition/source-manifest.sop) identifică exact datele folosite. Originea este generatorul local; mențiunea `project-generated` descrie proveniența și nu adaugă o licență de distribuire absentă din sursă. Nu a fost importat un corpus extern.

Scriptul existent `intuition-prepare.mjs` a fost executat cu registrul înghețat de grupuri. Rezultatele sunt [episodes.sop](../../runs/skill-forward/intuition/prepared/episodes.sop), [groups.sop](../../runs/skill-forward/intuition/prepared/groups.sop) și [report.sop](../../runs/skill-forward/intuition/prepared/report.sop).

| Split pregătit | Episoade/grupuri | Pozitive | Negative | Necunoscute |
|---|---:|---:|---:|---:|
| Train | 1/1 | 12 | 0 | 44 |
| Validation | 0/0 | 0 | 0 | 0 |
| Test | 0/0 | 0 | 0 | 0 |

Episodul `unassigned_horn_fork_1` are 56 de candidați și un scop Horn pozitiv finit. Cele 12 etichete pozitive au fost reverificate. Toate cele 570 de intrări înghețate au rămas identice; grupul nou a primit determinist `train`, iar registrul de ieșire conține 571 de intrări. Cele 44 de necunoscute rămân în lot, fără a intra în pierderea de antrenare.

[Controlul integrității](../../runs/skill-forward/intuition/input-integrity.sop) a comparat 31 de fișiere protejate: datele existente, artefactele modelelor, catalogul implicit și funcția sursă. Toate au rămas identice la nivel de octeți pe durata pregătirii. Nicio pondere și niciun split livrat nu au fost înlocuite.

## 5. Diagnostic concret al selecției

Selecția originală a modelului `intuition-relevance-v1` conține 24 de candidați, incluzând toate cele 12 premise ale dovezii. Reluarea păstrează ordinea selecției, verifică din nou dovada și nu transformă ceilalți candidați în negative. Colecția nu înregistrează query-ul inițial de retrieval ori limita explicită a verificatorului; aceste valori nu au fost inventate.

Pentru diagnostic, [metricile separate](../../runs/skill-forward/intuition/diagnostic-metrics.sop) compară metodele pe același episod și aceleași bugete. Acestea sunt rezultate pe **un singur grup de train**, nu validare reprezentativă și nu o nouă expunere a setului de test pentru alegerea modelului.

| Selector | Recall al suportului la 12 | Scop verificat la 12 | Recall la 24 | Scop verificat la 24 |
|---|---:|---:|---:|---:|
| Aleator, seed fix | 16,67% | Nu | 41,67% | Nu |
| Lexical | 50,00% | Nu | 66,67% | Nu |
| Simbolic local | 8,33% | Nu | 25,00% | Nu |
| Coridor simbolic | 91,67% | Nu | 100,00% | Da |
| Liniar antrenat | 58,33% | Nu | 100,00% | Da |
| MLP antrenat | 58,33% | Nu | 100,00% | Da |

La buget 12, MLP-ul omite cinci premise necesare, deși toate sunt prezente în lot. Aceasta este o limitare de ranking în replay-ul redus, nu dovada unui retrieval incomplet și nici etichetă de falsitate pentru premise. La 24, dovada este completă. Recallul suportului în lotul furnizat este 100%; recallul față de o sursă externă mai mare nu poate fi măsurat din acest log. Numărul de operații depinde și de ordinea candidaților; mai puține operații într-o încercare nereușită nu sunt raportate ca accelerare.

## 6. Decizia de readiness și pașii următori

[Raportul](../../runs/skill-forward/intuition/readiness.sop) păstrează `readyForTraining=false`, `readyForEvaluation=false` și `trainedModels=0`. Trainerul curent a fost executat într-o copie temporară izolată, identică la nivel de cod. A ieșit cu codul 1 și mesajul `Training and validation each require independently labelled positive and negative examples`, înainte de fit; nu a produs ponderi. Hashul trainerului și cel al datasetului sunt reținute în raport. Nu s-a executat o evaluare de promovare fără model și seturi valide.

Pașii necesari pentru o iterație reală sunt:

1. **Colectarea unor grupuri noi și independente.** Păstrează împreună conversațiile, corecțiile și variantele apropiate. Reutilizează registrul pregătit, fără realocarea celor 570 de grupuri existente. Îngheață validarea reprezentativă și testul înaintea experimentelor; gate-ul existent cere implicit cel puțin 20 de grupuri de validare, iar această cerință minimă nu demonstrează singură reprezentativitatea.
2. **Instrumentarea retrievalului aplicației.** Înregistrează query-ul, snapshotul și versiunea sursei, limitele de candidați și lucru, ordinea selecției și rezultatul verificatorului. Separă premisele absente din lot de premisele prezente dar excluse. Stabilește limite pentru câmpurile brute și rotește colecțiile la limitele documentate.
3. **Negative cu justificare explicită.** Candidații nealeși sau nefolosiți într-o singură dovadă nu devin automat falsuri. Un checker configurat trebuie să confirme negativele ori să documenteze exact o supervizare slabă de tip „nefolosit în această dovadă”. Păstrează necunoscutele în afara pierderii. Reverifică după corecții și schimbări de sursă.
4. **Adaptor și verificator pentru un domeniu nou.** Verificarea numerică de mai sus validează integrarea toolului; nu produce automat etichete de relevanță. Pentru episoade despre media ponderată trebuie păstrate intrarea, unitățile, versiunile și dependențele efective, cu un checker sincron al aplicației. Schema și trainerul livrate pentru Horn/drumuri/limite nu reprezintă nativ semantica arbitrară a toolurilor. Nu transforma această problemă în atomi Horn fără o conversie justificată.
5. **Date suficiente și controale de contaminare.** Train și validation trebuie să aibă ambele clase reverificate; evaluation trebuie să aibă validation și test nevid. Verifică identități, grupuri, variante, polaritate și leakage de etichete/soluții. Pentru negative ori un domeniu nou, folosește `prepareTrainingEpisodes(..., {verifySupport: checker})`; CLI-ul standard nu expune un argument pentru injectarea acestui checker.
6. **Fit, comparație și decizie distinctă.** Abia după aceste condiții, antrenează într-un director și cu o versiune noi. Compară aleator, lexical, simbolic, liniar și MLP pe aceleași loturi și bugete. Compară separat candidatul cu modelul activ pe validarea înghețată, incluzând acoperirea dovezii, soluții verificate, acceptări invalide, latență și memorie. Păstrează decizia SOP și testează rollback înaintea unei activări autorizate. Rezultatul v1 rămâne o respingere a promovării MLP față de baseline-ul liniar; acest episod nu schimbă acea concluzie.

## 7. Reproducere și evaluarea utilizabilității skillurilor

Comenzile executate pentru această integrare, din rădăcina proiectului:

```sh
node examples/learning-extension/demo.mjs
node examples/learning-extension/prepare-intuition.mjs
node --test tests/v7-extension-skill.test.mjs tests/v7-intuition.test.mjs
node scripts/verify-package.mjs
```

Wrapperul de pregătire invocă efectiv:

```sh
node scripts/intuition-prepare.mjs runs/skill-forward/intuition/prepared data/intuition/collection-demo/events.sop --groups models/intuition-relevance/groups.sop
```

[commands.sop](../../runs/skill-forward/intuition/commands.sop) păstrează comanda de pregătire, stdout/stderr și respingerea trainerului. Proba trainerului copiază runtime-ul fără modificări, execută CLI-ul în izolare și elimină copia după raportare. Nu relansează demonstrația de colectare peste sursa originală.

[Jurnalul verificărilor](../../runs/skill-forward/checks.sop) păstrează ieșirile efective ale testelor și auditului pachetului. Rularea comună a trecut **40/40 de teste**, cu zero eșecuri. Auditul pachetului a trecut și a confirmat schema upstream nemodificată, absența JSON public și păstrarea documentației sub `docs/`. Suita existentă `v7-intuition.test.mjs` citește corpusul înghețat pentru regresii; această expunere este înregistrată prin comanda din jurnal și nu a fost folosită pentru alegerea ori ajustarea unui model.

Skillul de adăugare a cunoașterii a oferit API-urile corecte, obligația unui rezultat observat, limita de 100 de tooluri implicite și distincția dintre dependența de aceeași intrare și joinurile arbitrare. Skillul de training a anticipat corect cele 12 pozitive, 44 necunoscute și blocajul de readiness. Au fost identificate următoarele fricțiuni:

- La prima lectură lipsea `docs/default-tools/extending.md`, deși README îl indica. Ghidul a fost adăugat de echipa proiectului în timpul acestei verificări; [legătura este acum disponibilă](../default-tools/extending.md).
- Trainerul inițial scria schema în `data/intuition/schema.sop` chiar cu un director custom. Echipa proiectului a corectat izolarea și a mutat validările înaintea scrierilor. Proba reținută folosește versiunea corectată; această integrare nu a modificat motorul sau trainerul.
- Distribuția nu conține `AGENTS.md` în rădăcină, deși skillul recomandă citirea sa. Au fost folosite instrucțiunile sesiunii, documentația existentă și modulele reale. Nu a fost introdus un fișier de documentație în afara `docs/`.
- Câmpul CLI `readyForBinaryTraining` verifică numai existența globală a celor două clase. Nu substituie verificarea claselor pe split și a reprezentativității; raportul acestei integrații le evaluează separat.
- Exemplele de comenzi ale skillului nu oferă un parametru CLI pentru un checker nou de negative. API-ul de pregătire îl permite, dar un adaptor de aplicație trebuie să-l furnizeze explicit. Această limită este relevantă pentru următoarea iterație, nu un motiv de a inventa etichete.

Fișierele skillurilor, funcția originală și biblioteca implicită nu au fost editate de această integrare. Nu există JSON public, import extern, antrenare în fundal sau promovare implicită.
