# Cum se apropie bucla de scop, pas cu pas

**Apropierea de scop este urmărită prin obligații și dovezi.** Motorul identifică ce lipsește pentru scop, ce regulă sau tool ar putea furniza acel lucru și ce premise sunt încă necunoscute. Execută o operație ale cărei intrări și precondiții sunt cunoscute, apoi verifică din nou situația după observație.

Această explicație folosește [execuția API normală](../../runs/workspace/01_normal/progress.sop), produsă de codul actual. [Walkthrough-ul](../examples/workspace.md) conține circuitele de apel și observațiile integrale.

## 1. Scopul rămâne fix; justificarea se dezvoltă

Cererea cere `workspace-17` activ. Obiectivul verificabil rămâne același în toate iterațiile:

```sop
@wanted sg.pattern concept="workspace" theme="workspace-17" property="active"
```

Există două posibilități utile: o inspecție poate confirma că workspace-ul este deja activ; operația de activare poate produce starea activă dacă îi sunt îndeplinite precondițiile. Motorul explorează aceste posibilități din contracte.

```mermaid
flowchart TD
    G["Workspace activ"] --> I["Inspectare: poate fi deja activ"]
    G --> A["Activare"]
    A --> D["Stare draft și versiune"]
    A --> E["Eligibilitate"]
    E --> O["Proprietar cunoscut"]
    E --> P["Abonamentul proprietarului este pro"]
```

Muchiile de la scop indică alternative. Precondițiile de sub activare și premisele regulii de eligibilitate sunt cerințe conjunctive: trebuie satisfăcute împreună. Nu este suficient să existe câte un fapt asemănător despre resurse sau conturi diferite; unificarea păstrează același workspace și același proprietar.

## 2. Execuția efectivă are trei apeluri

| Moment | Ce este confirmat | Ce lipsește | De ce se alege următorul apel |
|---|---|---|---|
| Început | Identitatea cerută: `workspace-17` | Starea, versiunea, proprietarul | `workspace.inspect` poate confirma scopul direct sau poate furniza datele necesare activării. |
| După inspecție | `draft`, versiunea `1`, proprietar `account-7` | Abonamentul lui `account-7`; apoi eligibilitatea | Regresia prin regula de eligibilitate identifică `account.inspect(account-7)`. |
| După inspecția contului | Abonament `pro`; regula derivă `eligible` | Efectul activării | Toate precondițiile lui `workspace.activate` au suport. Se apelează cu versiunea `1`. |
| După activare | `active`, versiunea `2` | Nimic din scopul principal | Observația satisface `goal.want`; rezultatul este `solved`. |

Primul apel nu are nevoie de proprietar ca argument. Al doilea apel primește proprietarul aflat prin prima observație. Al treilea primește versiunea confirmată. Aceste valori sunt legate la execuție; planificatorul nu le ghicește.

## 3. Unde se vede efectiv raționamentul în SOP

După prima inspecție, traseul conține această legătură între activare, regulă și citirea contului:

```sop
@proof_22 agent.proof assessment=$assessment_17 kind="tool" pattern=$pattern_23 provider="activate" call="p1_call_2" selected=false cost=1
@proof_27 agent.proof assessment=$assessment_17 kind="rule" pattern=$pattern_28 parent=$proof_22 provider="pro_eligibility"
@proof_32 agent.proof assessment=$assessment_17 kind="tool" pattern=$pattern_33 parent=$proof_27 provider="account_inspect" call="p1_call_1" selected=true cost=0.2
```

Acesta este un fragment din circuitul de progres; toate referințele sunt definite în [fișierul complet](../../runs/workspace/01_normal/progress.sop). `activate` este operația candidat pentru scop. `pro_eligibility` explică una dintre precondițiile ei. `account_inspect` este apelul ales acum, pentru premisa încă lipsă. O înregistrare `agent.proof kind="tool"` reprezintă o posibilitate de continuare, nu un rezultat deja confirmat.

După observația contului, inferența efectivă este înregistrată separat:

```sop
@inference_65 agent.inference iteration=1 rule="pro_eligibility" conclusion=$known_fact_3
@support_66 agent.support node=$inference_65 fact=$known_fact_1
@support_67 agent.support node=$inference_65 fact=$known_fact_2
```

`known_fact_1` descrie proprietarul workspace-ului; `known_fact_2` descrie abonamentul acelui cont; `known_fact_3` este eligibilitatea. Identificatorii sunt ai unor fapte efectiv păstrate în istoric.

Încheierea are altă dovadă: starea activă observată după operație, nu eligibilitatea și nici promisiunea din catalog:

```sop
@obligation_49 agent.obligation assessment=$assessment_47 source="task.want_1" kind="want" concept="workspace" state="supported" parent=$obligation_48 relation="want" pattern=$pattern_51
@support_52 agent.support node=$obligation_49 fact=$known_fact_4
```

În fișier, `known_fact_4` este `workspace-17`, `active`, versiunea `2`. Acesta este motivul concret al lui `solved`.

## 4. Cum se citesc înregistrările

| Tip | Semnificație |
|---|---|
| `agent.assessment` | Evaluarea scopului la o iterație și o revizie a memoriei |
| `agent.obligation` | Task, query sau condiție `want`, cu starea sa și eventual valoarea rezolvată |
| `agent.proof` | Fapt, regulă, tool, conjuncție (`conjunction`) sau condiție conjunctivă (`requirement`); descendenții păstrează justificarea |
| `agent.guard` | Comparația de valori dintr-o regulă folosită în justificare |
| `agent.policy-use` | Politica luată în calcul pentru candidatul respectiv |
| `agent.pattern` | Condiția exactă, cu valori sau variabile încă necunoscute |
| `agent.fact` | Fapt din istoric, mod, revizie și statutul său activ la finalul rulării |
| `agent.evidence` | Momentul și originea unei dovezi, păstrate la revizia și iterația observării sau reconfirmării |
| `agent.support` | Legătura către faptele care susțin o obligație, o inferență sau un rezultat derivat |
| `agent.inference` | Aplicarea unei reguli asupra unor premise confirmate |
| `agent.change` | Confirmarea, invalidarea sau reconfirmarea unui fapt la o anumită iterație |
| `agent.completion` | Statusul final al execuției |

Stările obligațiilor sunt `unexamined`, `unbound`, `bound`, `missing`, `supported`, `completed` și `ambiguous`. `unbound` înseamnă că lipsesc valori pentru a forma condiția. `bound` indică un query a cărui valoare a fost fixată pentru task; suporturile arată proveniența acelei legări și pot fi istorice. `missing` înseamnă că o condiție deja formată nu are dovadă. `supported` indică dovada condiției în evaluarea respectivă. `completed` este folosit pentru dependențe de task încheiate anterior; nu afirmă că toate efectele lor se mențin la final.

Un `agent.fact active=false` poate fi suport valid într-o evaluare anterioară. Câmpul descrie situația finală. Pentru momentul evaluării, se consultă revizia faptului și înregistrările `agent.change`. Astfel pot fi urmărite atât deciziile justificate la momentul lor, cât și retragerea ulterioară a dovezilor.

`agent.fact.observedAt` și `source` descriu metadatele finale. Firele `agent.evidence` păstrează și versiunile istorice ale acestora; reconfirmarea aceleiași valori nu rescrie explicația unei decizii anterioare. `observedAt` este timpul Unix în milisecunde și lipsește când momentul este necunoscut. `agent.change kind="reobserved"` indică actualizarea dovezii fără schimbarea valorii semantice. Starea `active` nu înseamnă automat că dovada este suficient de recentă: eligibilitatea temporală se verifică separat, conform preferințelor cererii.

## 5. Progresul poate cere revenirea asupra unei concluzii

În [cazul cu conflict](../../runs/workspace/04_conflict/progress.sop), activarea descoperă o versiune nouă și alt proprietar, `account-8`. Faptul vechi despre workspace și eligibilitatea dependentă sunt invalidate. Abonamentul `pro` al lui `account-7` nu justifică eligibilitatea noului proprietar. Motorul trebuie să inspecteze `account-8` și să reconstruiască dovada înaintea unei noi activări.

Această revenire este progres în corectitudinea modelului, chiar dacă retrage o subobligație anterior satisfăcută. De aceea motorul nu raportează un procent de rezolvare din numărul faptelor sau al apelurilor. O singură observație poate elimina o alternativă, lega un argument sau invalida o întreagă ramură de justificare.

Acțiunile încercate sunt memorate față de faptele potrivite precondițiilor, capacităților și politicilor lor. Un mesaj de eroare cu alt identificator nu redeschide aceeași încercare. O schimbare în această parte relevantă a memoriei poate redeschide acțiunea. Reîncercările declarate au separat o limită per acțiune și rulare.

## 6. Ce înseamnă apropierea de scop și ce o poate opri

Bucla avansează când obține o valoare necesară, confirmă o premisă, derivă o condiție, elimină o alternativă neviabilă sau confirmă un efect cerut. Decizia finală rămâne o potrivire a tuturor condițiilor scopului principal cu fapte confirmate.

Nu există o garanție că orice cerere va ajunge la `solved`. Catalogul poate să nu aibă un furnizor, o politică poate exclude operația, mediul poate refuza efectul sau poate schimba continuu informația. În aceste cazuri, motorul se oprește explicit ori epuizează bugetul. Nu modifică definiția scopului pentru a produce artificial succes.

[Testele de progres](../../tests/progress.test.mjs) verifică aceste legături: premise reale înaintea concluziei, invalidare după conflict, valori legate din query-uri și dovezi pentru obligația finală. Interfața browser afișează aceleași evaluări și arborele justificării, alături de circuitul SOP complet.
