# Review și consolidare v7

## Rezultatul livrat

V7 adaugă o bibliotecă implicită de **100 de implementări**, compunere prin contractele existente, workspace conversațional, căutare reluabilă, un model de relevanță antrenat efectiv și infrastructură pentru feedback și reantrenare offline. **100/100 cazuri de integrare trec**, prin 131 de apeluri reale. Algoritmii nu sunt răspunsuri pregătite pentru identificatorul testului.

Codul, schemele, catalogul, modelele și datele sunt în pachet. Documentația umană este numai în `docs/`. Cererile, observațiile, raportarea, modelul, datasetul și checkpointurile publice folosesc SOP. Schema upstream semantic-goal rămâne cea fixată prin hash în proiect.

## Defecte găsite și remediate

| Defect confirmat | Schimbare | Verificare |
|---|---|---|
| AC-3 nu reprograma corect arcele când existau mai multe constrângeri pe aceeași pereche | Propagare corectă pentru toate relațiile afectate | Comparare cu enumerarea atribuirilor finite |
| Un rezultat limitat putea folosi formulări negative prea ferme | `partial`, proprietăți `unknown`, limite și certificate distincte | Horn, CSP, grafuri, abducție |
| Răspunsul rendererului putea fi confundat cu rezolvarea problemei | Stare exterioară `progress` și SOP `thinking.response` | Căutare în mai multe ture, inclusiv restart |
| O corecție conversațională putea lăsa o citire reutilizabilă | Revizie în precondiții și invalidarea chitanțelor citirilor | read → write → read → trace, cu valoarea nouă |
| O mapare de retrieval pierdea polaritatea unei premise | `sign` canonic, mapare explicită, verificare față de premisele originale | Negația țintei nu o dovedește; indiciile `known` nu devin fapte |
| Câștigul informațional accepta duplicate în aceeași partiție | Validarea acoperirii, disjuncției, unicității și aritmeticii finite | Partiții invalide respinse |
| Muchiile paralele puteau produce frontieră invalidă la reluare | Aceeași convenție a costului minim în căutare și verificator | Frontieră mică, muchii paralele, restart |
| Restartul schimba taskul activ pentru `Continue` | Persistența identificatorului activ | Două joburi, continuarea celui selectat |
| Secvența joburilor putea permite suprascrierea unui ID | Validarea contoarelor și unicității înainte de commit | Snapshot inconsistent respins atomic |
| Checkpointul/callbackurile puteau consuma timpul înaintea dispatchului | Recontrol înainte de apel și retragerea rezervării neexpediate | Zero apeluri după expirare; efect incert păstrat și reconciliat |
| Validarea număra episoadele unei conversații drept grupuri independente | Grupuri distincte în metadate, evaluare și gate | Două episoade dintr-un grup nu satisfac pragul de două grupuri |
| Încărcarea catalogului repeta traversări și validări pe fiecare tură | Index de ownership și catalog pregătit, cu instanțe izolate | O politică sau tranziție modificată într-un run nu contaminează alt run |

Reviewul motorului și testarea skillurilor au fost făcute separat de implementarea componentelor respective. Rezultatele exacte ale suitei finale sunt în [raportul verificării](verification.md) și în [ieșirea testelor](test-output.txt).

## Cât de general este mecanismul verificat

Același executiv rezolvă obiective despre logică, calcule, grafuri, constrângeri, decizii și discuție. El leagă premise și rezultate declarate, selectează apelul următor, validează observația și reevaluează obligațiile. Compozițiile demonstrate includ Horn în trei pași, CSP în trei pași, actualizare probabilistică urmată de alegerea acțiunii și citiri conversaționale după modificarea stării.

Generalitatea algoritmului de compunere este distinctă de acoperirea semantică a catalogului. Funcția nouă trebuie să aibă contract, binding și cunoaștere despre inputuri/efecte. Un coding agent poate produce aceste artefacte din cod și documentație și le poate testa înainte de înregistrare. Catalogul implicit nu pretinde o înțelegere automată a oricărui concept nou.

Pentru chat, istoricul poate fi interogat și workspaceul poate fi revizuit. Un task arhivat nu devine o instrucțiune prin simpla citire. Corecțiile, ipotezele și faptele acceptate au stări diferite. Continuarea reluabilă livrată este pentru căutarea de drum; alte solvere își pot expune continuări proprii prin aceeași graniță de observații.

## Ce demonstrează modelul antrenat

Modelul are 817 parametri și rulează în JavaScript pe CPU. Datele conțin 570 de probleme sintetice, în trei familii de verificare. MLP-ul și baseline-ul liniar au aceleași rezultate pe test la buget 24: recall 96,53%, scopuri verificate 79,17%. Coridorul simbolic puternic are alt compromis și câștigă pe validarea mai puțin adâncă. Gate-ul respinge promovarea MLP-ului peste baseline-ul liniar curent.

Rezultatul util este demonstrarea infrastructurii complete și a faptului că selecția premiselor schimbă proporția problemelor rezolvate sub același buget. Nu este o demonstrație de superioritate universală a rețelei. [Raportul de antrenare](../intuition/training.md) păstrează baselines, splituri, cazuri negative și delimitarea caracteristicilor construite simbolic.

## Scalare observată

Testul cu **1.000.000 de fapte** folosește SQLite real, catalogul de 100 de tooluri, un selector explicit de problemă, modelul neuronal și trei apeluri de demonstrație Horn. A recuperat 56 de candidați, a selectat 24 și a verificat independent dovada. Mediana traseului complet a fost 105,673 ms, cu șase probe după două încălziri, pe mediul documentat.

Această probă verifică un workload selectiv, cu index potrivit. Ea nu măsoară o sursă de miliarde de fapte, mii de utilizatori concurenți ori interogări fără ancore. [Raportul de performanță](performance-v7.md) separă costurile, iar [arhitectura retrievalului](../architecture/relevance-at-scale.md) explică ce rămâne responsabilitatea backendului extern.

## Extensii pregătite pentru dezvoltare

Skillul existent `sop-add-knowledge` este extins pentru diagnosticarea capabilităților lipsă, tooluri cognitive, continuări și dovezi. `sop-train-intuition` ghidează selecția surselor, adaptoarele, etichetarea verificată, separarea pe conversații și evaluarea/promovarea offline. Procedura este exercitată pe o funcție nouă de medie ponderată și pe un jurnal de feedback real al demonstrației; raportul este în [integrarea independentă](../knowledge/weighted-mean-integration.md).

Extensiile ulterioare se validează cu propriile contracte și cazuri. Pentru corpusuri externe, păstrează proveniența, versiunea schemei, licența și hashurile sursei. Pentru date de conversație, păstrează numai materialul autorizat de aplicație și separă grupurile înaintea antrenării. Pentru un formalism nou, adaugă mai întâi verificatorul și abia apoi etichetele de învățare.
