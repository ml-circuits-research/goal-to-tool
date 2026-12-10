# Verificarea livrării v8

Verificare executată la 10 decembrie 2026, cu Node **v24.22.3**, Linux x64. Suita finală are **650 de teste trecute, zero eșuate și zero omise**, în aproximativ **10,47 s** pe acest mediu. [Ieșirea runnerului](test-output.txt) este păstrată integral. Numerele versiunilor anterioare din `docs/review/version-*.md` sunt istorice.

```sh
node --test tests/*.test.mjs
```

## Dovezi principale

V8 adaugă **58 de teste** peste cele 592 din v7. Catalogul complet a fost executat din nou. Modelul neuronal și benchmarkul pe un milion de fapte sunt păstrate din v7; această iterație nu pretinde o nouă antrenare sau o nouă măsurătoare de scalare.

| Verificare | Rezultat și artefact |
|---|---|
| Fluență și input imperfect, v8 | [20/20 scenarii, 38 de mesaje, 20 de apeluri](../../runs/chat-review-v8/summary.sop) |
| Clarificări tipate, v8 | [11 teste](../../tests/v8-input-clarification.test.mjs) |
| Reinterpretări și restricții, v8 | [12 teste](../../tests/v8-interpretation.test.mjs) |
| Protocol conversațional și context, v8 | [17 teste](../../tests/v8-dialogue.test.mjs) |
| Sesiune și interfață, v8 | [17 teste](../../tests/v8-thinking-chat.test.mjs) |
| Unități de durată, v8 | [Un test cu toate echivalențele declarate](../../tests/v8-control-units.test.mjs) |
| Catalogul implicit complet | [100/100 rezultate, 131 apeluri](../../runs/default-tools/summary.sop), cu cereri, planuri, observații și progres |
| Algoritmi de reasoning | [78 de teste](../../tests/v7-reasoning.test.mjs), cu comparații independente și cazuri negative |
| Operații conversaționale | [19 teste](../../tests/v7-conversation.test.mjs), cu CAS, replay, proveniență și invalidare |
| Review independent al buclei | [11 regresii](../../tests/v7-root-review.test.mjs), inclusiv deadline după checkpoint și efect incert |
| Controlul tranșelor și reluarea | [Ghidare](../../tests/v7-guidance.test.mjs), [timp](../../tests/v7-time-budget.test.mjs), [demo cu șase ture](../../runs/thinking/transcript.sop) |
| Model antrenat și pipeline offline | [16 teste](../../tests/v7-intuition.test.mjs), splituri, încărcare, etichete, grupuri, promovare și izolarea outputurilor |
| Retrieval extern | [15 teste](../../tests/v7-relevance-store.test.mjs), SQLite real, protocol remote, limite și continuări |
| Polaritate între store, model și prover | [Două teste](../../tests/v7-relevance-horn.test.mjs), premise negative și suport verificabil |
| Browser | [Interfața v7](../../tests/v7-thinking-browser.test.mjs), folosind aceleași module și motor; test DOM funcțional, nu captură vizuală |
| Extensie creată independent din sursă | [24 de teste](../../tests/v7-extension-skill.test.mjs), 15 scenarii și 16 apeluri; defaultul rămâne 100 |
| Scalare | [1.000.000 de fapte reale în SQLite](../../runs/review-v7/scaling-1000000.sop), ranking și dovadă independentă |

Numerele unor rânduri includ subteste și nu trebuie adunate cu totalul bibliotecii istorice fără structura runnerului. Fișierul integral este autoritatea pentru numărul total.

## Corectitudine algoritmică

Testele Horn compară închiderea cu modelele booleene ale problemelor finite. Testele de graf compară distanțele cu relaxare independentă, componentele cu accesibilitatea reciprocă, articulațiile cu eliminarea nodurilor, iar arborii de acoperire cu enumerarea arborilor mici. CSP și matching sunt comparate cu enumerarea atribuirilor. Soluțiile liniare sunt substituite în ecuațiile inițiale; intervalele sunt comparate cu o grilă temporală independentă.

Testele de compunere verifică valorile consumate ale dependențelor, nu doar ordinea numelor. Rezultatele incomplete nu satisfac obiective stricte. Chitanțele citirilor conversaționale sunt invalidate când workspaceul se schimbă. Reviziile păstrează restricțiile și istoricul. Întrebările și răspunsurile citite din arhivă nu sunt executate.

## Model și date

Prima antrenare folosește 360 de probleme train și 90 de validare. Cele 120 de probleme test nu sunt transmise fitului. Generatorul produce premise și martori verificabili, iar evaluatorul compară șase metode de selecție. MLP-ul și baseline-ul liniar au același rezultat pe testul livrat; gate-ul nu promovează MLP-ul. Cele 120 de variante negative produc zero acceptări false în raportul livrat.

Aceste teste verifică cele trei fragmente documentate și fluxul de extindere. [Documentația antrenării](../intuition/training.md) explică schimbarea controlată de adâncime/configurație, etichetele și limitările statistice.

## Regenerare

```sh
node scripts/chat-fluency-demo.mjs
node scripts/build-default-catalog.mjs
node scripts/default-tools-demo.mjs
node scripts/thinking-demo.mjs
node scripts/intuition-evaluate.mjs
node scripts/intuition-collect-demo.mjs
node scripts/benchmark-v7.mjs 1000000
node scripts/build-schemas.mjs
node scripts/build-control-options.mjs
node scripts/verify-package.mjs
```

Pentru refit efectiv, `node scripts/intuition-train.mjs` necesită Python cu NumPy. Inferența și bucla simbolică nu au acea dependență. Un dataset și director de model proprii se furnizează conform [procedurii offline](../intuition/collection.md).

Verifierul pachetului compară schemele generate cu modulele sursă, verifică registrul controalelor, parsează SOP, verifică tipurile recunoscute și legăturile locale din documentație și confirmă hashul schemei upstream. Respinge fișiere publice JSON și documentație Markdown în afara `docs/`. Această verificare de consistență completează testele comportamentale.

Numerele finale de consistență sunt în [raportul pachetului](package-check.txt). Acesta verifică 28 de profile generate și 46 de controale, împreună cu toate fișierele SOP și legăturile documentației livrate.
