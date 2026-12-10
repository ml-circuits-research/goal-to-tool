# Semantica executabilă a buclei

Motorul alternează între verificarea scopului, căutarea unei continuări, executarea unui apel și integrarea observației. Aceleași operații sunt folosite pentru catalogul de fișiere și pentru catalogul API. Semantica domeniului este în contracte și reguli; algoritmii operațiilor sunt în adaptoare. [Modelul](model.md) separă aceste componente, iar [walkthrough-ul](../examples/workspace.md) arată o execuție completă.

Invarianta centrală este: **o capacitate declarată justifică explorarea unui plan; faptele confirmate și consecințele lor justificate permit execuția și satisfacerea scopului.** Un port de ieșire viitor nu este introdus ca fapt în memorie.

## 1. Cererea produce obligații verificabile

[Interpretorul](../../lib/goals.mjs) cere o rădăcină `semantic-goal.task` adresată lui `assistant`. Conceptul său este legat prin `goal.intent` de una sau mai multe obligații `goal.want`. Ordinea este utilizată de regresia reactivă; planificarea globală păstrează toate condițiile împreună. Variabilele acestor obligații poartă numele rolurilor din task.

De exemplu, catalogul API definește activarea astfel:

```sop
@activate_intent goal.intent concept="activate" description="Ensure that the specified workspace is active."
@activate_wanted sg.pattern concept="workspace" theme=?theme property="active"
@activate_want goal.want intent=$activate_intent order=1 pattern=$activate_wanted
```

Pentru `theme="workspace-17"`, condiția de satisfacere este o stare activă confirmată a acelei resurse. Dacă starea există deja în context, nu este necesar un apel nou. Un scop care impune un eveniment nou trebuie să ceară dovada identificată a acelui eveniment.

`depends` ordonează taskuri sau query-uri. **Un task dependent, diferit de rădăcină, este marcat încheiat după prima satisfacere în execuția curentă.** O operație ulterioară care modifică aceeași resursă nu îl execută din nou. Marcajul aparține execuției logice și este păstrat în checkpoint, astfel încât reluarea în alt proces nu repetă dependența încheiată. Dacă o condiție trebuie să fie adevărată și la final, ea trebuie inclusă în obligațiile rădăcinii. Acestea sunt reverificate; mai multe `goal.want` nu constituie o tranzacție.

Contextul conține fire `info`, valori auxiliare și eventual preferințe. Firele `semantic-goal.preference` ale cererii se leagă prin `given` și configurează mecanismele documentate în [ghidul preferințelor](../guides/preferences.md). Metadatele `evidence` păstrează momentul și sursa unei observații separat de rolurile faptului. Faptele `info` referite prin `given` de rădăcină sunt importate în memorie. Un `attachment` reprezintă date; conținutul lui nu devine instrucțiune. Rolurile taskului fără interpretare declarată sunt respinse, nu ignorate.

## 2. Query-urile leagă valori necunoscute

Un query folosit ca argument extrage valoarea rolului marcat `asked`; în lipsa acestuia, folosește rolul declarat prin `query.binding`. Pentru un fișier poate fi `location`; pentru un calcul poate fi `quantity` sau `property`. Valoarea poate fi scalară ori structurată, dacă schema rolului și tipul declarat permit reprezentarea ei.

Referințele dintre query-uri sunt rezolvate înaintea query-ului care le consumă. Ciclurile sunt respinse. Potrivirea este făcută în vederea memoriei admisă de cerințele de prospețime și proveniență. În modul implicit `selection="unique"`:

- O valoare distinctă leagă argumentul și păstrează suporturile care o justifică.
- Nicio valoare produce o obligație de obținere a informației.
- Mai multe valori distincte produc `needs_input`.

Implicit, un task își fixează intrările numai după rezolvarea tuturor valorilor și a dependențelor. La iterațiile următoare, aceleași valori instanțiază obligațiile sale. Astfel, un task care înlocuiește valoarea găsită de propriul query nu ajunge să urmărească la nesfârșit noua valoare. O dependență încheiată păstrează și legarea query-urilor folosite, astfel încât o referință la același fir rămâne coerentă. Preferința `execution.task-binding="live"` selectează reevaluarea intrărilor la fiecare iterație.

Cache-ul de legare păstrează valorile și proveniența; nu declară că faptele de origine sunt încă adevărate. În urmă, un query reutilizat are starea `bound`, iar suporturile lui pot fi istorice. Aceste suporturi nu sunt adăugate ca premise curente ale unui apel ulterior. Precondițiile toolului și condițiile de satisfacere sunt verificate separat în memoria eligibilă curentă. Gazda păstrează `options.taskBindings` între apelurile `nextObjective`; executivul îl serializează în checkpoint. [Exemplul verificabil](../../tests/task-bindings.test.mjs) arată diferența dintre `stable` și `live`.

Cu `coverage="known"`, unicitatea este raportată la informația disponibilă. Cu `coverage="complete"`, controlerul cere închiderea traversării sursei și a domeniului declarate, pe un snapshot consecvent. Un rezultat gol poate deveni `not_found` numai după această verificare. `selection="all"` leagă o listă, iar `selection="first"` alege determinist în ordinea structurală canonică. Alegerea valorilor și exhaustivitatea sunt opțiuni separate. Absența unui fapt nu este negație. Un fapt negativ trebuie afirmat explicit. Profilul nu transformă automat `polarity=asked` într-o politică de răspuns da/nu și nu interpretează implicit cuantificatori sau superlative.

## 3. Regresie și planificare globală

[Planificatorul](../../lib/planner.mjs) pornește de la prima obligație nesatisfăcută. Poate folosi un fapt existent, o capacitate `tool.provide` sau concluzia unei reguli. Alternativele de furnizori formează ramuri de alegere; precondițiile unui furnizor trebuie satisfăcute împreună.

Potrivirea este direcțională: un selector poate cere numai unele roluri, iar valorile prezente sunt unificate structural. Fiecare instanță de tool sau regulă primește variabile proaspete. Substituțiile circulă între premise, fără a confunda două utilizări independente ale aceluiași nume. Unificarea respinge legările recursive; căutarea evită reapariția aceluiași scop, modulo redenumirea variabilelor, pe ramura curentă.

În domeniul API, `workspace.activate` cere `eligible`. Regula de eligibilitate cere workspace-ul cu proprietarul său și abonamentul `pro` al acelui proprietar. Regresia prin regulă poate descoperi `account.inspect`, chiar dacă abonamentul nu era menționat în cererea utilizatorului.

Agenda de regresie este best-first, ordonată după o limită inferioară conservatoare a costului. Cache-ul păstrează candidații unor patternuri echivalente modulo redenumirea variabilelor, nu toate răspunsurile unui tabling SLG. Limitele de soluții și expansiuni pot trunchia rezultatul.

O gardă încă nelegată poate rămâne posibilă în căutarea optimistă. Ea trebuie verificată pe valori confirmate înainte ca inferența să producă efectiv concluzia. Planul nu poate suplini această verificare printr-o presupunere.

Dovada se transformă într-un graf finit de apeluri. Apelurile identice din același candidat sunt reunite, iar muchiile de dependență sunt reunite cu ele. Rezultatele încă necunoscute primesc porturi `agent.output`, referite de argumentele viitoare. Graful este verificat pentru cicluri. Regulile nu devin apeluri: ele leagă justificări și transmit dependențele către apelurile care obțin premisele.

Pentru scopuri conjunctive cu efecte care interferează, [planificatorul global](global-planning.md) caută în spațiul finit al modelelor `tool.transition` și `tool.effect`. Aplică adăugări și ștergeri asupra unor copii ipotetice, recalculează consecințele și caută o stare în care toate condițiile sunt adevărate. A* folosește o coadă de priorități, o limită inferioară de cost, stări persistente și un domeniu finit de valori, cu bugete explicite. Condițiile incompatibile ale aceleiași identități sunt detectate înaintea efectelor.

Modul `global` cere modele pentru scrierile folosite. Când lipsesc observații, regresia poate furniza un prim apel de citire sau calcul pur, după care căutarea globală se reia. Modul `auto` activează această căutare pentru conjuncții a căror parte relevantă are modele suficiente; în celelalte cazuri păstrează regresia. Niciun fapt ipotetic al căutării nu este introdus în memoria confirmată.

## 4. Inferența produce cunoaștere confirmată

[Motorul de reguli](../../lib/inference.mjs) completează căutarea înapoi prin aplicarea regulilor asupra memoriei. O regulă are premise `rule.when`, o singură concluzie `rule.then` și opțional gărzi. Variabilele concluziei și ale gărzilor trebuie să provină din premise; concluzia trebuie să folosească un concept `derived`.

Gărzile implementate compară valori sau testează apartenența la o listă. Nu calculează automat valori noi, nu construiesc termeni funcționali și nu inventează entități. Comparațiile numerice nu convertesc textul implicit în număr. Negația explicită este un fapt de potrivit; lipsa unei premise nu este tratată drept negație.

Inferența face join între premise, verifică gărzile și adaugă concluzii complet determinate, cu suporturile fiecărei dovezi. Repetă rundele până la un punct fix sau până la limita configurată. O rundă este integrată atomic. Dacă două concluzii atribuie valori incompatibile aceleiași identități derivate, rezultatul este `invalid_knowledge`, în locul unei alegeri dependente de ordinea regulilor.

Strategia implicită este incrementală. După prima închidere, evaluările noi sunt ancorate în fapte adăugate sau actualizate. După retragerea suporturilor, concluziile afectate sunt căutate din nou pentru a găsi eventuale dovezi alternative. Strategia `full` este o referință de verificare care nu refolosește cursorul incremental. [Documentația stocării și inferenței](storage.md) descrie indexurile, diferențele și proprietățile testate.

Regresia explică **ce trebuie aflat**; inferența confirmă **ce rezultă din ceea ce s-a aflat**. O regulă nu apelează singură un API și nu modifică lumea.

## 5. Politicile filtrează și ordonează candidații

[Politicile](../../lib/policy.mjs) au trei forme: `policy.scope` permite sau interzice categorii de tooluri pentru `query` sau `task`; `policy.forbid` exclude un tool; `policy.penalty` adaugă un cost nenegativ. Interdicțiile și penalitățile pot avea o condiție exprimată printr-un pattern asupra faptelor cunoscute.

Implicit, un query poate folosi calcule pure și citiri, fără scrieri. Un task poate avea efecte, sub rezerva politicilor declarate. Condițiile dependente de argumente viitoare sunt reevaluate după legarea lor; executivul verifică din nou admisibilitatea apelului selectat înainte de invocare.

Preferințele cererii pot dezactiva un tool, adăuga o penalitate, restrânge retry-urile sau interzice scrierile. Ele nu anulează interdicțiile catalogului. Bugetele cererii sunt restrânse de limitele ferme furnizate de gazdă. Opțiunile neinterpretate sunt erori, nu comentarii ignorate.

Precondiția de domeniu și politica au roluri distincte: un workspace poate fi eligibil în API, iar sesiunea poate interzice activarea. O penalitate ordonează candidații rămași și nu anulează o interdicție. Planificatorul compară suma costurilor efective ale apelurilor distincte; egalitățile sunt departajate determinist.

## 6. Circuitul SOP este granița efectivă de execuție

[Executivul](../../lib/engine.mjs) selectează un apel fără dependențe restante, cu argumente determinate. Verifică toate precondițiile în memoria confirmată, apoi serializează planul. [Decodorul](../../lib/calls.mjs) citește circuitul SOP emis și verifică identitatea contractului, porturile, tipurile, referințele, dependențele și tokenurile comenzii. Adaptorul primește valorile decodate din acel circuit.

Parametrii sunt intrări ale apelului. `tool.local` declară variabile obținute din precondiții, păstrate pentru verificarea rezultatului. `tool.output` declară valori produse ulterior. O variabilă de ieșire nu poate fi folosită drept informație deja disponibilă în precondițiile aceluiași tool.

Executabilul și tokenurile `argv` sunt separate. Nu se compune o expresie shell din metadate. Un adaptor real decide cum transmite valori structurate unui API, unui proces sau unui solver; contractul păstrează aceleași obligații semantice.

Numai apelul `selected=true` este executat. După observație, continuarea este recompilată din noua memorie. Grafurile individuale sunt finite și nu au `if` sau `while`; repetarea aparține executivului. Acesta este mecanismul de rescriere implementat.

## 7. Valorile structurate rămân date

[Tipurile](../../lib/types.mjs) includ primitive, restricții scalare cu enumerări sau intervale, recorduri, liste și uniuni. Definițiile sunt finite și nerecursive. Validarea verifică și compatibilitatea utilizărilor unei variabile în porturi și rolurile faptelor.

[Codificarea valorilor](../../lib/values.mjs) folosește fire semantic-goal auxiliare: `value-record`, `value-list`, `value-field`, `value-item` și `value-null`, alături de text și valori numerice sau Boolean. Ele pot fi referite din rolurile compatibile și din argumentele circuitului compilat. Porturile viitoare și valorile literale au referințe cu destinații distincte, verificate de decodor.

Structura este opacă pentru mecanismul de control: un câmp al unui record care seamănă cu o referință sau o instrucțiune rămâne date. Cheile duplicate, pozițiile invalide, ciclurile, referințele nepotrivite și depășirea bugetelor de decodare sunt respinse. Schema semantic-goal upstream nu este modificată pentru a introduce aceste valori.

## 8. Observația este validată ca lot coerent

Validarea verifică sintaxa semantic-goal, operația și toolul, rezultatul declarat, schemele faptelor și patternurile permise. Toate observațiile obligatorii trebuie satisfăcute. Intrările și variabilele locale legate rămân fixate în această verificare.

O ieșire `scope="call"`, implicită, are o singură legare coerentă în întregul lot. De exemplu, același port nu poate afirma două versiuni diferite în două fapte. `scope="row"` permite valori diferite între faptele unui rezultat multiplu, precum căile returnate de o căutare. Acest scop este per fapt, fără a inventa o relație de grupare între rânduri. [Matcherul lotului](../../lib/outcomes.mjs) verifică simultan acoperirea faptelor și satisfacerea cerințelor obligatorii.

Două fapte incompatibile pentru aceeași cheie de stare în același lot sunt respinse înaintea invalidărilor sau inserărilor. O observație nu poate introduce taskuri sau query-uri executabile. Respingerea păstrează memoria anterioară; ea nu inversează un efect deja produs în lumea externă.

## 9. Memoria păstrează identități și justificări

[Starea](../../lib/state.mjs) oferă indexuri pe concept, rol–valoare, identitate compusă, fapt exact și suporturi inverse, folosite de planificator, inferență și evaluarea politicilor. Cheile `fact.key` stabilesc identitatea informației curente. O versiune nouă a aceluiași workspace înlocuiește versiunea activă precedentă; istoricul rămâne disponibil. Un magazin extern SQLite păstrează corpusul mai mare și livrează pagini relevante printr-un protocol SOP utilizabil din Node și browser. Memoria activă nu trebuie să conțină întregul depozit; [analiza frontierelor](../../knowledge/retrieval-frontiers.mjs) regresează din scop pentru a selecta condițiile de recuperat.

`tool.invalidate` retrage faptele afectate de un rezultat. Faptele `derived` păstrează suporturile dovezii folosite; pierderea unui suport le retrage, apoi propagarea continuă tranzitiv. Inferența poate rederiva un rezultat din alte premise încă valabile. Faptele `receipt` păstrează dovezi istorice fără înlocuirea automată pe cheie.

Eligibilitatea temporală este o vedere a dovezilor: `max-age`, `observed-after`, `current-run` și sursa cerută pot exclude o informație fără a rescrie semnificația faptului. Timpul unei concluzii inferate este limitat de cel mai vechi suport. Reobservarea aceleiași valori actualizează metadata dovezii, chiar dacă valoarea semantică nu s-a schimbat. Căutarea externă păstrează separat certificatul de acoperire a sursei; numărul faptelor găsite nu ține loc de exhaustivitate.

Schimbarea proprietarului din demonstrația API retrage eligibilitatea veche. Abonamentul fostului proprietar poate rămâne adevărat, dar nu mai justifică activarea resursei. Prin urmare, numărul faptelor, numărul nodurilor planului și satisfacerea premiselor intermediare nu sunt indicatori monotoni ai apropierii de scop. [Urmele de progres](progress.md) leagă aceste schimbări de obligațiile concrete.

## 10. Reîncercări și efecte incerte

Pentru fiecare acțiune concretă, identificată prin contract și argumente, executivul păstrează amprenta faptelor relevante pentru precondițiile, capacitățile și condițiile politicilor sale. O încercare deja făcută este exclusă cât timp această amprentă rămâne identică. Informația fără legătură cu acel apel nu îl reactivează. Funcțiile pure au suplimentar memoria rezultatelor cât timp dovezile observate sunt active.

`retry` este permis numai pentru un rezultat care confirmă lipsa efectului. Contorul este **per acțiune concretă și per rulare**; primirea unor fapte noi nu resetează limita. Argumente diferite, precum o versiune nouă după conflict, identifică o altă acțiune. `disable` elimină toolul pentru restul rulării; `stop` produce o oprire explicită.

Pentru o scriere cu rezultat incert, `tool.reconcile` indică toolul de verificare și portul care primește identitatea operației originale. Verificarea trebuie să confirme acea operație și un rezultat de succes compatibil cu argumentele și premisele ei. Abia apoi sunt integrate faptele și invalidările originale. Lipsa confirmării produce `needs_observation`; declarația `idempotent` nu produce singură o dovadă.

Jurnalul durabil păstrează identitățile, memoria și controlerul între procese. Intenția apelului este confirmată în jurnal înaintea invocării; observația acceptată produce apoi un checkpoint nou. Sunt disponibile adaptoare de fișiere Node și IndexedDB. Registrul efectelor externe aparține adaptorului serviciului și rămâne distinct de jurnalul agentului. [Demonstrația de restart](persistence.md) întrerupe un proces după un efect ne-idempotent și reia în alt proces prin reconcilierea identității originale.

## 11. Generalitate, bugete și interfața de integrare

`runAgent` primește catalogul, cererea, contextul, adaptorul `invoke`, identitatea execuției și limitele; opțional primește jurnalul, magazinul extern și un ceas injectat. Preferințele semantic-goal configurează utilizarea acestor capacități. Adaptoarele și accesul efectiv la resurse sunt furnizate de gazdă. Adaptorul primește contractul, argumentele, identitatea operației și `argv`; întoarce observația semantic-goal. Raportul păstrează apelurile, circuitele, observațiile, istoricul și starea finală. Schemele și detaliile tipurilor sunt în [referință](../reference/schemas.md).

Limitele implicite ale regresiei sunt adâncime `18`, `15 000` expansiuni și `256` soluții; bucla permite `40` operații. Căutarea globală are implicit `2 000` stări expandate, adâncime `30` și `50 000` încercări de instanțiere. Inferența are bugete separate pentru runde, potriviri și fapte derivate. În regresie, `agent.plan.complete=true` indică absența trunchierii explorării; în global, indică un plan finit găsit pentru conjuncția modelată, fără a afirma enumerarea tuturor alternativelor. Succesul execuției este `status="solved"`, după verificarea condițiilor cererii.

Regresia alege un candidat pentru condiția curentă. Planificarea globală poate minimiza costul secvenței în spațiul finit al modelelor declarate, dar nu construiește o politică contingentă optimă pentru toate rezultatele posibile ale mediului. Rezultatele diferite de predicție sunt observate și provoacă replanificare; un model contrazis de observația rezultatului său declarat este dezactivat pentru execuția curentă. Interfața poate descrie operații foarte diferite, inclusiv recorduri, liste, comenzi și API-uri. **Această generalitate a interfeței nu echivalează cu interpretarea oricărei logici posibile.** Profilul implementat rămâne unificare, reguli restricționate, gărzi, căutare limitată și control bazat pe observații.

Un calcul simbolic complex, un optimizator sau un solver de constrângeri poate fi expus ca tool: primește date tipate, produce soluție ori alt rezultat declarat, iar alte tooluri consumă aceste fapte. Un verificator separat poate confirma o proprietate cerută înainte de continuare. Nucleul compune aceste capacități; nu reconstruiește algoritmul intern din descrierea textuală. Învățarea semanticii toolurilor și formalizarea limbajului natural sunt în afara acestei bucle.
