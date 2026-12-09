# Modelul semantic: ce trebuie să știe motorul

**Motorul caută o justificare executabilă pentru o condiție de succes declarată.** Aceasta este legătura dintre cererea semantic-goal și tooluri. O descriere a parametrilor nu definește singură condiția de succes sau contribuția operației la ea.

Documentul descrie profilul implementat. [Ghidul de integrare](../guides/tool-authoring.md) îl aplică unui catalog complet, iar [walkthrough-ul](../examples/workspace.md) urmărește execuția acelui catalog.

## 1. Componentele și responsabilitatea lor

| Componentă | Întrebarea precisă | Reprezentare |
|---|---|---|
| Scop | Ce fapt trebuie să putem confirma la final? | `goal.intent`, `goal.want` |
| Vocabular comun | Ce înseamnă fiecare fapt și când două observații descriu aceeași stare? | `fact.spec`, `fact.slot`, `fact.key` |
| Interfață | Ce argumente primește operația și ce valori poate întoarce? | `tool.param`, `tool.local`, `tool.output`, tipuri declarate |
| Capacitate | Ce rezultat posibil justifică explorarea acestei operații și ce cere înainte? | `tool.provide`, `tool.need` |
| Protocol de rezultat | Ce s-a întâmplat, ce putem accepta și ce trebuie invalidat? | `tool.outcome`, `tool.observe`, `tool.invalidate`, `tool.reconcile` |
| Cunoaștere logică | Ce concluzie rezultă din premise deja confirmate? | `rule.spec`, `rule.when`, `rule.then`, `rule.guard` |
| Politică | Ce candidat este admis și cum ordonăm candidații admiși? | `policy.scope`, `policy.forbid`, `policy.penalty` |
| Model al efectelor | Cum ar modifica o operație starea ipotetică folosită la căutarea globală? | `tool.transition`, `tool.effect` |
| Acoperirea unei surse | Ce domeniu a fost parcurs integral, în ce snapshot? | `tool.search`, observații `search-page` |
| Controlul cererii | Ce comportament și ce bugete cere utilizatorul? | `semantic-goal.preference`, interpretat prin registrul opțiunilor |
| Continuitatea execuției | Ce operație a fost deja trimisă și ce poate fi reluat după restart? | Checkpoint SOP și jurnal cu generații |


Numele unui concept și numele rolurilor formează vocabularul comun. Două tooluri se compun când rezultatele unuia se potrivesc cu precondițiile celuilalt, inclusiv valorile, tipurile și polaritatea. Nu este necesar ca toolurile să se cunoască reciproc.

## 2. Scopul real trebuie exprimat ca obligație verificabilă

În domeniul API, cererea este:

```sop
@task semantic-goal.task concept="activate" agent=assistant theme="workspace-17"
```

Contractul semantic al taskului este:

```sop
@activate_intent goal.intent concept="activate"
@activate_wanted sg.pattern concept="workspace" theme=?theme property="active"
@activate_want goal.want intent=$activate_intent order=1 pattern=$activate_wanted
```

Prin substituție, obligația este `workspace theme="workspace-17" property="active"`. Sensul acestei declarații este „asigură această stare”. Dacă o observație de încredere din context confirmă deja starea, taskul este satisfăcut fără o operație nouă.

„Execută o activare nouă” are alt criteriu: ar trebui cerut un fapt de tip dovadă de operație, cu o identitate nouă furnizată în cerere. „Verifică din nou” poate cere `knowledge.freshness="current-run"` printr-o preferință semantic-goal; dacă se cere un eveniment de verificare identificat distinct, se declară și dovada sa în contract. Motorul nu deduce aceste diferențe din verb. Autorul semanticii le declară.

Această alegere este decisivă pentru apropierea de scopul real. Dacă obiectivul este livrarea unui raport corect, existența unui fișier cu numele dorit este un criteriu insuficient. Scopul trebuie să lege destinația de conținutul cerut sau de o dovadă de validare a lui. Succesiunea de apeluri poate fi perfect validă pentru un criteriu prea slab.

## 3. Fapte, chei, dovezi și timp

Un `workspace` are cheia `theme`, iar `quantity` este versiunea API. O observație nouă despre același ID înlocuiește starea activă precedentă. Două versiuni contradictorii în același lot sunt respinse; ordinea firelor nu decide adevărul.

Cele trei moduri ale memoriei au efecte diferite:

- `state`: descrie starea curentă cunoscută; înlocuirea se face după cheia declarată.
- `derived`: descrie o concluzie susținută de alte fapte; retragerea unui suport o invalidează tranzitiv.
- `receipt`: păstrează o dovadă istorică. Un rezultat vechi de operație nu devine automat starea actuală a resursei.

„Curentă” înseamnă curentă în memoria confirmată a execuției, în interiorul cerințelor de prospețime. Un fapt poate exista în istoric și totuși să nu fie eligibil din cauza vârstei sau provenienței. Timpul observării este metadata a dovezii, separat de timpul evenimentului descris. Lumea poate evolua între două apeluri. Adaptorul trebuie să compare versiunea așteptată cu versiunea efectivă sau să ofere altă verificare adecvată operației. În simulatorul API, această comparație este executată efectiv înaintea activării.

O dependență `task.depends` este muncă de terminat înaintea taskului părinte. După satisfacere, ea rămâne terminată în acea rulare. O condiție care trebuie să rămână adevărată înaintea unui apel se declară în `tool.need`. Această distincție permite „creează fișierul temporar, apoi șterge-l” fără recrearea lui după ștergere.

## 4. Regula logică și operația au efecte diferite

Regula de eligibilitate este:

```sop
@pro_eligibility rule.spec name="pro-owner-can-activate"
@rule_owner sg.pattern concept="workspace" theme=?resource possessor=?account
@rule_subscription sg.pattern concept="subscription" theme=?account property="pro"
@rule_eligible sg.pattern concept="eligible" theme=?resource purpose="activate"
@eligibility_owner rule.when rule=$pro_eligibility order=1 pattern=$rule_owner
@eligibility_subscription rule.when rule=$pro_eligibility order=2 pattern=$rule_subscription
@eligibility_result rule.then rule=$pro_eligibility pattern=$rule_eligible
```

Aplicarea regulii adaugă o concluzie în memorie. Nu modifică API-ul. Activarea propriu-zisă rămâne un apel `workspace.activate` care cere atât starea `draft`, cât și faptul `eligible`.

Aceeași regulă servește două mecanisme:

1. **La căutare**, permite reducerea nevoii de `eligible` la proprietar și abonament. Astfel devin descoperibile toolurile de inspectare a workspace-ului și contului.
2. **După observații**, permite derivarea efectivă a eligibilității din faptele confirmate. Concluzia păstrează identificatorii premiselor.

O regulă nu poate crea valori necunoscute în concluzie. Toate variabilele concluziei și gărzilor trebuie legate din corp. Gărzile compară valori, fără să inventeze valori noi. Negația explicită poate fi o premisă; lipsa unui fapt nu este interpretată ca negație.

## 5. Politicile sunt separate de adevărul de domeniu

Eligibilitatea poate fi adevărată, dar o politică a rulării poate interzice operația:

```sop
@no_activation policy.forbid tool=$activate purpose="task"
```

Referința `$activate` este definită în catalogul API complet. Această politică nu falsifică regula despre abonamente; exclude un apel. O penalitate adaugă un cost nenegativ pentru ordonarea alternativelor. Nu face permis un candidat interzis.

Condițiile politicilor folosesc fapte cunoscute și argumentele apelului. O interdicție condițională se aplică atunci când condiția ei este confirmată. Dacă necunoașterea unei permisiuni trebuie să împiedice execuția, acea permisiune se modelează ca precondiție obligatorie, nu ca absență a unei interdicții.

Implicit, dobândirea informației pentru un `query` admite tooluri `pure` și `read`. O modificare a lumii pentru a satisface un query cere o politică explicită. Taskurile pot folosi și tooluri `write`, în limitele politicilor declarate.

## 6. În ce sens interfața este extensibilă

Porturile pot descrie scalari, recorduri, liste, uniuni, enumerări și intervale. Schemele sunt nominale, iar structurile sunt transmise prin fire semantic-goal de valori. Adaptorul primește recorduri și liste native. Valorile precum identificatori de fișiere, resurse externe sau obiecte binare pot fi reprezentate prin identificatori declarați.

Semantica implementată în nucleu este deliberat precisă: potrivire de fapte, reguli Horn sigure cu gărzi, scopuri conjunctive evaluate împreună, regresie reactivă ori căutare globală finită prin modele de efecte, query-uri cu selecție declarată și politici asupra apelurilor. Prospețimea și exhaustivitatea sunt condiții explicite ale dovezilor folosite. Un algoritm complex poate fi încapsulat într-un tool `pure` sau `read`: de exemplu un solver de constrângeri primește un model structurat și produce fapte despre o soluție verificată. Ceilalți consumatori se leagă de aceste fapte prin contracte.

Această cale permite integrarea unor operații cu algoritmi foarte diferiți. Nu înseamnă că orice logică temporală, probabilistică sau orice propoziție semantic-goal are deja interpretare în nucleu. O astfel de semantică trebuie exprimată prin fapte și operații ale profilului sau implementată ca extensie explicită. [Ghidul](../guides/tool-authoring.md) indică exact obligațiile autorului și verificările necesare.
