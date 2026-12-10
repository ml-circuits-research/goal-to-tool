# Sesiune conversațională cu lucru intermediar

[createThinkingSession](../../src/thinking-session.mjs) înregistrează biblioteca, workspaceul conversațional, istoricul, modelul de relevanță și recorderul de feedback. Cererile trec prin `createDialogue` și `runAgent`. Validarea semantic-goal, întrebările CNL, politicile, reinterpretările limitate și verificarea observațiilor au loc în acest traseu executabil.

## Interfața de chat

| Operație | Comportament |
|---|---|
| `submit({requestText, contextText?, domainContextText?})` | Primește o cerere SOP și contextul explicit; un `semantic-goal.answer` este rutat la întrebarea curentă. |
| `submitText(text)` | Distinge circuite SOP, răspunsuri la întrebarea curentă și comenzile CNL `Continue.` / `Resume.`. |
| `reply(answerText)` | Răspunde întrebării curente. Păstrează aceeași tură și cererea originală. |
| `continueSearch({taskId?, ...updates})` | Rulează o tranșă pentru jobul indicat sau ultimul selectat. Actualizările permise sunt bugetele și euristicile declarate. |
| `reviseSearch({taskId?, input, reason})` | Revizuiește explicit problema, arhivează versiunea precedentă și resetează frontiera. |
| `resume()` | Reia execuția suspendată prin jurnalul original și identitățile originale ale operațiilor. |
| `exportText()` / `restoreText(text)` | Exportă și restaurează starea conversației la o graniță stabilă între operații. |
| `activeJob`, `jobs`, `history` | Oferă copii ale jobului selectat, joburilor și turelor arhivate. |

`submitText` este punctul de intrare pentru editorul demo: un circuit al cărui prim fir este `semantic-goal.answer` este trimis întrebării curente, înainte de ruta pentru cereri noi. Aceeași rutare este aplicată de `submit` în integrarea programatică. Fără întrebare curentă, răspunsul este `needs_input`, cu explicație și zero apeluri. O cerere nouă de task începe o tură nouă; ea nu este confundată cu răspunsul la o întrebare veche.

De exemplu, cererea incompletă:

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant
```

poate primi întrebări succesive pentru câmpurile întregi `theme/a` și `theme/b`. Un răspuns la întrebarea pentru `a` este:

```sop
@answer semantic-goal.answer concept="answer" theme=54
```

Apoi se poate răspunde pentru `b`:

```sop
@answer semantic-goal.answer concept="answer" theme=24
```

După completarea câmpurilor necesare, toolul calculează rezultatul. Nu trebuie retrimis întregul circuit, iar versiunea originală rămâne în istoric. Pentru liste sau recorduri, `theme` indică transportorii literali SOP, descriși în [contractele catalogului](../default-tools/contracts.md).

Răspunsurile CNL scurte sunt limitate la protocolul afișat: un număr de alegere, `Choose 1.`, un scalar cu tipul cerut, sau confirmarea unei singure variante. `Continue.` și `Resume.` sunt comenzi rezervate ale sesiunii. Când aceste texte trebuie furnizate ca valori literale, se folosesc valori citate ori un circuit `semantic-goal.answer`. Interpretarea liberă a limbajului natural în semantic-goal rămâne stratul anterior al aplicației.

## Toleranță și fidelitatea răspunsului

Un câmp lipsă sau cu un tip greșit trece prin diagnosticul tipizat. Sesiunea nu aruncă o excepție de validare a grafului înainte ca dialogul să poată cere datele necesare. O problemă de domeniu, cum ar fi o destinație absentă din lista nodurilor, rămâne un diagnostic de input; nu este prezentată ca progres.

O clarificare poate schimba conceptul efectiv al taskului prin confirmarea unui candidat sau printr-un alias explicit echivalent. Răspunsul afișat se extrage din receiptul toolului **efectiv** și se verifică față de inputul efectiv. Numele greșit al cererii originale nu împiedică afișarea rezultatului corect. O întrebare curentă are prioritate față de un rezumat de tool, astfel încât rezultatul unei etape anterioare nu ascunde întrebarea.

CNL-ul prezentat și câmpul `cnl` al răspunsului SOP sunt ținute în acord. Pentru un tool din catalog, `observation.value` conține rezultatul structurat verificat, iar `observation.summary` este rezumatul implementării. Un rezumat de tip „au fost găsite trei înregistrări” nu este un generator universal de explicații: interfața poate afișa înregistrările din `value`, iar un tool de prezentare al aplicației poate formula un răspuns mai potrivit domeniului.

## Intrări și memorie

Istoricul conține circuitele originale și efective, întrebările, răspunsurile și observațiile cu statutul de acceptare. Toolurile de istoric citesc ture arhivate și nu execută cererile citite.

Un mesaj SOP valid de tip `info`, `preference` sau `correction` poate fi înregistrat ca tură `remembered`, fără apel de tool. Faptele trebuie să respecte schema declarată a domeniului; un concept necunoscut nu este inserat tacit în baza de cunoaștere. Un mesaj `expressive` primește `acknowledged`. O mulțumire nu schimbă identitatea unei întrebări încă active când contextul nu s-a modificat. Revizia internă a workspaceului este transmisă numai când se schimbă; reassertarea inutilă a aceleiași revizii nu produce o clarificare nouă. O afirmație folosește memoria dialogului; nu devine automat un obiect al registrului separat de taskuri al workspaceului.

Workspaceul păstrează fapte, taskuri și întrebări explicit înregistrate, cu revizii și evenimente. Un fapt retras invalidează suportul derivat. O presupunere aparține unei ramuri și nu devine automat afirmație despre lume.

Există două registre distincte: taskurile înregistrate în workspace și joburile de căutare reluabilă. `task.add` înregistrează un circuit, iar `observeExecution` poate actualiza progresul lui dintr-o execuție reală verificată. Înregistrarea nu execută taskul. O revizie păstrează circuitul precedent; aplicația selectează explicit noua execuție.

Accesul la context înseamnă acces la discuția păstrată, faptele active și indexurile externe. Faptele globale nu sunt copiate integral în fiecare cerere. Limitele de ture, înregistrări și bytes sunt explicite; istoricul vechi poate fi arhivat într-un backend al aplicației.

## Jobul de căutare și statutul exterior

O cerere `answer.progress-cnl` cu o problemă validă de drum produce un job. Sesiunea păstrează cererea originală, cererea efectivă, inputul, frontiera, tranșele, expandările, ultimul răspuns, eventualul drum și reviziile problemei.

Jobul poate apărea după completarea unui câmp lipsă sau după confirmarea unei greșeli în numele taskului. Sesiunea adoptă frontiera deja observată în acea execuție; nu apelează din nou toolurile primei tranșe. Această frontieră se poate exporta și restaura ca una provenită dintr-o cerere inițial completă.

Fiecare tranșă rămâne o cerere semantic-goal validă. Se înlocuiește numai valoarea problemei taskului principal. Dacă un alt subtask folosește aceiași transportori literali, el păstrează valoarea sa inițială. Preferințele, dependențele și restricțiile rămân în circuit. Identificatorii pentru noii transportori sunt aleși fără coliziuni cu firele existente.

| Situație observată | Răspuns exterior |
|---|---|
| Căutarea a produs o frontieră verificată, dar nu un drum până la scop | `progress`, `goalEstablished=false` |
| Rendererul a fost executat, dar rezultatul său descrie doar progres | Tot `progress`; finalizarea rendererului nu rezolvă problema |
| Bugetul s-a terminat înainte de orice observație de căutare | `budget`; nu este inventat progres |
| Un drum până la scop a fost verificat, fără o execuție suspendată | `solved`, `goalEstablished=true` |
| Frontiera păstrată este epuizată | `blocked`; nu este o demonstrație globală a imposibilității |
| Lipsește o valoare sau există o alegere de interpretare | `needs_input`; întrebarea trebuie rezolvată înainte de continuare |
| Execuția este suspendată sau un efect nu este reconciliat | Statutul real, de exemplu `paused` / `needs_observation`; se folosește `Resume.` |

Preferința `execution.report="summary"` reduce raportul public, dar sesiunea folosește snapshotul confirmat al executivului pentru a păstra observația relevantă și frontiera. Absența listei publice `facts` nu transformă finalizarea rendererului în rezolvarea problemei.

`Continue.` fără job oferă o explicație, cu zero apeluri. `Continue.` în timpul unei clarificări reafișează întrebarea și păstrează frontiera. Nu interpretează cuvântul „Continue” ca răspuns la un câmp de tip string. Dacă există o execuție suspendată, răspunsul cere reconcilierea ei.

`continueSearch` poate schimba `expansions`, `timeMs`, `maxFrontier`, `heuristic` și `weight`. O schimbare a sursei, destinației sau grafului cere `reviseSearch` cu motiv explicit. Bugetele gazdei din `runOptions` și preferințele cererii continuă să se aplice. Mărirea bugetului intern al algoritmului nu anulează un buget mai mic al gazdei.

## Persistență și reconciliere

`exportText()` include dialogul, workspaceul, joburile, jurnalul feedbackului și identitatea jobului selectat. `restoreText()` se aplică unei instanțe noi, ori snapshotul se transmite constructorului. Restaurarea verifică schema, identitatea, bugetele, unicitatea joburilor, contoarele și relația dintre cerere și problemă. Drumurile declarate rezolvate sunt verificate din nou.

Dacă un job este suspendat după observarea unei noi frontiere, reluarea este legată de identitatea execuției suspendate. Rezultatul reconciliat revine în același job, chiar dacă frontiera lui s-a schimbat deja. Jurnalul poate conține apeluri dintr-o tranșă precedentă; acestea nu sunt numărate încă o dată ca apeluri noi ale răspunsului de reluare.

Snapshoturile sunt artefacte ale aplicației. Pentru stocare nefiabilă, gazda trebuie să le autentifice: validitatea structurii nu dovedește integritatea întregului istoric. Pentru efecte externe incerte, se păstrează separat jurnalul executivului. `Resume.` folosește acel jurnal și aceeași identitate de operație; un text de conversație singur nu dovedește că un efect extern a avut loc. [Persistența executivului](persistence.md) explică această separare.

## Demo și verificări

[Workbenchul de chat](../../browser/thinking.html) folosește această API. Editorul poate primi atât o cerere, cât și răspunsul SOP la o întrebare. Interfața afișează CNL, întrebarea curentă, rezultatul observat în SOP, cererea originală și cea efectivă. Butoanele de continuare și reconciliere reflectă starea reală; o operație în curs blochează și resetarea ori restaurarea concurentă a sesiunii.

Regresiile sunt în [v8-thinking-chat.test.mjs](../../tests/v8-thinking-chat.test.mjs). Ele trec prin planner, bindings și toolurile reale: completare de câmp, confirmare de typo, rezultat după alias, păstrarea unei frontiere după clarificare, restart, buget fără progres, raport sumar, suspendare/reconciliere, transportori partajați, identitatea întrebării după o mulțumire și o probă funcțională a interfeței cu DOM de test. Testul DOM nu este un test vizual într-un browser real.

## Limite de integrare rămase

Sesiunea păstrează o singură întrebare activă. O cerere nouă de task înlocuiește firul de clarificare curent; aplicația poate gestiona mai multe conversații sau poate oferi selectarea explicită a taskului. Contextul nou este revalidat înainte de acceptarea unei alegeri vechi.

Compilatorul executivului cere un task principal. Un `semantic-goal.query` la rădăcină nu este convertit automat într-un task de răspuns. Aplicația declară un task de răspuns, leagă query-ul prin circuit și oferă contractul de prezentare necesar. Acest lucru păstrează explicit ce rezultat trebuie produs.

Frontiera reluabilă livrată este pentru căutarea unui drum finit. Un solver CSP, SAT, un proof search sau o strategie de retrieval trebuie să implementeze propria continuare tipizată: identitatea problemei, starea necesară, versionarea, bugetele și certificatul de succes. Protocolul exterior de progres se poate reutiliza; starea internă aparține algoritmului.

Modelul neuronal furnizează candidați; nu schimbă scopul și nu generează cod în runtime. Un coding agent poate crea offline un tool sau o regulă, apoi le livrează ca extensie testată. Promovarea modelului și schimbarea catalogului rămân operații versionate, cu rezultate de validare păstrate.
