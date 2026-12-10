# Biblioteca implicită de 100 de tooluri

Biblioteca este implementată în [modulele ES](../../src/default-tools/index.mjs) și descrisă prin contracte SOP compilate în [catalog/default](../../catalog/default/tools.sop). Toate cele 100 de implementări sunt apelate prin același `runAgent`. [Demonstrația efectivă](../../runs/default-tools/summary.sop) are 100 de rezultate reușite și 131 de apeluri, deoarece unele obiective cer două sau trei tooluri.

## Pornire

```sh
node scripts/build-default-catalog.mjs
node scripts/default-tools-demo.mjs
node --test tests/v7-*.test.mjs
node scripts/serve.mjs
```

Deschide `http://127.0.0.1:8080/browser/thinking.html`. Exemplul inițial caută un drum cu o singură expandare pe tură. `Continue.` păstrează frontiera. Poți selecta alt tool, modifica cererea SOP, interoga o tură anterioară și exporta/restaura întreaga sesiune.

Un exemplu selectat din catalog furnizează date declarate pentru acel tool. Istoricul din browser este conversația curentă; întrebările și operațiile unui exemplu din testele izolate nu sunt fabricate în acea conversație. Toolurile de revizie cer identificatorii și reviziile efectiv existente.

## Ce conține

| Grup | Număr | Contribuții |
|---|---:|---|
| Logică Horn și propozițională | 12 | Închidere, explicație, verificare, modele, contraexemple, propagare unitară |
| Abducție și inducție | 10 | Explicații posibile, minimalitate, discriminare, învățare de conjuncții, modele de secvențe |
| Grafuri | 10 | Drumuri, componente, ordine topologică, articulații, arbore de acoperire, verificare |
| Constrângeri finite | 6 | Normalizare, AC-3, MRV, căutare, all-different, verificarea atribuirii |
| Aritmetică și calcule | 8 | Raționale exacte, Euclid, congruențe, ecuații, polinoame, statistici, unități |
| Mulțimi, relații, intervale, matching | 7 | Operații pe mulțimi, închidere tranzitivă, intersecții, prima fereastră, cuplaj |
| Probabilitate și decizie | 7 | Bayes, entropie, utilitate, Pareto, minimax, câștig informațional, set cover |
| Istoric | 10 | Cereri originale/efective, întrebări, răspunsuri, rezultate acceptate, proveniență |
| Memorie conversațională | 10 | Fapte, conflicte, suport, propuneri, corecții, retragere, ramuri ipotetice |
| Taskuri și întrebări | 10 | Inspectare, revizie, suspendare, reluare, progres, răspunsuri tipizate |
| Ghidarea rezolvării, relevanță și CNL | 10 | Obligații, priorități, frontieră, strategii, model antrenat, feedback verificat, răspuns intermediar |

Lista completă, cu semantica fiecărei operații, este în [indexul celor 100 de tooluri](catalog-index.md). Implementarea algoritmilor și limitele lor sunt în [reasoning](reasoning.md), iar operațiile conversaționale în [conversation](conversation.md).

## Trei lucruri distincte

1. **Schema** definește ce poate declara un contract: tipuri, fapte, parametri, precondiții, rezultate și outcomes.
2. **Descrierea unui tool** instanțiază schema: ce algoritm se apelează, ce argumente primește, ce rezultate confirmă și ce rezultat intermediar consumă.
3. **Circuitul de apel** este produs pentru cererea curentă: tool, argumente efective, identitate de operație, dependențe și dovezi.

[Contractele și schema comună](contracts.md) explică fiecare nivel. [Catalogul](../../catalog/default/tools.sop), [bindingurile](../../catalog/default/bindings.sop), [cunoașterea descriptivă](../../catalog/default/knowledge.sop) și [manifestul](../../catalog/default/manifest.sop) sunt separate. Descrierea în engleză ajută omul și coding agentul. Motorul execută relațiile `tool.need`, `tool.provide`, `tool.observe` și `goal.want`; nu interpretează proza drept reguli.

## Prima cerere completă

```sop
@task semantic-goal.task concept="math.integer.gcd" agent=assistant theme=$problem
@problem semantic-goal.info concept="value-record" quantity=2 theme=$a theme=$b
@a semantic-goal.info concept="value-field" property="a" theme=84
@b semantic-goal.info concept="value-field" property="b" theme=30
```

`value-record` și `value-field` sunt transportul literal existent, în schema semantic-goal nemodificată. Acesta nu adaugă roluri gramaticale și nu ascunde un document JSON. Decodarea produce argumentele native numai la granița implementării. Tipul `Input_math_integer_gcd` verifică câmpurile, algoritmul calculează rezultatul, iar bindingul proiectează observația în SOP. Cererea, apelul și observația efective sunt în subdirectorul corespunzător din [runs/default-tools](../../runs/default-tools/verification.sop).

## Cum apare compunerea

O cerere pentru `logic.horn.explain` cere un rezultat complet al acestui tool. Contractul declară că explicația consumă o închidere Horn, iar închiderea consumă o problemă normalizată. Plannerul regresează cele două obligații și emite trei apeluri. Fiecare implementare primește valoarea observată a predecesorului prin portul declarat. Nu se execută un răspuns preînregistrat pentru numele exemplului.

În același fel, `csp.solve` compune normalizarea, propagarea AC-3 și căutarea; `decision.expected-utility` consumă actualizarea Bayes; `memory.trace-support` consumă inspectarea faptului. Dependențele sunt verificate în [testele catalogului](../../tests/v7-catalog.test.mjs).

Pentru dependențe care folosesc date transformate, mai multe surse sau identități de domeniu, contractele native SOP rămân disponibile. Compilatorul comod al bibliotecii trimite același input original furnizorilor declarați; aceasta este o regulă explicită a interfeței, nu o inferență automată despre orice funcție.

## Bugete și răspunsuri intermediare

`guidance.frontier-step` execută o tranșă și returnează frontiera. `answer.progress-cnl` poate consuma această observație parțială. Sesiunea păstrează separat starea problemei: dacă textul a fost produs, dar drumul nu a fost verificat, răspunsul exterior este `progress`, cu `goalEstablished=false`.

Vezi [ghidarea buclei](guidance.md) și [sesiunea de gândire](../architecture/thinking-session.md). Alte algoritme declară propriul buget `maxWork`; un rezultat parțial al lor nu implică automat existența unei continuări. Contractul fiecărui algoritm spune dacă starea se poate relua.

## Relevanță și extindere

[Intuition-relevance](../intuition/README.md) este antrenat efectiv și folosit în demonstrații. Scorul său ordonează candidați deja recuperați. [Retrieverul extern](../architecture/relevance-at-scale.md) gestionează indexurile, paginile, identitățile, snapshoturile și bugetele. Un verificator independent stabilește concluzia.

Pentru o aplicație, păstrează biblioteca implicită neschimbată și înregistrează propriile definiții sau contracte alături de ea. [Ghidul de extindere](extending.md) și skillurile din [docs/skills](../skills/sop-add-knowledge/SKILL.md) precizează cum alegi toolul, cunoașterea și datele de antrenare necesare.
