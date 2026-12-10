# Arhitectura selecției relevanței

## 1. Locul modelului în buclă

O bază de miliarde de fapte nu este transmisă modelului la fiecare cerere. Un index selectează întâi un lot finit, după concepte, identități, roluri, surse și frontiera obligațiilor curente. Modelul ordonează acel lot. Executivul verifică premisele și rezultatele, iar un eșec de dovadă poate cere lărgirea lotului sau alt query.

`createCandidateIndex` este o implementare de referință pentru loturi locale. Construiește liste inverse de identități și efectuează o explorare cu limite de vecini, salturi și candidați examinați. Testul adaugă 10.000 de fapte fără legături cu scopul și verifică faptul că retrievalul nu le scanează. Indexul este construit integral în memorie; acesta nu este backendul pentru un miliard de fapte. În aplicație, aceeași graniță poate fi alimentată de `knowledgeStore` și indexurile nominale deja existente.

Filtrele obligatorii — sursă permisă, prospețime, acces, polaritate și compatibilitate de tip — sunt aplicate de componentele simbolice. Rankingul nu are voie să le relaxeze. De asemenea, o selecție top-k nu poate fi folosită pentru a demonstra o afirmație universală ori absența unui rezultat din întreaga sursă.

## 2. Ce calculează v1

`features.mjs` construiește 32 de caracteristici bounded, identice în antrenare și inferență: suprapunere lexicală, identități comune, roluri, potrivirea capului cu ținta, disponibilitatea aparentă a premiselor, tipul candidatului, costul, polaritatea și proximitatea în graful lotului. Distanțele înainte/înapoi sunt limitate la patru muchii. Pentru o regulă cu mai multe premise, graful relaxat ignoră conjuncția în timpul calculului distanței; verificatorul Horn o aplică ulterior.

Modelul primește deci deja caracteristici structurale produse simbolic. Nu învață analiza limbajului, descoperirea grafului sau semantica predicatelor de la zero. Învață o funcție numerică de ranking peste acest profil. Identificatorul candidatului, splitul, familia generatorului, eticheta și lista dovezilor nu sunt caracteristici. Testele schimbă aceste câmpuri și redenumesc entitățile, verificând păstrarea reprezentării.

Rețeaua este un MLP cu 32 intrări, 24 de unități `tanh` și o ieșire sigmoid: `32×24 + 24 + 24 + 1 = 817` parametri. Scorul este folosit pentru ordonare; nu este o probabilitate calibrată a adevărului. Încărcătorul SOP verifică forma matricei, versiunea caracteristicilor, unicitatea rândurilor și valorile finite. Modelul are versiune explicită și rămâne fix pe durata unei execuții.

Calculul este portabil în Node și browser, fără biblioteci de inferență. Datele unui lot sunt traversate pentru a construi indexurile locale de vecinătate, apoi fiecare candidat primește vectorul său și scorul MLP. Costul este legat de lotul furnizat, nu de întreaga bază. Sortarea finală este stabilă; candidații cu același scor păstrează ordinea inițială.

## 3. De ce există și un selector simbolic puternic

Baseline-ul `symbolic-corridor` folosește aceleași distanțe de patru salturi. O regulă/muchie are prioritate când toate sursele sale sunt accesibile înainte și destinația sa poate ajunge înapoi la țintă; o afirmație are prioritate dacă intră în frontiera inversă. Polaritatea negativă este separată, iar costul rafinează ordinea.

Acest baseline evită o comparație artificial favorabilă rețelei. El câștigă pe validarea scurtă și pierde mult la creșterea adâncimii; modelul învățat are alt compromis. Ambele pot omite o premisă esențială. Criteriul pentru aplicație este rata scopurilor efectiv demonstrate sub buget și păstrarea dovezilor necesare, nu doar scorul mediu al candidaților.

## 4. Extensia recomandată pentru corpusuri mari

O etapă următoare poate avea un encoder de fapte și unul de scopuri, antrenate contrastiv. Faptele se encodează offline sau la modificare; scopul se encodează online. Un vector de 64 de componente poate combina conceptul, rolul și valoarea, în locul unui simplu șir de cuvinte. Un vocabular hash de 16.384 de elemente cu embeddings de 32 de componente ar avea aproximativ 524.288 de coeficienți înaintea proiecției. Acesta este un proiect propus, nu modelul antrenat în această livrare.

Retrievalul vectorial ar produce candidați suplimentari, reuniți cu candidații simbolici obligatorii, apoi un reranker structural ar ordona lotul. Identitățile, versiunile și sursele trebuie să rămână atașate vectorilor. Ștergerile și schimbările de semantică invalidează embeddings și rezultate cache. Un ANN poate pierde vecini relevanți; mecanismul de lărgire și controlul exhaustivității rămân necesare. [Documentația Faiss](https://faiss.ai/) și [tipurile de index](https://github.com/facebookresearch/faiss/wiki/Faiss-indexes) descriu schimburile între memorie, viteză și precizie pentru astfel de backenduri.

Ca simplu calcul de capacitate, un miliard de vectori de 64 de numere float32 ar ocupa 256 GB numai pentru valorile brute, înaintea identificatorilor și indexului. Reducerea la un octet per componentă ar însemna 64 GB brute. Aceste numere nu sunt măsurători ale proiectului. Backendul, compresia și distribuția trebuie alese după workload; browserul poate păstra un cache local și folosi un serviciu SOP pentru corpusul global.

## 5. Legătura cu euristicile de rezolvare

Selecția premiselor și selecția acțiunilor sunt sarcini diferite. Prima estimează ce informație poate contribui la scop. A doua poate estima progresul, costul rămas sau valoarea unei întrebări. O viitoare rețea de politică ar trebui să învețe din tranziții verificate și costuri reale, cu evaluare distinctă. Scorul actual nu este o euristică admisibilă pentru A* și nu justifică o garanție de optimalitate.

Rețeaua poate ghida ordinea explorării, iar verificatorul stabilește ce s-a obținut. Când lotul este insuficient, răspunsul corect este „nu s-a stabilit din selecția curentă”, urmat de lărgire sau clarificare. Înregistrarea acestui rezultat oferă date despre utilitatea selecției fără a transforma eșecul unei căutări limitate într-o etichetă de falsitate.
