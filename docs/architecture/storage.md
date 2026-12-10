# Cunoaștere indexată, stocare externă și inferență incrementală

Această extensie separă **depozitul de cunoaștere** de **memoria activă a execuției**. Depozitul poate conține multe fapte; motorul aduce numai paginile cerute de condițiile relevante. Cunoașterea astfel adusă trece prin aceleași scheme și mecanisme de actualizare ca observațiile toolurilor.

Sunt implementate indexuri în memorie, un depozit SQLite persistent și un protocol HTTP cu mesaje SOP. Clientul protocolului este un modul ES care funcționează în Node și în browser. Backendul SQLite folosește modulul `node:sqlite`; verificarea v4 a folosit Node 22.16.0. Browserul accesează serviciul, fără a încărca întreaga bază și fără a importa modulul Node.

## Contractul de stocare actual

Faptele interne pot fi și `kb.fact` cu roluri nominale, iar patternurile `kb.pattern`. Consultați [ghidul](../guides/native-domain.md). SQLite serializează compact faptele noi și citește și înregistrările vechi. Potrivirea folosește identitatea compusă, când este disponibilă, sau un index rol–valoare selectiv, cu filtrele rămase verificate prin `EXISTS`. Nu se materializează o listă întreagă de ID-uri pentru fiecare rol foarte comun.

Înregistrările active sunt imuabile și returnate prin referințe read-only; pentru o copie editabilă, apelantul o clonează explicit. `active()` rămâne o operație liniară în dimensiunea memoriei active. Nu mai este apelată pentru o amprentă globală la fiecare iterație. Prospețimea este gestionată cu revizii, o coadă de termene și delte de eligibilitate; expirările ating faptele afectate și suporturile dependente. Resetarea ceasului spre trecut necesită reconstruirea vederii.

## 1. Ce rămâne cunoaștere semantic-goal

Faptul importat păstrează forma obișnuită:

```sop
@item semantic-goal.info concept="datum" property="group-31" quantity=731 theme="item-731"
```

Sensul și identitatea sunt declarate în catalog:

```sop
@datum fact.spec concept="datum" mode="state"
@datum_id fact.slot fact=$datum role="theme" datatype="string" required=true
@datum_group fact.slot fact=$datum role="property" datatype="string" required=true
@datum_value fact.slot fact=$datum role="quantity" datatype="integer" required=true
@datum_key fact.key fact=$datum role="theme" order=1
```

Momentul observării și originea sunt metadate ale dovezii. Nu sunt adăugate arbitrar ca roluri ale conceptului `datum`. De exemplu, `time` poate avea deja un sens de domeniu, precum data întâlnirii descrise; nu este reutilizat pentru timpul la care agentul a citit înregistrarea.

În memorie, fiecare înregistrare are o identitate stabilă, faptul, starea activă, modul, suporturile, revizia, `observedAt` și `source`. Contextul inițial are implicit un timp de observare necunoscut. O observație nouă poate avea un timp explicit; altfel folosește ceasul injectat al execuției.

## 2. Indexurile memoriei active

`createBeliefState` menține:

| Index | Utilizare |
|---|---|
| Concept | Selectează clasa de fapte relevantă. |
| Rol și valoare exactă | Restrânge după un ID, o proprietate, o valoare numerică sau o valoare structurată. |
| Identitate compusă | Găsește starea curentă prin rolurile declarate `fact.key`. |
| Fapt exact | Evită duplicarea aceleiași informații active. |
| Suport invers | Găsește concluziile dependente de un fapt invalidat. |

Pentru o condiție cu mai multe roluri determinate, motorul pornește de la cel mai mic set indexat și intersectează celelalte condiții. Variabilele rămase sunt unificate ulterior. Nu copiază mai întâi toate faptele active pentru a găsi un singur ID.

Următoarea preferință, legată prin `given` de taskul principal, cere selectarea prin scanare:

```sop
@scan semantic-goal.preference concept="knowledge" property="index" theme="scan"
```

Potrivirea examinează atunci toate înregistrările active. Semantica rezultatului rămâne aceeași. Indexurile necesare identităților și invalidării sunt păstrate pentru consistența memoriei; această opțiune compară strategiile de selecție, nu elimină metadatele sau istoricul.

Actualizarea validează lotul și calculează înlocuirile înaintea modificării indexurilor. Două valori diferite pentru aceeași identitate în același lot sunt respinse. Retragerea unei premise parcurge indexul suporturilor inverse și retrage concluziile dependente, inclusiv lanțurile de inferență.

`metrics()` expune numărul apelurilor de selecție, al accesărilor indexurilor, al candidaților materializați și al selecțiilor fără index. Aceste valori descriu lucrul efectuat de selecția memoriei; nu reprezintă un cost total al algoritmului sau al sistemului de operare.

## 3. Reobservarea aceleiași valori

O inspecție poate întoarce exact aceeași valoare ca înainte și totuși poate aduce o dovadă mai recentă. De aceea, o astfel de observație actualizează metadatele și revizia, chiar dacă nu adaugă un fapt semantic diferit.

Pentru concluziile produse de inferență, timpul dovezii este cel mai vechi timp dintre suporturile lor. Dacă un suport are timp necunoscut, concluzia are timp necunoscut. Reîmprospătarea suporturilor propagă aceste metadate prin lanțurile derivate. Astfel, reobservarea unei premise nu lasă accidental concluzia cu vechiul timp de verificare.

O dovadă veche poate deveni invizibilă pentru filtrul de prospețime, în timp ce o dovadă alternativă nouă justifică aceeași concluzie. În acest caz se înlocuiește suportul concluziei existente, păstrând identitatea faptului, și se actualizează legăturile inverse și timpii dependenților. Retragerea vechii premise nu mai retrage concluzia astfel justificată; retragerea noii premise o retrage. O înlocuire care ar crea un ciclu de suport este respinsă atomic.

`changesSince(revision)` distinge faptele adăugate, retrase și actualizate. Cursorul schimbărilor se caută în jurnal după revizie; nu se reanalizează istoria completă la fiecare apel incremental.

## 4. Cum funcționează inferența incrementală

Primul apel construiește închiderea regulilor asupra cunoașterii vizibile. Apelurile ulterioare folosesc diferențele de la ultima închidere confirmată.

Pentru **adăugări**, fiecare evaluare nouă a unui corp de regulă este ancorată în cel puțin un fapt nou sau actualizat. Restul premiselor se caută prin indexuri. Concluziile noi devin diferența rundei următoare. Acesta este mecanismul semi-naiv implementat, nu doar evitarea unui apel complet când memoria nu s-a schimbat.

Pentru **retrageri**, memoria elimină întâi concluziile al căror suport înregistrat a dispărut. Inferența încearcă apoi să rederive concluziile retrase folosind celelalte premise încă active. O concluzie poate reveni dacă are o dovadă alternativă. Această rederivare este orientată către concluziile retrase; nu păstrează o afirmație numai pentru că fusese adevărată anterior.

O singură justificare deterministă este stocată drept suport principal al unei concluzii. Alternativele sunt recăutate când suportul ei dispare. Nu este un sistem care memorează toate demonstrațiile posibile.

Fiecare rundă este atomică: dacă bugetul de potriviri sau concluzii este depășit în timpul explorării, nu se instalează un prefix arbitrar al acelei runde. Rundele anterioare încheiate rămân în memorie.

Strategiile sunt `incremental` și `full`. A doua reconstruiește închiderea pornind de la cunoașterea vizibilă, fără a reutiliza cursorul incremental. `invalidateInference(state)` abandonează explicit acel cursor. Este util când se schimbă vederea temporală a faptelor, regulile sau criteriile de vizibilitate. Ancorele incrementale trec și ele prin selecția vederii, astfel încât un fapt expirat nu poate ocoli filtrul de prospețime.

[Testele incrementale](../../tests/incremental.test.mjs) compară mulțimea finală de fapte cu o reconstrucție completă, inclusiv pentru reguli recursive, inserții, ștergeri și căi alternative.

## 5. Depozitul extern SQLite

Backendul persistă faptele în formă SOP și metadatele în coloane separate. Are un index de concept, o identitate unică și un index SQL compus pentru rol, valoare și ID de fapt. Interogările cu valori determinate sunt împinse către aceste indexuri; unificările dintre variabile repetate se verifică după selectarea candidaților.

Operațiile disponibile sunt:

| Operație | Comportament |
|---|---|
| `importSop` | Validează fire semantic-goal și le importă într-o tranzacție. |
| `importFacts` | Aceeași integrare, pentru un adaptor care are deja faptele normalizate. |
| `query` | Întoarce o pagină de înregistrări și metadatele traversării. |
| `info` | Întoarce numărul de fapte, generația și identitatea sursei. |
| `explain` | Expune planul SQLite al selecției, pentru verificarea indexurilor. |
| `close` | Închide conexiunea; redeschiderea păstrează faptele și generația. |

Un import validat schimbă generația bazei. O interogare citește generația și pagina în aceeași tranzacție. Baza are și o identitate persistentă, astfel încât un cursor al altei baze nu poate fi utilizat accidental.

`query` primește patternul, limita paginii, cursorul și, opțional, snapshotul așteptat. Rezultatul conține înregistrările, sursa depozitului, snapshotul, `nextCursor`, `complete` și timpul publicării generației. Acest timp este persistent și identic pe toate paginile aceluiași snapshot; nu avansează artificial la fiecare cerere de pagină. Fiecare înregistrare își păstrează propria origine și propriul timp de observare. Originea unei înregistrări poate fi diferită de numele depozitului care o păstrează; filtrele de sursă ale agentului trebuie aplicate la nivelul potrivit.

## 6. Ce dovedește exhaustivitatea unei traversări

`complete=true` pe ultima pagină înseamnă că nu mai există rezultate după poziția acelei pagini în snapshotul respectiv. **Dovada întregii căutări cere și faptul că traversarea a început fără cursor și că toate paginile intermediare au fost consumate în același snapshot.**

Un motor nu trebuie să primească un cursor arbitrar către sfârșitul sursei și să interpreteze ultima pagină ca dovadă că a citit totul. Controlerul păstrează lanțul traversării pentru același pattern și aceeași sursă.

Dacă un import modifică baza între pagini, următoarea cerere cu cursorul vechi produce `stale_cursor`. Traseul parțial nu este declarat complet. Agentul poate începe o traversare nouă, în limitele bugetului său.

Acesta este un certificat de exhaustivitate pentru **baza și snapshotul consultate**. Calitatea sau acoperirea unei surse externe față de întreaga lume rămâne parte din semantica acelei surse.

## 7. Client comun pentru server și browser

[Backendul SQLite](../../knowledge/fact-store-sqlite.mjs) și [serverul HTTP](../../knowledge/fact-store-server.mjs) sunt module Node. [Clientul și protocolul](../../knowledge/fact-store.mjs) folosesc ES Modules și `fetch`, fără importuri Node.

Mesajele transportului au un fir `store.packet`, iar valorile structurate sunt reprezentate prin aceiași purtători SOP utilizați de restul implementării. Operațiile sunt `query`, `import` și `info`. Nu există un protocol JSON paralel. Erorile au și ele un răspuns SOP explicit.

`hydrateFromStore` poate încărca o pagină în memoria activă. Integrarea aplică validarea catalogului și păstrează metadatele individuale. Funcția nu declară singură că o căutare de mai multe pagini este exhaustivă; această decizie aparține controlerului traversării.

Testul de integrare pornește un server HTTP real local, importă SOP prin client, selectează un singur fapt din depozit și verifică faptul că numai acel fapt ajunge în memoria activă. Nu este o verificare grafică a unui browser. Serviciul demonstrativ ascultă implicit pe interfața locală.

Pentru un frontend de browser, gazda publică acest endpoint pe aceeași origine sau configurează explicit accesul dintre origini în stratul HTTP. Serverul demonstrativ nu adaugă antete CORS; simpla pornire pe alt port decât pagina nu oferă automat acces din browser.

## 8. Selectarea cunoașterii relevante

[Analiza frontierelor de retrieval](../../knowledge/retrieval-frontiers.mjs) pornește de la condiția rămasă a scopului. Emite selectorul acelei condiții și regresează prin `tool.provide`/`tool.need` și prin concluziile/corpurile regulilor. Faptele deja cunoscute leagă variabilele înaintea explorării premiselor următoare.

De exemplu, dintr-un workspace cunoscut ca aparținând lui `account-7`, regula eligibilității conduce la selectorul pentru abonamentul acelui cont. Nu este necesară încărcarea tuturor conceptelor din depozit. Când proprietarul încă nu este cunoscut, nu se inventează un cont: rolul nelegat este omis din selector și descrierea frontierei indică această proiecție. După încărcarea unei pagini utile, motorul poate reface analiza și obține un selector mai precis.

Rezultatul păstrează patternul de selecție, condiția din care provine, traseul regulilor/toolurilor, adâncimea și indicatorul `exact`. Acesta din urmă este conservator: este fals dacă s-au omis roluri nelegate. Dovada exhaustivității trebuie asociată selectorului efectiv consultat și apoi filtrată prin condiția cererii; un selector proiectat nu este confundat cu o condiție suplimentară neverificată.

Analiza este deterministă, nu execută tooluri și nu modifică memoria. Are limite separate pentru adâncime, numărul selectorilor și expansiuni. Varianta `enumerateRetrievalFrontiers` întoarce și faptul că explorarea a fost trunchiată. [Testele](../../tests/retrieval-frontiers.test.mjs) verifică legarea proprietarului, absența conceptelor fără legătură, proiecțiile, nemodificarea memoriei și bugetele.

## 9. Persistența memoriei active

`exportSnapshot()` și aliasul `snapshot()` întorc o structură de date simplă: formatul, contorul identităților, revizia și înregistrările istorice. Restaurarea se face prin opțiunea `snapshot` a lui `createBeliefState`.

Se păstrează identitățile, suporturile, informația activă și retrasă, timpii și originile. Se validează referințele suporturilor și se reconstruiesc indexurile. Un snapshot care afirmă că o concluzie activă depinde de o premisă retrasă este respins.

Snapshotul acestei componente este memoria, nu întregul controler de execuție. Jurnalul agentului păstrează separat scopul, apelurile, identitățile operațiilor și reconcilierea. Componentele sunt reunite de bucla agentului.

## 10. Măsurarea livrată

Raportul [benchmark.sop](../../runs/scaling/benchmark.sop) este generat prin:

```sh
node scripts/storage-benchmark.mjs --facts 50000
```

Această rulare a importat 50.000 de fapte. Selecția după identitate și selecția după un rol numeric au materializat câte un singur candidat. După adăugarea unui fapt, inferența incrementală a efectuat 2 potriviri și a produs 2 concluzii; reconstrucția completă a efectuat 50.002 potriviri și a obținut aceeași închidere.

Raportul păstrează și timpii observați pentru construirea memoriei, interogări, inferență, importul SQLite și redeschiderea bazei. Sunt măsurători locale ale unei singure rulări, cu un catalog mic și distribuția declarată în script. Nu sunt o estimare a latenței unui API și nici o validare a tuturor tipurilor de reguli pe milioane de fapte.

Scriptul acceptă și alte dimensiuni. Baza temporară este închisă și eliminată după verificare; raportul SOP rămâne în pachet. [Testele depozitului](../../tests/storage.test.mjs) verifică separat indexurile, restaurarea, consistența paginilor, respingerea cursurilor expirate și transportul efectiv.


## 11. Ingestie verificată și ferestre de candidați în v5

`previewImport(entries, {policy, expectedSnapshot})` și `importEntries(entries, {policy, expectedSnapshot})` folosesc aceeași decizie de actualizare. Un entry conține `fact`, `source`, `observedAt` (posibil `null`). Preview nu modifică fapte sau generație; apply rulează verificarea snapshotului și întregul lot într-o tranzacție. Un lot identic este no-op. Pentru politicile precise, consumatorii și dovada de utilitate vezi [procedura pachetelor](../knowledge/README.md).

API-urile vechi `importFacts` și `importSop` rămân operații autoritare de înlocuire; nu trebuie folosite pentru a ocoli o respingere a importului verificat. `importSop` nominal păstrează acum metadatele individuale `kb.evidence`. `info()` întoarce și identitatea snapshotului.

`query` acceptă `maxExamined`, implicit 10.000 (1..1.000.000). SQL construiește o fereastră limitată de candidați înaintea filtrelor reziduale; egalitățile între variabile directe sunt verificate în SQL în interiorul ferestrei, apoi matcherul confirmă rezultatul. La epuizarea ferestrei, `budgetExhausted=true`, `complete=false` și cursorul avansează. O pagină parțială poate fi goală. O graniță exactă poate necesita o ultimă pagină goală pentru confirmarea finalului. Limita nu este un deadline al operației SQLite; baza sincronă poate ocupa firul gazdei în timpul query-ului.

Paginarea continuă să certifice numai un selector și un snapshot. [Testele v5](../../tests/v5-store.test.mjs) includ grafuri cu bucle rare și pagini goale intermediare, tocmai pentru a nu confunda limita rezultatelor cu limita muncii.
