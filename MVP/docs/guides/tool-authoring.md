# Cum descrii semantica unui tool nou

Pentru integrarea v6 pornind de la **cod și documentație existente**, începe cu [procedura coding agentului](../tools/authoring.md) și [schema bindingurilor](../tools/bindings.md). Acest ghid dezvoltă contractul semantic pe domeniul workspace și rămâne valabil pentru adaptoare scrise manual sau legate declarativ.

Pentru a compune un tool, motorul trebuie să cunoască **relația dintre datele disponibile, condițiile apelului și rezultatele observabile**. Numele parametrilor explică interfața; patternurile explică de ce apelul poate ajuta la cerere. Algoritmul intern rămâne în adaptor.

Acest ghid folosește un domeniu API complet: inspectarea și activarea unui workspace. [Catalogul integral](../../examples/workspace/catalog.sop) conține toate schemele, variabilele, regulile și rezultatele, fără referințe către catalogul de fișiere. [Simulatorul](../../src/workspace-simulation.mjs) implementează starea API, iar [cele cinci cazuri](../../examples/workspace/scenarios.sop) folosesc același catalog. Nu există ramuri după identificatorul scenariului în planificator sau în adaptoare.

## 1. Începe cu condiția de satisfacere

Cererea semantică este:

```sop
@task semantic-goal.task concept="activate" agent=assistant theme="workspace-17"
```

Sensul executabil al lui `activate` este declarat separat de orice tool:

```sop
@activate_intent goal.intent concept="activate" description="Ensure that the specified workspace is active."
@activate_wanted sg.pattern concept="workspace" theme=?theme property="active"
@activate_want goal.want intent=$activate_intent order=1 pattern=$activate_wanted
```

`?theme` se leagă de `workspace-17`. Scopul devine existența unei dovezi actuale că această resursă este activă. Nu se impune apelarea unei anumite operații. Dacă starea activă este deja confirmată în context, execuția poate avea zero apeluri.

Decizia de modelare este importantă: „asigură starea activă” și „execută acum o activare identificată” au condiții de satisfacere diferite. Pentru a doua cerere trebuie modelată o dovadă a evenimentului solicitat și identitatea lui, apoi cerută explicit în `goal.want`. Un câmp `description` nu schimbă această semantică.

## 2. Definește vocabularul comun

Un tool nu își inventează o reprezentare privată pentru informația pe care alte tooluri trebuie să o consume. În acest domeniu există cinci concepte:

| Concept | Roluri și sens | Identitate și durată |
|---|---|---|
| `workspace` | `theme`: ID; `property`: `draft` sau `active`; `quantity`: versiune; `possessor`: ID-ul contului proprietar | Stare curentă, cheia `theme` |
| `subscription` | `theme`: cont; `property`: planul `basic` sau `pro`; `quantity`: versiunea contului | Stare curentă, cheia `theme` |
| `eligible` | `theme`: workspace; `purpose`: operația permisă, aici `activate` | Fapt derivat, susținut de stări observate |
| `problem` | `theme`: resursa sau operația; `property`: codul problemei | Dovadă istorică |
| `operation` | `theme`: identitatea operației originale; `property`: `confirmed` | Confirmare istorică |

Schema efectivă a resursei este:

```sop
@workspace fact.spec concept="workspace" mode="state" description="Observed workspace snapshot; quantity is its optimistic concurrency version."
@workspace_id fact.slot fact=$workspace role="theme" datatype="string" required=true
@workspace_status fact.slot fact=$workspace role="property" datatype="string" required=true
@workspace_version fact.slot fact=$workspace role="quantity" datatype="integer" required=true
@workspace_owner fact.slot fact=$workspace role="possessor" datatype="string" required=true
@workspace_key fact.key fact=$workspace role="theme" order=1
```

Un fapt observat `workspace` trebuie să conțină toate aceste roluri. Un selector poate cere numai ID-ul sau ID-ul și starea. Cheia spune că versiunea nouă înlocuiește informația curentă despre aceeași resursă; versiunile vechi rămân în istoric.

Tipurile nu definesc singure semantica: două câmpuri întregi pot reprezenta o versiune sau o cantitate. Sensul rolului se declară pentru fiecare concept și se păstrează între producători și consumatori. Dacă o sursă numește planul `premium`, adaptorul poate normaliza la conceptul canonic convenit; pentru o echivalare dependentă de alte fapte se declară o regulă explicită.

Un port poate folosi și un record, o listă, o uniune sau un tip scalar restrâns prin enumerare ori interval. Aceste tipuri se declară prin `type.spec` și câmpurile asociate. Valorile structurate sunt transportate prin fire semantic-goal auxiliare, apoi decodate în valorile native primite de adaptor. Nu trebuie transformate în text liber pentru a traversa motorul. [Referința tipurilor](../reference/schemas.md) și [testele de compunere cu date structurate](../../tests/structured.test.mjs) arată profilul executabil; definițiile recursive de tip nu sunt incluse.

## 3. Separă intrările, ieșirile și variabilele locale

Contractul activării începe astfel:

```sop
@activate tool.spec name="workspace.activate" handler="workspace.activate" kind="write" cost=1 retries=0 idempotent=true description="Activate a draft workspace using an expected version; only pro owners qualify."
@activate_resource tool.param tool=$activate name="resource" variable=?resource datatype="string" required=true
@activate_version tool.param tool=$activate name="version" variable=?version datatype="integer" required=true
@activate_owner tool.local tool=$activate variable=?owner datatype="string" description="Owner obtained from the confirmed workspace precondition."
@activate_new_version tool.output tool=$activate name="newVersion" variable=?newVersion datatype="integer"
```

Acesta este un fragment al catalogului complet; celelalte ieșiri descriu datele care pot apărea la conflict sau refuz.

`resource` și `version` sunt argumente transmise adaptorului. `owner` este o variabilă locală: se leagă din precondiții și constrânge validarea rezultatului, fără a fi un parametru API suplimentar. `newVersion` este necunoscută înaintea execuției și trebuie observată după apel.

Declarațiile distincte împiedică o confuzie frecventă: o valoare dintr-o precondiție este deja disponibilă sau trebuie obținută înainte; o valoare de ieșire este produsă de apel. Nu se declară aceeași variabilă în ambele categorii. Pentru o funcție care primește text și produce alt text, se folosesc, de exemplu, `?inputText` și `?outputText`.

Implicit, o ieșire are `scope="call"`: toate faptele observației care o folosesc trebuie să lege aceeași valoare. Dacă o căutare întoarce mai multe rânduri și fiecare rând are alt ID sau altă cale, acea ieșire se declară `scope="row"`. O listă tipată poate reprezenta, în schimb, o singură valoare a unei ieșiri `call`. Alegerea dintre aceste două reprezentări trebuie să reflecte felul în care consumatorii folosesc rezultatul.

Toate datele care afectează alegerea sau executarea trebuie reprezentate în argumente ori în precondiții verificabile. Dacă adaptorul citește o resursă externă, versiunea așteptată permite detectarea schimbărilor dintre plan și execuție.

## 4. Declară precondițiile și rezultatul posibil

```sop
@activate_draft sg.pattern concept="workspace" theme=?resource property="draft" quantity=?version possessor=?owner
@activate_eligible sg.pattern concept="eligible" theme=?resource purpose="activate"
@activate_active sg.pattern concept="workspace" theme=?resource property="active" quantity=?newVersion possessor=?owner
@activate_need_draft tool.need tool=$activate order=1 pattern=$activate_draft
@activate_need_eligibility tool.need tool=$activate order=2 pattern=$activate_eligible
@activate_provide tool.provide tool=$activate pattern=$activate_active
```

Aceste relații permit o deducție concretă: dacă se cere `workspace-17` activ, acest tool este un candidat. Pentru apel sunt necesare o observație a stării `draft`, versiunea ei și eligibilitatea. Cererea nu trebuie să enumere aceste pregătiri.

`tool.provide` declară o capacitate posibilă. Nu garantează succesul, nu produce un fapt și nu confirmă eligibilitatea. Ea permite planificatorului să regreseze de la rezultatul dorit la condițiile necesare. La execuție, toate precondițiile trebuie găsite în memoria confirmată.

Ordinea `tool.need` stabilește ordinea rezolvării precondițiilor în implementarea curentă. Legăturile dintre variabile transmit informația între ele. Un ID necunoscut, produs de o inspectare, poate deveni ulterior argumentul unui alt apel.

## 5. Pune cunoașterea auxiliară într-o regulă

Proprietarul cu abonament `pro` face workspace-ul eligibil pentru activare:

```sop
@pro_eligibility rule.spec name="pro-owner-can-activate"
@rule_owner sg.pattern concept="workspace" theme=?resource possessor=?account
@rule_subscription sg.pattern concept="subscription" theme=?account property="pro"
@rule_eligible sg.pattern concept="eligible" theme=?resource purpose="activate"
@eligibility_owner rule.when rule=$pro_eligibility order=1 pattern=$rule_owner
@eligibility_subscription rule.when rule=$pro_eligibility order=2 pattern=$rule_subscription
@eligibility_result rule.then rule=$pro_eligibility pattern=$rule_eligible
```

Aplicarea regulii nu face o cerere API și nu schimbă lumea. Ea produce o consecință logică din fapte confirmate. Variabilele concluziei provin din premise; regula nu inventează un ID de cont sau workspace.

Regula are două utilizări complementare. În căutarea înapoi, explică ce informații trebuie obținute pentru `eligible`. În inferența asupra memoriei, produce efectiv faptul derivat după confirmarea premiselor. De aceea `account.inspect` poate fi descoperit chiar dacă cererea inițială nu menționează un abonament.

Dovada eligibilității depinde de versiunea resursei și de abonamentul observat. Dacă proprietarul se schimbă, vechiul suport este invalidat. Pentru noul proprietar poate fi necesară o altă inspectare. Simpla păstrare permanentă a lui `eligible` ar autoriza greșit o operație.

O regulă auxiliară este diferită de o preferință și de o constrângere: ea afirmă o relație adevărată în model. O preferință ordonează candidați admisibili; o constrângere interzice anumite apeluri. Costul declarat de acest catalog este o preferință numerică; regula de eligibilitate este o condiție de domeniu. Ea nu simulează o preferință printr-un fapt inventat.

De exemplu, următoarea declarație suplimentară interzice activarea în scopul executării unui task:

```sop
@forbid_activation policy.forbid tool=$activate purpose="task"
```

Aceasta este o variantă de politică, nu o linie a catalogului celor cinci demonstrații. Referința `$activate` este definită în catalogul de mai sus. Resursa poate fi eligibilă în sensul API și totuși apelul să fie inadmisibil în sesiunea respectivă. [Testele domeniului](../../tests/workspace.test.mjs) verifică această situație cu zero activări.

`policy.penalty` adaugă un cost nenegativ unui candidat admis, iar `policy.scope` stabilește ce categorii de tooluri sunt permise pentru `query` sau `task`. O penalitate nu anulează o interdicție. În profilul implicit, rezolvarea unui query poate folosi citiri și calcule pure; un efect de scriere trebuie justificat de scopul unui task. Referința completă a acestor câmpuri este în [scheme](../reference/schemas.md).

## 6. Descrie toate rezultatele relevante ale apelului

Contractul nu se termină la cazul favorabil. Catalogul complet declară:

| Rezultat | Efect în lume | Observație necesară | Continuare |
|---|---|---|---|
| `ok` | Activarea a fost aplicată | Workspace activ, versiune nouă și același proprietar | Actualizare și verificarea scopului |
| `already` | Nicio modificare nouă | Workspace deja activ | Actualizare și verificarea scopului |
| `conflict` | Activarea nu s-a aplicat | Starea, versiunea și proprietarul actuale | Invalidare și replanificare |
| `denied` | Nicio modificare | Abonamentul observat și problema | Oprire explicită |
| `missing` | Nicio modificare | Problema pentru resursa cerută | Invalidarea vechii stări și oprire |
| `uncertain` | Efect necunoscut agentului | Nicio afirmație de succes neconfirmată | Reconciliere |

Pentru succes:

```sop
@activate_ok tool.outcome tool=$activate name="ok" action="continue" applied="yes"
@activate_ok_observed tool.observe outcome=$activate_ok pattern=$activate_active required=true
@activate_selector sg.pattern concept="workspace" theme=?resource
@activate_ok_invalidate tool.invalidate outcome=$activate_ok pattern=$activate_selector
```

Selectorul de invalidare este legat exclusiv din intrarea `resource`. Noua stare este integrată după acceptarea întregii observații. Nu poate fi păstrată simultan și starea curentă `draft`, și starea curentă `active` pentru aceeași cheie.

La conflict se folosesc ieșiri separate pentru proprietarul și starea nou observate. Acestea nu sunt obligate să coincidă cu proprietarul vechi din precondiție. La succes, identitatea proprietarului este verificată față de acea precondiție. Această diferență este parte din semantica operației, nu un detaliu de serializare.

## 7. Scrie adaptorul la aceeași graniță semantică

Adaptorul primește ID-ul workspace-ului și versiunea așteptată. Implementarea din simulator:

1. Caută resursa în tabela reală a simulatorului.
2. Compară versiunea curentă cu cea transmisă; la diferență întoarce `conflict`, fără activare.
3. Verifică abonamentul proprietarului efectiv, deoarece lumea se poate fi schimbat după observație.
4. Schimbă `draft` în `active` și incrementează versiunea.
5. Înregistrează rezultatul sub identitatea operației și emite un circuit semantic-goal.

Nu există o funcție care primește numele scenariului și întoarce răspunsul așteptat. Fișierele de incidente injectează schimbări înaintea unui anumit apel sau pierderea răspunsului după efect. Scopul, planul și continuarea sunt calculate de motor.

Într-o integrare reală, același adaptor poate apela un endpoint cu verificare de versiune. Metoda HTTP, endpointul, autentificarea și conversia răspunsului sunt responsabilități ale adaptorului. Un singur handler generic poate deservi mai multe contracte concrete, dar fiecare operație planificabilă are nevoie de propriile relații semantice.

Pentru o comandă, separarea este identică: executabilul și tokenurile `argv` descriu apelarea, iar precondițiile și observațiile descriu semnificația. Un tool „execută orice comandă” care promite doar text și cod de ieșire nu spune, prin aceasta, că poate satisface un scop precum activarea unui workspace.

## 8. Corelează efectele incerte cu operația originală

```sop
@activate_uncertain tool.outcome tool=$activate name="uncertain" action="reconcile" applied="unknown"
@activate_reconcile tool.reconcile tool=$activate using=$status port="operation" receipt=$status_confirmation
@status_confirmation sg.pattern concept="operation" theme=?operation property="confirmed"
```

Toolul de reconciliere primește identitatea activării originale, nu identitatea propriului apel. El trebuie să întoarcă acea confirmare și faptele rezultatului original. Executivul verifică ambele legături înainte de a integra succesul și invalidările sale.

În simulator, registrul operațiilor împiedică reaplicarea unui efect pentru aceeași identitate. Refolosirea identității cu alte argumente este respinsă. O integrare cu servicii externe trebuie să lege identitatea de mecanismul real de deduplicare sau de registrul operațiilor. Declarația `idempotent` descrie comportamentul, dar nu fabrică o confirmare lipsă.

## 9. Verifică sensul, nu doar forma catalogului

Comenzile de verificare sunt:

```sh
node --test tests/workspace.test.mjs
node scripts/workspace-demo.mjs
```

Testele verifică separat starea efectivă a resursei, informația agentului, absența activării pentru planul `basic`, redescoperirea noului proprietar după conflict și existența unui singur efect după reconciliere. [Walkthrough-ul](../examples/workspace.md) urmărește aceleași rezultate în circuitele generate.

Pentru un tool nou, întrebările de revizie sunt concrete: ce fapt satisface cererea; ce argumente trebuie cunoscute; din ce observații vin; ce relații permit deducerea precondițiilor; ce schimbări invalidează informația; ce dovadă produce fiecare rezultat; și cum este identificat un efect dacă răspunsul se pierde. Dacă aceste întrebări au răspunsuri declarative compatibile, motorul poate compune toolul cu ceilalți producători și consumatori ai aceluiași vocabular.

O interfață arbitrară și o logică arbitrară sunt două cerințe diferite. Un solver, un optimizator sau o comandă de calcul poate primi date structurate și întoarce rezultate declarate, fără ca nucleul să îi implementeze algoritmul. Regula auxiliară explică relații în profilul logic al motorului; adaptorul execută calculul care depășește acel profil. Dacă folosirea unui rezultat cere o verificare suplimentară, un tool verificator poate produce faptul necesar continuării. Generalitatea constă în compunerea acestor contracte explicite, nu în extragerea automată a semanticii dintr-o listă de parametri.

## 10. Adaugă un model de efecte dacă toolul participă la planificarea globală

Pentru o scriere care trebuie ordonată împreună cu alte scrieri, declară și `tool.transition`/`tool.effect`. Modelul identifică un rezultat al contractului și explică adăugările și ștergerile de stare. El trebuie să acopere efectele de stare relevante; altfel căutarea ar putea presupune că o condiție rămâne adevărată după un tool care o invalidează.

[Domeniul deployment](../../examples/global/catalog.sop) declară explicit că pornirea înlocuiește starea oprită a serviciului. Migrarea cere serviciul oprit. Din aceste relații, motorul găsește ordinea migrare → pornire pentru scopul conjunctiv „bază migrată și serviciu pornit”. Cererea nu furnizează această ordine.

Efectele modelate trebuie să fie determinate din argumente și premise. Ieșirile necunoscute ale unui algoritm nu sunt fabricate de planificator. Un tool fără model rămâne utilizabil prin regresie reactivă și observație; o cerere care impune planificare globală cere modelele necesare scrierilor alese. [Ghidul global](../architecture/global-planning.md) explică granița dintre modelul optimist și rezultatele reale.

## 11. Declară separat ce dovedește o căutare

Un tool care întoarce câteva obiecte nu dovedește că sursa nu mai conține altele. Dacă toolul poate certifica parcurgerea sursei, declară `tool.search` cu domeniul logic, identitatea sursei și porturile de paginare. [Catalogul inventarului](../../examples/knowledge/catalog.sop) este un exemplu executabil.

Adaptorul returnează faptele găsite și un fir `search-page`: sursa, snapshotul, selectorul, cursorul primit, cursorul următor, numărul rezultatelor și starea complet/partial. Controlerul verifică legătura cu apelul și ordinea paginilor. Un snapshot schimbat nu este amestecat cu paginile anterioare pentru a pretinde exhaustivitate.

Timpul observării și sursa sunt metadata dovezii. Dacă toolul citește o copie veche, momentul în care a răspuns nu este automat momentul la care acea copie reflecta lumea. Pentru răspunsurile paginate, adaptorul poate furniza timpul stabil al snapshotului; pentru date importate, se păstrează proveniența și timpul fiecărei înregistrări.

Conceptele de protocol, precum `tool-result`, `search-page`, `evidence` și purtătorii `value-*`, au interpretări rezervate la granițele respective. Nu trebuie reutilizate pentru fapte de domeniu cu alt sens. Cunoașterea despre obiectele aplicației folosește propriul vocabular canonic declarat în `fact.spec`.

## 12. Conectează preferințele și reluarea fără a schimba semantica toolului

Preferințele cererii pot selecta modul planificării, interzice un tool, adăuga cost, cere dovezi recente sau complete și stabili bugete. Catalogul descrie capacitatea; preferința restrânge utilizarea ei în execuția curentă. [Registrul documentat](preferences.md) enumeră toate opțiunile executate.

Pentru integrarea persistentă, handler-ul trebuie să păstreze sensul identității operației. După o întrerupere, poate primi aceeași operație sau o cerere de reconciliere a ei. Dacă deduplică, trebuie să verifice și concordanța argumentelor: aceeași identitate cu alte argumente este o eroare. Dacă nu poate confirma un efect, trebuie să întoarcă un rezultat explicit neconfirmat.

Jurnalul agentului păstrează controlul și cunoașterea; registrul serviciului păstrează efectele reale. Aceste două responsabilități sunt ilustrate prin [demonstrația cu două procese](../architecture/persistence.md). O declarație `idempotent=true` este un contract al adaptorului și trebuie susținută de implementarea sa.
