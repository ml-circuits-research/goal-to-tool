# Tehnici umane de problem solving și decizii de implementare

Analiza de mai jos folosește lucrări primare pentru a identifica tehnici utile de proiectare. Corespondențele cu această bibliotecă sunt alegeri inginerești. Nu reprezintă o afirmație că arhitectura reproduce creierul sau că un catalog de operații dobândește automat înțelegerea umană.

## 1. Diferențe, operatori și subscopuri

Newell și Simon tratează rezolvarea simbolică prin generarea și examinarea structurilor candidate, folosind cunoașterea problemei pentru a ghida căutarea. Analiza mijloace–scopuri alege operatori în raport cu diferențe relevante dintre situație și scop; aceasta cere o reprezentare a domeniului și a operatorilor. Lucrarea subliniază necesitatea verificării comportamentului sistemelor construite, inclusiv a dificultăților combinatorii. Sursa este [Computer Science as Empirical Inquiry: Symbols and Search, 1976](https://www.contrib.andrew.cmu.edu/~kk3n/80-300/newell-simon1976.pdf), publicată în Communications of the ACM, 19(3), 113–126, [DOI](https://doi.org/10.1145/360018.360022).

În bibliotecă, diferența utilă este o obligație concretă încă nesusținută. O regulă poate produce o lemă intermediară; un tool poate calcula o închidere, elimina o valoare imposibilă dintr-un domeniu sau găsi un contraexemplu. Alegerea acelui pas trebuie legată de o frontieră explicită. Reducerea numărului de fire nu constituie singură progres: un rezultat intermediar poate introduce fapte noi și totuși reduce căutarea necesară.

Nu impunem că fiecare pas trebuie să micșoreze o funcție euristică. Uneori este necesară explorarea unei ramuri, ocolirea unui minim local sau retragerea unei ipoteze. Controlerul păstrează frontiera, dovezile și bugetul; verificatorul decide dacă scopul este îndeplinit.

## 2. Monitorizare și control metacognitiv

Nelson și Narens separă nivelul obiectului de un nivel care îi modelează starea. Monitorizarea transmite informație către meta-nivel, iar controlul schimbă activitatea nivelului obiectului. Autorii discută explicit faptul că auto-raportarea nu oferă automat o descriere veridică a proceselor interne. Sursa este [Metamemory: A Theoretical Framework and New Findings, 1990](https://sites.socsci.uci.edu/~lnarens/1990/Nelson%26Narens_Book_Chapter_1990.pdf), The Psychology of Learning and Motivation, 26.

Implementarea separă citirea dovezilor de modificarea cererii. `history.provenance`, `memory.trace-support` și `task.progress` monitorizează înregistrări explicite. `task.propose-revision`, `task.suspend` și `question.resolve` controlează starea de lucru prin operații versionate. Un text precum „cred că am rezolvat” nu poate înlocui suportul unei obligații. Reacția utilizatorului poate ghida schimbarea scopului, iar originalul și propunerea rămân inspectabile.

## 3. Analogie structurală și ipoteze

Gentner definește analogia prin corespondențe între structuri relaționale și distinge aceste corespondențe de simpla asemănare a atributelor. Relațiile și organizarea lor contează pentru inferențele candidate transferate între domenii. Sursa este [Structure-Mapping: A Theoretical Framework for Analogy, 1983](https://groups.psych.northwestern.edu/gentner/papers/Gentner83.2b.pdf), Cognitive Science, 7, 155–170, [DOI](https://doi.org/10.1207/s15516709cog0702_3).

Consecința pentru reprezentarea SOP este că un candidat relevant trebuie să păstreze roluri și relații, nu doar tokenuri comune. Un rezultat analogic este o propunere. El poate indica un tool, un subscop sau o ipoteză de testat; nu certifică transferul proprietății. Ramurile de ipoteze și comparația lor fac explicită această diferență. Echivalările de vocabular folosite la execuție trebuie declarate ori verificate independent de scorul de asemănare.

## 4. Învățarea procedurilor din trasee utile

Rosenbloom, Laird și Newell descriu chunking-ul ca dobândirea unor producții care rezumă rezultate de subscop. Condițiile relevante pot fi identificate urmărind înapoi traseele care au contribuit la rezultat; producțiile care schimbă doar preferințele influențează eficiența, nu justificarea rezultatului. Sursa este [The Chunking of Skill and Knowledge, 1987](https://iiif.library.cmu.edu/file/Newell_box00009_fld00565_doc0003/Newell_box00009_fld00565_doc0003.pdf), manuscris în arhiva Carnegie Mellon. Articolul anterior este [Chunking in Soar: The Anatomy of a General Learning Mechanism, 1986](https://mlanthology.org/mlj/1986/laird1986mlj-chunking/), [DOI](https://doi.org/10.1023/A:1022639103969).

În această arhitectură există două ținte de învățare distincte. Traseul verificat poate furniza exemple pentru relevanță și prioritizare. Separat, un coding agent poate extrage un algoritm sau o procedură repetabilă într-un tool cu contract și teste. O euristică învățată care ordonează căutarea nu devine regulă de deducție. O macroprocedură nouă trebuie să păstreze condițiile necesare rezultatului, nu doar o secvență care a funcționat o dată. Această revizie nu implementează compilarea automată completă a producțiilor Soar.

## 5. Reprezentări care schimbă costul căutării

Larkin și Simon arată că reprezentări cu aceeași informație pot avea costuri diferite de acces și inferență. Organizarea externă poate face relații necesare imediat accesibile și poate evita recomputarea lor. Sursa este [Why a Diagram Is (Sometimes) Worth Ten Thousand Words, 1987](https://mechanism.ucsd.edu/bill/teaching/F12/cs200/Readings/larkin.whyadiagramissometimesworth.1987.pdf), Cognitive Science, 11, 65–99.

Pentru motor, consecința practică este normalizarea relațiilor și păstrarea unor structuri de lucru potrivite algoritmului: liste de adiacență pentru grafuri, domenii pentru CSP, indexuri pe roluri pentru fapte și suporturi pentru concluzii. Un tool care construiește o astfel de reprezentare poate contribui fără să producă încă răspunsul final. Un scor neuronal este util după o selecție structurală eficientă; evaluarea tuturor miliardelor de fapte la fiecare tură nu este justificată de această analogie.

## 6. Procesare rapidă și verificare deliberată

Evans și Stanovich apără o distincție între procese autonome care produc răspunsuri implicite și procese care susțin raționament ipotetic cu solicitare mai mare a memoriei de lucru. Ei discută o familie de teorii, nu un model unic obligatoriu. Sursa este [Dual-Process Theories of Higher Cognition: Advancing the Debate, 2013](https://journals.sagepub.com/doi/10.1177/1745691612460685), Perspectives on Psychological Science, 8(3), 223–241.

Aici, analogia funcțională este între propunerea rapidă de candidați și verificarea lor explicită. `intuition-relevance` poate ordona fapte, reguli sau pași; raționamentul simbolic verifică tipurile, premisele, restricțiile și rezultatul. Compunerea unor tooluri algoritmice poate fi rapidă fără a fi neuronală. Prin urmare, „System 1” nu este o definiție tehnică suficientă pentru a decide ce trebuie antrenat.

## 7. Ce trebuie să măsoare evaluarea

| Întrebare | Dovada necesară |
|---|---|
| Pasul intermediar ajută? | Aceeași problemă și același buget, cu și fără acel pas; rezultat verificat, expandări și timp. |
| Selecția a găsit premisele utile? | Recall pentru suporturile verificate și rezolvabilitatea după selecție; nu doar scor de clasificare. |
| Metacogniția reflectă execuția? | Raportul corespunde obligațiilor și observațiilor acceptate, inclusiv după invalidări. |
| O ipoteză a fost confundată cu adevărul? | Nicio ramură ipotetică nu produce un fapt confirmat fără verificarea prevăzută. |
| O întrebare ajută utilizatorul să continue? | Alternativele sunt circuite concrete și valide; alegerea produce diferența descrisă. |
| Învățarea este generalizare? | Probleme/conversații separate între antrenare și test, plus ablații și cazuri negative. |

Aceste criterii sunt propunerea inginerească a proiectului. Ele permit evaluarea contribuției fiecărui mecanism fără a deduce competența generală din numărul toolurilor sau din numele unei teorii cognitive.
