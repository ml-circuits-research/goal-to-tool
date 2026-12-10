# Persistență și reluare după oprirea procesului

Persistența păstrează **decizia deja luată și identitatea operației**, pe lângă faptele cunoscute. Dacă procesul moare după ce un tool a schimbat lumea, reluarea trebuie să verifice acea operație. Planificarea de la zero ar putea repeta efectul.

Implementarea este în [checkpoint.mjs](../../lib/checkpoint.mjs), [journal-node.mjs](../../lib/journal-node.mjs) și [journal-browser.mjs](../../lib/journal-browser.mjs). Testele formatului și ale jurnalului sunt în [restart-codec.test.mjs](../../tests/restart-codec.test.mjs), iar testele reluării executivului sunt în [restart-engine.test.mjs](../../tests/restart-engine.test.mjs). Exemplul complet este în [examples/restart](../../examples/restart/).

## 1. Contractul jurnalului

Nucleul primește un obiect cu două operații asincrone:

```js
const current = await journal.load(executionId);
// null, sau { generation, text }, unde text este un circuit SOP.

await journal.save(executionId, checkpointText, {
  expectedGeneration: generationPreviouslyLoaded
});
```

Prima generație este `1`, iar prima salvare cere `expectedGeneration: 0`. Fiecare actualizare crește generația cu exact unu. Dacă alt executiv a salvat între timp, actualizarea este respinsă. Apelul extern nu trebuie început dacă salvarea intenției nu a fost confirmată.

Adaptoarele disponibile sunt:

| Adaptor | Persistență | Mecanism |
|---|---|---|
| `createFileJournal(directory)` | Da, fișiere locale | Fișier temporar, `fsync`, înlocuire atomică, `fsync` pentru director și verificarea generației sub lock exclusiv |
| `createIndexedDBJournal({name})` | Da, IndexedDB | Citirea generației și scrierea se fac în aceeași tranzacție `readwrite`, cu durabilitate cerută `strict` |
| `createMemoryJournal()` | Nu | Același protocol, util pentru teste și demonstrații în același proces |

Fiecare adaptor expune `kind` și `durable`. Un jurnal în memorie nu poate satisface o cerință de stocare durabilă.

Cererea demonstrației exprimă selecția prin preferințe semantic-goal:

```sop
@task semantic-goal.task concept="enable" agent=assistant theme="device-17" given=$persist given=$resume
@persist semantic-goal.preference concept="execution" property="persistence" theme="durable"
@resume semantic-goal.preference concept="execution" property="resume" theme="auto"
```

`durable` cere un adaptor persistent furnizat de aplicația gazdă. `auto` permite pornirea când nu există checkpoint și reluarea când există unul compatibil. Preferința nu conține o cale arbitrară de fișier și nu creează singură acces la un sistem de stocare. Același text al cererii este folosit de ambele procese ale demonstrației.

## 2. Ce conține checkpointul

Snapshotul executivului păstrează starea necesară continuării: fapte și identitățile lor, suporturile inferențelor, revizia memoriei, numerele de pas și iterație, apelurile și observațiile anterioare, taskurile încheiate, toolurile dezactivate, acțiunile încercate, limitele de retry și operația încă neconfirmată. Registrele și seturile sunt convertite explicit în liste; implementările toolurilor nu sunt serializate.

Un apel neconfirmat trebuie să păstreze ID-ul contractului, argumentele, legările locale, suporturile, identitatea operației originale și eventuala legătură de reconciliere. La restaurare, contractul se recuperează din catalogul verificat. Nu se reconstituie un tool din textul unei observații.

Este păstrat și scopul apelului, `query` sau `task`. Reluarea unei citiri întrerupte trebuie să aplice aceeași categorie de politică; o citire permisă pentru un query nu devine prin restart un apel de task.

`fingerprintExecution` calculează SHA-256 din textele exacte ale catalogului, cererii și contextului inițial. Checkpointul include această identitate. Reluarea cu alt catalog sau altă cerere este respinsă; nu se presupune că aceeași denumire a toolului implică aceeași semantică.

## 3. Formatul este SOP

Schema publică are patru tipuri de fire:

| Fir | Rol |
|---|---|
| `checkpoint.snapshot` | Versiunea formatului, execuția, generația, identitatea intrării, checksum și referința la rădăcina valorii |
| `checkpoint.value` | Un scalar, null, undefined, record sau listă |
| `checkpoint.field` | Un câmp de record, cu numele păstrat ca date |
| `checkpoint.item` | Un element de listă, cu poziție explicită |

Fiecare câmp și fiecare element este un fir. Snapshotul nu este ascuns într-un șir JSON. Șirurile care conțin SOP sunt păstrate ca valori text; nu sunt reevaluate. Chei literale precum `$ref`, `$data`, `constructor` și `__proto__` rămân chei ale datelor.

Codec-ul respinge referințe lipsă, cicluri, aliasuri, câmpuri duplicate, noduri nefolosite, numere nefinite și obiecte native speciale. Există limite explicite de dimensiune, număr de noduri și adâncime. Checksumul acoperă metadatele și corpul normalizat SOP. El detectează alterarea accidentală; nu înlocuiește autentificarea unui jurnal accesibil unor terți.

## 4. Granițele reluării

| Momentul opririi | Ce știe noul proces | Continuare corectă |
|---|---|---|
| Înaintea salvării intenției | Nu există apel nou în jurnal | Planifică din ultimul checkpoint confirmat |
| După salvarea intenției, înaintea rezultatului | Operația a fost pregătită; efectul poate fi necunoscut | Pentru scriere, verifică identitatea originală prin reconciliere |
| După efect, înainte de salvarea observației | Aceeași situație incertă din perspectiva agentului | Citește registrul operațiilor; nu retrimite automat scrierea |
| După salvarea observației acceptate | Efectul și noua memorie sunt confirmate | Continuă cu scopurile rămase |

O citire sau un calcul pur întrerupt poate fi reexecutat cu aceleași argumente și aceeași identitate, dacă protocolul executivului permite acest lucru. O scriere incertă cere reconciliere. Dacă serviciul nu poate stabili ce s-a întâmplat, execuția rămâne explicit neconfirmată.

Identitatea unei operații este rezervată înainte de trimitere. `steps` și lista apelurilor numără aceste operații logice; retransmiterea unui apel întrerupt păstrează aceeași identitate. Evenimentul `replayed` arată retransmiterea. Dacă salvarea intenției reușește dar confirmarea ei se pierde, jurnalul poate conține operația rezervată chiar dacă transportul nu a fost încă apelat.

Un rezultat cu efect necunoscut rămâne asociat operației și dacă rezultatul cere oprire. Identitatea nu poate fi pierdută între integrarea observației și următorul checkpoint. Callbackurile de monitorizare și inferența ulterioară nu trebuie să transforme un efect încă incert într-o operație disponibilă pentru retrimitere.

La reluarea unei execuții anterior `solved`, condițiile scopului sunt reevaluate în raport cu preferințele de prospețime și timpul actual. Dacă faptele sunt încă utilizabile, nu există apeluri suplimentare. Dacă au expirat, se obține observația necesară înainte de a confirma din nou scopul.

Persistența locală nu poate transforma un API fără idempotency key sau registru de operații într-un API cu efect unic garantat. Exemplul verifică efectul unic printr-un registru extern de operații, distinct de jurnalul agentului.

## 5. Demonstrația folosește două procese reale

```sh
node examples/restart/run.mjs --write
```

Primul proces salvează intenția în jurnalul agentului. Adaptorul execută apoi o operație deliberat ne-idempotentă, salvează efectul și chitanța în alt jurnal SOP și încheie procesul prin `process.exit(73)`, înainte ca rezultatul să ajungă în memoria agentului.

Al doilea proces deschide același jurnal al agentului. El trebuie să recupereze identitatea operației și să apeleze `operation.inspect`. Rezultatul validat permite confirmarea scopului. Verificarea cere `solved`, exact un efect și exact o operație în registrul lumii. Dacă motorul ar repeta scrierea, contorul efectelor ar deveni doi și demonstrația ar eșua.

Rezultatele sunt scrise în `examples/restart/results/`: raportul, evenimentele, progresul, rezumatul și cele două jurnale SOP. Starea lumii nu este introdusă direct în memoria agentului; ajunge acolo prin toolul de reconciliere.

[Rezumatul generat](../../examples/restart/results/summary.sop) confirmă: primul proces s-a încheiat cu codul `73`; reluarea produce `solved`; există două operații logice și un singur efect. Identitatea scrierii este `durable_demo_operation_1` în ambele procese. [Circuitul de progres](../../examples/restart/results/progress.sop) și [evenimentele](../../examples/restart/results/events.sop) sunt validate înaintea salvării.

Suita de persistență are **19 teste trecute**: opt pentru codec și jurnale, unsprezece pentru executiv. Pe lângă moartea efectivă a procesului, sunt verificate pierderea confirmării unui checkpoint, conflictul între scriitori înainte de apel, păstrarea politicii query la retransmitere, expirarea faptelor după un rezultat anterior `solved`, eroarea unui observator imediat după un răspuns incert, respectarea preferinței de oprire înaintea retransmiterii unei scrieri și păstrarea limitei `max-replays` între reluări.

## 6. Proprietățile și limitele adaptorului de fișiere

Adaptorul este proiectat pentru un director local accesat de procesele aceleiași gazde. Verificarea generației împiedică suprascrierea unui checkpoint nou de către un executiv care a citit o generație veche. Lockul este ținut numai în timpul salvării, niciodată în timpul apelului extern.

Dacă sistemul de operare omoară procesul chiar în secțiunea de salvare, poate rămâne fișierul `.lock`. Următoarea scriere este refuzată explicit. Eliminarea acelui lock cere verificarea separată că procesul proprietar nu mai rulează; adaptorul nu îl elimină printr-un timeout care ar putea permite doi scriitori activi. Fișierul checkpoint publicat rămâne fie versiunea anterioară, fie cea nouă completă. Demonstrația cu restart verifică oprirea după efect, când niciun lock al jurnalului nu este ținut.

Aceste proprietăți depind de semantica locală a înlocuirii atomice și de confirmarea `fsync`; un director pe un sistem de fișiere distribuit poate cere alt adaptor. Pentru IndexedDB, atomicitatea este granița tranzacției bazei de date a browserului. Disponibilitatea și retenția spațiului de stocare sunt responsabilități ale mediului gazdă.
