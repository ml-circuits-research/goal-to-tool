# Colectarea experienței și reantrenarea offline

## Ce devine o etichetă

Colectorul separă observația că un candidat a fost selectat de observația că a fost utilizat într-o dovadă verificată. Alegerea modelului nu devine propria sa țintă de antrenare. Această separare este necesară pentru a evita întărirea greșelilor inițiale.

| Observație | Date păstrate | Etichetă de antrenare |
|---|---|---|
| Lotul de candidați a fost adus din index | Scop, roluri, identități, grupul conversației | Niciuna |
| Modelul a ales top-k | Identitățile alese, versiunea modelului, politica | Niciuna |
| Verificatorul a stabilit scopul dintr-un suport | Premisele suportului și identificatorul verificatorului | Pozitivă, pentru suportul reverificat |
| Un candidat a fost respins de selecție | Candidatul rămâne în episod | Necunoscută |
| O căutare limitată a eșuat | Eveniment `unverified` | Niciuna |
| Un verificator specific domeniului confirmă un negativ de ranking | Certificatul extern și identitatea candidatului | Negativă, numai dacă verificatorul o confirmă |

O premisă care lipsește dintr-o anumită dovadă poate aparține unei dovezi alternative. În corpusul sintetic, eticheta `unused-in-this-verified-proof` este supervizare slabă pentru ordonare. În conversații, absența din top-k sau dintr-un răspuns nu este suficientă pentru o etichetă negativă.

## API-ul de colectare

`createEpisodeCollector` din [collection.mjs](../../src/intuition/collection.mjs) primește un identificator de sesiune și, opțional, funcția sincronă de verificare a suportului. Implicit folosește verificatoarele Horn/drum din distribuție. Limitele implicite sunt 1.000 de episoade, 512 candidați per episod, 10.000 de evenimente și un snapshot SOP de maximum 16 MiB.

| Metodă | Contract |
|---|---|
| `begin` | Primește `id`, `group`, `family`, `goal`, `candidates`. Copiază lotul; nu păstrează referințe mutabile din aplicație. |
| `select` | Primește identitatea episodului, `candidateIds`, `modelId`, `policy`. Înregistrează selecția și adaugă zero etichete. |
| `resolve` | Primește `supportIds`, opțional `negativeIds` și numele verificatorului. Reexecută verificarea înaintea adăugării etichetelor. |
| `exportText` | Emite un snapshot SOP complet, cu schema colecției și valori structurate semantic-goal. Verifică limita de octeți. |
| `loadCollection` | Reîncarcă snapshotul și validează structura; nu transformă o etichetă salvată în dovadă nouă. |
| `prepareTrainingEpisodes` | Reverifică suporturile, aplică spliturile persistente și exclude candidații fără etichetă din funcția de pierdere. |

Funcția de verificare primește episodul, suportul propus și negativele propuse. Trebuie să întoarcă `solved`, `complete`, `support` și, dacă domeniul le poate certifica, `verifiedNegatives`. Colectorul verifică faptul că identitățile întoarse există în episod și au fost cerute; un suport gol nu este înregistrat drept exemplu pozitiv în această versiune. Numele declarat al verificatorului este metadată: autoritatea vine din funcția configurată de aplicație.

Un callback care întoarce mereu succes ar corupe datele. Această funcție trebuie implementată dintr-un verificator independent — interpretul logic, un solver cu certificat, un test al rezultatului sau un evaluator uman documentat. Pentru alte semantici decât cele trei evaluate trebuie adăugat un asemenea verificator, împreună cu testele sale.

Formatul complet, efectiv generat, este [events.sop](../../data/intuition/collection-demo/events.sop). Antetul leagă două liste de valori, reprezentate prin fire `semantic-goal.info` cu conceptele `value-list`, `value-record`, `value-field` și `value-item`. Nu stochează texte serializate opace în locul circuitelor.

```sop
@collection intuition.collection format=1 session="offline_collection_example" sequence=3 episodes=$collection_value_1 events=$collection_value_702
```

Acest antet este un fragment; referințele sale sunt definite integral în fișierul exemplu. Schema închisă este în [data/intuition/schema.sop](../../data/intuition/schema.sop), iar reprezentarea valorilor reutilizează schema semantic-goal a proiectului.

Aplicația exportă și rotește colectorul la limite. Limita de evenimente se verifică înaintea modificării episodului; limita de octeți se verifică la export. Dimensiunea câmpurilor brute ale candidaților trebuie limitată la adaptorul de intrare. Snapshoturile sunt pentru stocarea controlată de aplicație; nu sunt semnate și nu autentifică autorul faptelor. Reverificarea logică verifică relația dintre premise și scop, nu autenticitatea premisei în lumea externă.

## Pregătirea seturilor fără contaminare

Grupul reprezintă o conversație ori o familie de probleme aproape identice. Toate episoadele aceluiași grup rămân în același split. Un registru SOP fixează alegerea pentru reantrenările ulterioare:

```sop
@group_a intuition.group name="conversation_a" split="train"
@group_b intuition.group name="conversation_b" split="validation"
@group_c intuition.group name="conversation_c" split="test"
```

Pentru grupurile noi, `prepareTrainingEpisodes` aplică o împărțire deterministă 80/10/10 pe hashul grupului. Registrul înghețat are prioritate. Identificatorii duplicat de episod sunt respinși. Rapoartele numără separat episoadele și grupurile distincte, iar scriptul de promovare folosește numărul grupurilor: mai multe mesaje ale aceleiași conversații nu devin eșantioane independente. Pentru date reale, gruparea trebuie făcută înaintea anonimizării și trebuie să reunească și duplicatele sau parafrazele aceleiași probleme. Un hash nu detectează singur duplicate semantice.

Fluxul executabil pentru exemplul livrat este:

```sh
node scripts/intuition-collect-demo.mjs
node scripts/intuition-prepare.mjs data/intuition/prepared-demo data/intuition/collection-demo/events.sop --groups models/intuition-relevance/groups.sop
```

Se obțin `episodes.sop`, `groups.sop` și `report.sop` în directorul de ieșire. Exemplul păstrează 12 premise verificate și 44 de candidați necunoscuți. Raportul spune deliberat `readyForBinaryTraining=false`: dintr-o singură soluție observată nu inventăm negative și nu avem o validare suficientă.

Înaintea antrenării, adaugă alte conversații ori probleme sintetice certificate, incluzând candidați greu de separat: același subiect dar altă polaritate, sursa corectă dar momentul greșit, cap de regulă potrivit cu corp nesatisfăcut, cale apropiată lexical care depășește costul și fapte care ajută o altă întrebare. Alege baza etichetei explicit. Un negativ de ranking nu este automat o afirmație falsă.

## O versiune nouă de model

După ce setul SOP are train, validation și test distincte și suficiente etichete:

```sh
node scripts/intuition-train.mjs data/intuition/retraining/episodes.sop models/intuition-relevance-v2 v2
node scripts/intuition-evaluate.mjs data/intuition/retraining/episodes.sop models/intuition-relevance-v2 v2
```

Primul script revalidează suporturile pozitive din train/validation și cere ambele clase în fiecare dintre aceste seturi. Etichetele negative dintr-un import rămân responsabilitatea verificatorului și a adaptorului de date care le-a produs. Scriptul folosește numai verificatoarele finite livrate pentru reverificarea suporturilor; corpusurile Lean sau alte logici necesită un adaptor și un verificator suplimentar. Al doilea script cere validation și test nevid și evaluează selecția cu aceleași verificatoare. Un model nou primește nume distincte, de exemplu `intuition-relevance-v2`, iar directoarele vechi rămân disponibile pentru revenire.

Rularea cu dataset și director custom scrie schema datelor în `MODEL_DIRECTORY/data-schema.sop`, schema modelului în `MODEL_DIRECTORY/schema.sop`, apoi grupurile, ponderile și rapoartele în același director. Nu rescrie datasetul de intrare sau `data/intuition/schema.sop` din distribuție. Validarea datasetului are loc înaintea scrierilor. Doar comanda implicită, fără argumente, regenerează artefactele v1 în locațiile lor livrate. Funcția offline `prepareIntuitionTraining` expune etapa validare/materializare fără a porni Python și este folosită de același CLI.

Raportul de evaluare compară modelul neuronal nou cu baseline-ul liniar antrenat în aceeași versiune. Pentru promovare în aplicație compară separat candidatul și modelul activ pe aceeași validare înghețată, la același buget. Funcțiile `evaluateDataset` și `evaluatePromotion` sunt disponibile pentru această orchestration. Nu compara scoruri obținute pe seturi sau limite diferite.

`evaluatePromotion` verifică minimumul de grupuri, recallul, acoperirea integrală a dovezii și absența acceptărilor false raportate. Latența, memoria și distribuția pe domenii trebuie verificate suplimentar de aplicație. Registrul `createModelRegistry` păstrează modelul activ, acceptă numai o decizie pentru acea versiune activă, înregistrează schimbarea și permite `rollback`. El nu antrenează în fundal și nu înlocuiește singur modelul după o conversație.

Gate-ul real pentru v1 este [promotion-v1.sop](../../models/intuition-relevance/promotion-v1.sop) și respinge modelul neuronal. Fișierele `synthetic-policy-decision.sop` și `synthetic-activation-history.sop` din demonstrația colecției testează separat mecanismul de activare/revenire cu metrici inventate explicit pentru test. Nu reprezintă o promovare susținută de performanțele v1.

## Autoînvățare din probleme cu rezolvări

O problemă cu o soluție dată poate produce date fără adnotare manuală numai dacă soluția este verificabilă. Rulează soluția, extrage dependențele certificate, adaugă distrageri compatibile cu aceeași schemă și construiește episoade noi în grupuri separate. Un agent de coding poate propune un generator, un tool sau o regulă; verificatorul și testele stabilesc dacă ele produc rezultate valide.

Preantrenarea nesupervizată a unor reprezentări poate folosi două vederi ale aceluiași circuit ori subgrafuri vecine. Ea nu furnizează singură eticheta „acest fapt este necesar acestei dovezi”. În v1 nu există un astfel de preantrenament: sunt folosite etichete sintetice din verificatoare independente. Extensia contrastivă este descrisă ca propunere în [arhitectură](architecture.md).
