# Review v8: fluența conversației și inputul imperfect

## Verdictul și domeniul verificării

V8 este potrivit pentru un demo de chat în domeniile ale căror intenții, fapte și tooluri sunt descrise. Reviewul a urmărit traseele incomplete și întrerupte ale dialogului, presupunând o traducere din limbaj natural în semantic-goal. Nucleul păstrează planificarea simbolică și cele 100 de tooluri; nu introduce un LLM ascuns pentru a compensa lipsa semanticii declarate.

Evaluarea s-a făcut prin reproducerea defectelor în versiunea anterioară, corectarea lor și teste de regresie. Reviewul interpretării, dialogului și sesiunii/browserului a fost împărțit între agenți, urmat de verificări încrucișate și de demonstrația integrată. Verificările încrucișate au găsit defecte suplimentare pe care testele izolate nu le acopereau: metadatele interne expirau inutil întrebările, un task reluat se includea în propriul istoric, iar raportarea sumară putea pierde frontiera.

## Defecte concrete remediate

| Defect observat | Efect în chat | Remediu |
|---|---|---|
| `semantic-goal.answer` intra pe ramura unui task nou | Răspunsul nu completa întrebarea | Rutare către clarificarea activă în ambele API-uri ale sesiunii |
| Numele toolului era citit din original, după o corectare | Calcul reușit, răspunsul său nu era afișat | Receipt potrivit cu toolul și inputul efectiv |
| Tipul recordului era verificat prea târziu pentru clarificare | Un câmp lipsă devenea „nu există plan” | Preflight din `interpretation.slot` și tipurile declarate |
| Concept greșit și argument lipsă în aceeași cerere | Nici corectarea, nici întrebarea nu apăreau | Păstrează interpretarea recognoscibilă și cere informația în etapa următoare |
| Greșeli mici în roluri | Refuz structural fără alternativă | Propuneri limitate către argumente declarate absente, cu confirmare |
| Răspunsuri CNL rigide | `yes`, `1` ori o valoare simplă nu erau acceptate | Forme scurte limitate, validate în contextul întrebării |
| `asked` putea fi confundat cu text | Necunoscutul putea ajunge ca argument literal | Distincție lexicală între atom și șirul citat |
| Întrebarea despre un subtask putea avea circuit gol | Interfața primea text fără întrebare SG validă | Întrebări standalone cu dependențele necesare |
| Context invalid adăugat împreună cu context bun | Risc de retenție parțială înainte de refuz | Validare și commit atomic al contextului |
| `info` sau salut standalone | Mesajele erau tratate drept taskuri invalide | Ture de context și acknowledgement fără apeluri |
| Repetarea reviziei interne a workspace-ului | O mulțumire expira inutil întrebarea | Sincronizare numai când revizia se schimbă |
| Tura reluată rămânea `needs_input` în timpul apelului | Toolul de istoric își vedea propria cerere ca mesaj anterior | Marchează tura activă înainte de execuție |
| Căutarea clarificată era executată, fără job păstrat | `Continue` nu avea ce relua | Adoptă frontiera observată fără apel repetat |
| Bugetul sau eroarea de graf deveneau `progress` | Răspunsul sugera lucru realizat fără dovadă | Păstrează starea reală și cere observație pentru progres |
| `execution.report="summary"` elimina faptele publice | Succesul rendererului putea părea succesul problemei | Extrage receipt-ul din snapshotul confirmat al executivului |
| Rescrierea inputului ștergea carrier-e partajate | Continuarea rupea referințele unui subtask | Elimină numai carrier-ele devenite inaccesibile |
| Reluarea unei execuții păstrate putea dubla contabilitatea | UI arăta apeluri vechi ca apeluri noi | Urmărire per identitate de execuție și `newCalls` |
| Prefix fix pentru carrier-ele continuării | Coliziuni inutile cu input valid | Prefix proaspăt, fără schimbarea identităților existente |
| Traversarea întrebărilor depășea limita pe frați | Cost inutil pe input mare | Propagă epuizarea bugetului fără diagnostic fals de tip |
| `unit="ms"` respins pentru o durată | Formalizare uzuală respinsă cu mesaj despre prospețime | Aliasuri exacte publicate în registru și diagnostic pentru controlul corect |

## Ce înseamnă toleranță în această implementare

Motorul caută o interpretare apropiată folosind vocabularul și contractele efectiv încărcate. Fiecare candidat are circuit, modificări, explicație și rezultat de probă fără tooluri. O greșeală de scriere este un candidat neechivalent; nu acordă singură autorizația executării variantei propuse. O valoare lipsă este cerută, nu inventată.

La completarea unui record se păstrează câmpurile valide. La înlocuirea unui carrier se păstrează utilizatorii lui existenți. Preferințele, legăturile, identitățile, polaritatea și distincția dintre literal și necunoscut nu sunt șterse pentru a găsi un plan. Restaurarea validează din nou relația dintre original și interpretarea efectivă.

Un input greșit dar recognoscibil poate necesita mai multe replici. De exemplu: confirmarea lui `math.integer.gdc → math.integer.gcd`, apoi întrebarea despre `theme/b`, apoi un apel real cu valorile confirmate. Nu este necesar ca prima corectare să furnizeze deja toate datele unui plan complet.

## Dovezile livrate

Suită completă: **650 de teste trecute, zero eșuate și zero omise**, dintre care 58 adăugate în acest review. Catalogul implicit a trecut din nou toate cele 100 de cazuri, prin 131 de apeluri reale.

[Demonstrația de fluență](../../runs/chat-review-v8/summary.sop) are **20/20 scenarii verificate, 38 de mesaje și 20 de apeluri reale**. Include și refuzuri corecte, răspunsuri invalide, cunoaștere necunoscută și buget epuizat; „scenariu trecut” nu înseamnă că toate cererile au fost executate.

Fiecare director păstrează inputul, răspunsul, întrebarea SG, reinterpretările când există și observațiile apelurilor. Cazurile de restart includ snapshotul. Scriptul poate fi rulat independent:

```sh
node scripts/chat-fluency-demo.mjs
```

Testele noi sunt separate pe responsabilități:

| Fișier | Ce verifică |
|---|---|
| [v8-input-clarification](../../tests/v8-input-clarification.test.mjs) | Câmpuri, liste, tipuri, carrier-e partajate, răspunsuri și restart real |
| [v8-interpretation](../../tests/v8-interpretation.test.mjs) | Greșeli de concept/rol, probe fără efecte, evidență pozitivă, păstrarea restricțiilor |
| [v8-dialogue](../../tests/v8-dialogue.test.mjs) | Clarificări succesive, context, refuzuri, istoric și snapshot |
| [v8-thinking-chat](../../tests/v8-thinking-chat.test.mjs) | Integrarea cu tooluri, progres, reluare, raport sumar și interfața browserului |
| [v8-control-units](../../tests/v8-control-units.test.mjs) | Conversii exacte ale unităților declarate și respingerea unităților ambigue |

[Verificarea livrării](verification.md) conține totalul final al suitei și verificarea pachetului. Testele interfeței folosesc un DOM de test cu motorul real; nu constituie o evaluare vizuală manuală într-un browser și nici un studiu al fluenței cu participanți umani.

## Limite rămase relevante pentru demo

1. **O interpretare bine tipată poate avea sensul greșit.** Nu se poate detecta universal că utilizatorul intenționa 84, dar traducătorul a produs 48. Nu se rescrie o negație ori un argument valid numai pentru că altă variantă ar fi executabilă.
2. **Cunoașterea trebuie să aibă semantică declarată.** Un concept nou de domeniu sau o întrebare rădăcină necesită schema/proiecția și taskul de răspuns al aplicației. Cele 100 de tooluri nu introduc automat o ontologie universală.
3. **Clarificarea referințelor are o acoperire finită.** Query-urile cu filtre literale pot produce meniuri. Reinterpretarea arbitrară a query-urilor imbricate și a pronumelor aparține traducătorului ori unei extensii declarate.
4. **Există o interacțiune de clarificare activă.** Istoricul păstrează subiectele, dar o cerere nouă nu creează automat o stivă de clarificări suspendate.
5. **Continuarea algoritmică este specificată explicit.** Frontiera pentru drumuri este implementată; alte solvere au nevoie de starea lor de continuare. Jurnalul executivului și `Resume` au alt rol decât `Continue`.
6. **Răspunsurile CNL sunt deterministe.** Datele concrete și dovezile sunt disponibile; stilul unui partener lingvistic liber necesită stratul de prezentare al aplicației. Un rezultat rezumat nu trebuie confundat cu lipsa valorii observate.
7. **Timpul este limitat cooperativ.** Hostul poate impune o limită tare prin izolare. Căutarea interpretărilor și operațiile sincrone nu oferă o garanție universală de latență dintr-o singură preferință.

Pentru primul demo aș folosi [ghidul de chat](../guides/chat-demo.md), câteva familii explicate de probleme și cazuri intenționat imperfecte. Acest lucru permite observarea contribuției motorului: recuperează context declarat, cere informația care lipsește, execută pașii justificați și păstrează progresul verificat.

## Compatibilitate

Schema upstream semantic-goal și numărul de tooluri sunt neschimbate. Schema `dialogue.pending` adaugă opțional `inputPath`; întrebările istorice fără acest câmp sunt în continuare citite. Snapshoturile rămân legate de identitatea exactă a catalogului și a sesiunii. Modelul neuronal, datele și măsurătorile pe un milion de fapte provin din v7; nu au fost reantrenate sau remăsurate pentru această iterație.
