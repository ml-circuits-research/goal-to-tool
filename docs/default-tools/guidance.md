# Ghidarea rezolvării sub buget

## Trei bugete diferite

1. Plannerul caută un circuit de apeluri. `planning.max-expansions`, adâncimea și celelalte controale limitează această căutare.
2. Toolul algoritmic rezolvă o problemă locală. `maxWork`, `expansions`, `maxFrontier` sau un buget al retrieverului limitează acea operație.
3. Executivul are o tranșă de timp/cost/apeluri. `execution.time-budget`, `execution.max-steps` și limitele gazdei plafonează tura.

Un buget de planner nu este același lucru cu bugetul unei demonstrații matematice. Plannerul poate descoperi imediat că trebuie să apeleze un solver; solverul poate epuiza bugetul înainte să decidă problema. Ambele rezultate sunt inspectabile separat.

## Ce înseamnă progres util

`guidance.goal-gap` arată care patternuri cerute au martori în datele furnizate. `guidance.backward-relevance` construiește o tăietură regresivă a regulilor Horn. `guidance.rank-obligations` ordonează obligațiile după câștigul declarat, cost, blocaje și risc. `guidance.information-gain` compară întrebări ale căror răspunsuri formează partiții complete și disjuncte ale ipotezelor.

`guidance.progress-assess` compară contoare explicite: concluzii demonstrate, alternative eliminate, stări expandate, fapte recuperate și obligații rămase. O creștere a muncii înregistrate nu stabilește scopul. Uneori rezolvarea cere o mișcare laterală sau un ocol; nicio cerință generală nu impune scăderea unei distanțe numerice la fiecare pas.

`guidance.choose-strategy` alege din strategii declarate, aplicabile și încadrate în buget. Valorile de câștig și cost sunt cunoaștere a aplicației, nu predicții produse de modelul de relevanță. O estimare greșită poate da o ordine slabă, dar nu autorizează inventarea unei concluzii.

## Căutarea reluabilă implementată

`guidance.frontier-step` operează pe un graf finit cu costuri nenegative. Coada prioritizează `g + weight × h`; euristica poate fi furnizată de aplicație. O tranșă returnează nodurile deschise, costurile cunoscute, martorii drumurilor, numărul expandărilor și ramurile abandonate la limita frontierei. Identitatea problemei include noduri, muchii, sursă și destinație.

La reluare, motorul verifică identitatea problemei și martorii drumurilor din frontieră. La succes, verifică din nou muchiile și costul drumului rezultat. Acest tool urmărește găsirea unui drum valid; declară `optimal=false` și `exhaustive=false`. O euristică arbitrară sau o frontieră trunchiată nu justifică optimalitate ori inexistența globală a unei soluții.

Persistența frontierei evită reluarea de la rădăcină. Nu transformă orice algoritm din bibliotecă într-un solver anytime. Închiderea Horn, AC-3 sau căutarea de abducție au limitele descrise în contractele lor; dacă nu exportă continuare, un rezultat `partial` cere un nou apel sau o altă strategie.

## De ce un răspuns poate fi gata înaintea problemei

`answer.progress-cnl` depinde de `guidance.frontier-step` și acceptă rezultat parțial. El poate produce:

> The goal is not established. I expanded 1 states and retained 1 frontier states. Reply: Continue.

Textul este derivat din contoare, nu generat de un LLM. Obiectivul toolului renderer este încheiat. În [sesiunea exterioară](../architecture/thinking-session.md), problema rămâne `progress`; `goalEstablished` rămâne fals. Pe următoarea tură se transmite frontiera, iar textul se actualizează din noua observație.

## Timp cooperativ

Preferința următoare se atașează prin `given` la firul principal al unei cereri valide:

```sop
@budget semantic-goal.preference concept="execution" property="time-budget" quantity=200 unit="millisecond"
```

Gazda poate impune și `limits.timeBudgetMs`; se folosește minimul dintre limită și preferință. Ceasul monoton este separat de timpul observației, care servește prospețimii. Timpul este verificat la limitele buclei, în căutarea plannerului, în paginarea retrievalului și înainte de expedierea apelului. Deadlineul adaptorului nu depășește timpul rămas.

O buclă JavaScript sincronă, o interogare SQLite sincronă, serializarea sau un callback al gazdei nu pot fi preemptate de acest control. Pentru o limită fizică strictă, aplicația rulează execuția într-un Worker sau proces separat și tratează anularea efectelor externe prin protocolul de reconciliere existent. Testele cu ceas injectat verifică oprirea înaintea apelului și reluarea fără repetarea unei observații confirmate.

## Relevanță, verificare și întrebări

```mermaid
flowchart TD
  G["Scop și obligații"] --> R["Candidați indexați"]
  R --> N["Ordine propusă"]
  N --> V["Verificare simbolică"]
  V -->|"premisă lipsă"| R
  V -->|"ambiguitate"| Q["Întrebare CNL"]
  Q --> G
  V -->|"dovadă"| D["Rezultat confirmat"]
```

Modelul `intuition-relevance` furnizează o ordine. Obligațiile decid ce trebuie demonstrat. Dacă top-k pierde o premisă esențială, se lărgește lotul sau se construiesc selectori din premisele lipsă. Dacă referentul ori scopul este ambiguu, sesiunea folosește mecanismul v6 de întrebări și reinterpretări declarate. Aceste acțiuni au dovezi și limite diferite și nu se reduc la un singur scor de „încredere”.

Legătura cu teoriile de rezolvare umană, inclusiv monitorizarea versus controlul, este discutată cu surse primare în [analiza cercetării](../research/human-problem-solving.md).
