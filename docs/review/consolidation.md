# Review și consolidare: versiunea 2

Acesta este istoricul consolidării versiunii 2. Cele patru extensii propuse la final au fost implementate în versiunea 3; starea actuală este descrisă în [reviewul v3](version-3.md) și în [raportul verificării](verification.md).

Reviewul a verificat codul și contractele prin cazuri care puteau încălca proprietățile descrise. Au fost corectate șase erori ale mecanismului inițial și o problemă a normalizării valorilor structurate. Extensiile sunt însoțite de teste și exemple executabile; raportul final al verificării este în [verification.md](verification.md).

## 1. Erorile confirmate și corecțiile

| Problemă | Efect observat înaintea corecției | Comportament consolidat |
|---|---|---|
| Dependență de task reevaluată ca stare permanentă | „Creează temporarul, apoi șterge-l” alterna între creare și ștergere până la buget. | O dependență satisfăcută este încheiată o dată pe rulare. Scopul principal este reevaluat în starea curentă. |
| Retry legat de întreaga amprentă a memoriei | Fiecare eroare cu alt ID putea prelungi reîncercările. | Limita este per acțiune concretă și rulare; epuizarea rămâne înregistrată. |
| Variabilă opțională absentă într-o invalidare | Selectorul nelegat putea invalida toate faptele compatibile cu restul patternului. | Intrările folosite semantic sau în `argv` cer valoare obligatorie ori implicită; invalidările sunt verificate ca determinate înaintea apelului. |
| Două stări contradictorii în același răspuns | Ultima înregistrare câștiga prin ordinea textului. | Lotul este respins atomic, păstrând cunoașterea precedentă. |
| Dependență omisă între porturi viitoare | Un consumator putea fi marcat pregătit deși argumentul venea dintr-un apel viitor. | Muchiile includ și producătorii valorilor; decodorul verifică dependențele, ciclurile și tipurile porturilor. |
| Ieșire scalară legată diferit în două fapte | Două observații obligatorii puteau da valori incompatibile aceleiași variabile. | Ieșirile `scope="call"` se unifică în întregul răspuns. `scope="row"` permite valori distincte între înregistrări, când este declarat explicit. |
| Obiecte native speciale transformate în record gol | `Map`, `Set`, `Date` sau instanțe de clase puteau pierde date înainte de validare. | Se acceptă numai scalari, liste și recorduri simple la granița valorilor; obiectele speciale sunt respinse înaintea copierii. |

Primele șase au regresii în [review-regressions.test.mjs](../../tests/review-regressions.test.mjs), [calls.test.mjs](../../tests/calls.test.mjs) și [general-engine.test.mjs](../../tests/general-engine.test.mjs). Granița datelor structurate este verificată în [typed-values.test.mjs](../../tests/typed-values.test.mjs).

## 2. Extensiile care cresc generalitatea

**Tipuri și valori structurate.** Parametrii, rezultatele și faptele pot conține recorduri și liste, inclusiv colecții goale, valori null și structuri imbricate. Există tipuri nominale, enumerări, intervale și uniuni. Circuitul de valori rămâne semantic-goal valid. Chei literale precum `$ref` sau `$var` nu sunt interpretate ca instrucțiuni interne.

**Variabile locale explicite.** Un nume folosit pentru legarea precondițiilor este declarat prin `tool.local`, cu tip. Intrările, rezultatele și variabilele locale au responsabilități distincte. Compatibilitatea tipurilor este verificată și ține cont de rezultate alternative și de domeniul ieșirilor.

**Reguli auxiliare reale.** În versiunea inițială, `derived` însemna păstrarea suporturilor unui rezultat, fără un motor de reguli. Acum regulile sunt folosite în regresia planului și în inferența pe cunoașterea confirmată. Concluziile au premise identificabile și sunt retrase după invalidarea suporturilor.

**Politici declarative.** Admisibilitatea unui tool este separată de costul lui și de adevărul precondițiilor. Pot exista interdicții condiționale și penalități. Dobândirea de informație prin query este implicit limitată la operații pure sau de citire.

**Urme ale justificării.** Fiecare evaluare păstrează obligațiile, valorile legate, regula sau toolul candidat și faptele suport. Traseul poate arăta de ce un apel aparent indirect este necesar pentru scop. Aceste urme sunt generate din structurile efectiv folosite de motor.

**Memorie și repetare.** Potrivirea candidaților este indexată după concept. Apelurile încercate sunt corelate cu partea declarată a memoriei care le poate influența. Informațiile diagnostice fără legătură nu justifică reluarea aceleiași acțiuni.

## 3. Dovezi de generalitate dincolo de fișiere

Catalogul independent [workspace](../../examples/workspace/catalog.sop) combină un API mutabil cu o regulă despre proprietar și abonament. Execuțiile verifică activarea, scopul deja satisfăcut, lipsa eligibilității, schimbarea concurentă a proprietarului și reconcilierea unei activări incerte. Activarea normală folosește trei apeluri.

[Exemplul structurat](../../examples/structured/catalog.sop) transmite o configurație imbricată între două tooluri. Un tool normalizează lista modulelor, iar al doilea aplică rezultatul. Adaptoarele primesc recorduri native; rezultatele revin ca circuite semantic-goal. O configurație care încalcă tipul declarat este respinsă înaintea vreunui apel.

Aceste domenii folosesc același planificator, controler, mecanism de observații și decodor de apeluri. Numele domeniului și numele scenariului nu aleg ramuri în nucleu.

## 4. Ce s-a corectat în documentație

Documentația inițială descria mecanica principală, dar cititorul trebuia să reconstruiască singur relația dintre scop și apel. Lipseau un ghid complet al semanticii unui tool, distincția dintre reguli și rezultate derivate, precum și dovezile progresului.

Documentația consolidată separă [modelul](../architecture/model.md), [ghidul de integrare](../guides/tool-authoring.md), [referința schemelor](../reference/schemas.md), [algoritmul](../architecture/loop.md), [progresul](../architecture/progress.md) și [execuția comentată](../examples/workspace.md). Ghidurile trimit la cataloage complete și la rezultate efective.

Sunt explicite și limitele semantice: unicitatea unui query este între valorile cunoscute, un scop de stare poate fi deja satisfăcut, costul nu garantează o politică global optimă, iar un contract nu demonstrează corectitudinea implementării externe a toolului. Aceste limite sunt relevante pentru integrare și pentru interpretarea lui `solved`.

## 5. Extensiile propuse atunci și implementate în versiunea 3

La încheierea versiunii 2, următoarele extensii aveau granițe concrete:

1. **Persistență și reluare după restart:** salvarea durabilă a scopului, cunoașterii, versiunilor și identităților operațiilor.
2. **Prospețime și exhaustivitate:** contracte care cer o observație dintr-o anumită generație și dovezi că o căutare a parcurs întreaga sursă relevantă.
3. **Planificare conjunctivă cu efecte conflictuale:** verificarea și căutarea globală pentru obiective care se pot invalida reciproc; profilul actual tratează obligații ordonate și replanifică.
4. **Scalare:** indexuri pe roluri și chei, un magazin extern și inferență incrementală. Indexarea după concept nu este o demonstrație de capacitate pentru milioane de fire.

Versiunea 3 implementează aceste patru direcții, cu scheme, preferințe și regresii dedicate. Formularea de mai sus consemnează limita versiunii 2 și motivul extinderii; nu descrie limita pachetului curent.
