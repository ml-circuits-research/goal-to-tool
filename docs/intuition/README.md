# Intuition-relevance: model antrenat, selecție limitată, verificare separată

V7 conține un model neuronal antrenat efectiv pe CPU pentru **ordonarea unui lot de premise candidate**. Primește un scop structurat și fapte/reguli cu roluri explicite. Întoarce scoruri și ordinea candidaților. Un scor nu adaugă un fapt în memoria agentului și nu confirmă o concluzie.

| Document | Conținut |
|---|---|
| [Arhitectură și scalare](architecture.md) | Ce învață modelul, ce calculează partea simbolică, Node/browser și baze mari. |
| [Antrenare și rezultate](training.md) | Datele reale ale primei antrenări, splituri, baseline-uri, măsurători și limite. |
| [Colectare și reantrenare](collection.md) | Etichete din dovezi, date necunoscute, splituri persistente, promovare și rollback. |
| [Surse și extinderi](sources.md) | Cercetări primare, surse externe candidate și conversia lor în formatul proiectului. |

## API executabil

Modulul public este [src/intuition/index.mjs](../../lib/intuition/index.mjs). `loadModel(text)` citește modelul SOP. `rankCandidates({goal, candidates, model, limit})` extrage caracteristicile lotului, execută rețeaua în JavaScript și returnează candidații ordonați. `encodeFeatures` și `encodePool` expun reprezentarea folosită la antrenare și inferență.

Scopurile evaluate au conceptele `prove`, `route` sau `bound`, cu `target`, opțional `start`, `known` și `maxCost`. Candidații au `id`, `concept` și `roles`; exemplele folosesc `assertion(atom)`, `rule(head, body)`, `edge(from, to, cost)` și `bound(from, to, offset)`. Un adaptor de domeniu trebuie să păstreze aceste semnificații dacă folosește modelul antrenat. Alte forme pot primi scoruri lexicale, dar nu au fost evaluate drept domenii învățate.

Rezultatul de ranking include întotdeauna `complete=false` și `scope="supplied-candidate-pool"`. Aceste câmpuri spun că selecția nu certifică exhaustivitatea sursei. Limita implicită este 16 rezultate, din cel mult 10.000 de candidați furnizați explicit. Circuitul aplicației păstrează separat ce a demonstrat ulterior verificatorul.

## Artefactele livrate

- [Model neuronal SOP](../../models/intuition-relevance/intuition-relevance-v1.sop): 817 parametri, 32 de caracteristici, strat ascuns de 24 de unități `tanh`, o ieșire sigmoid.
- [Baseline liniar antrenat](../../models/intuition-relevance/intuition-linear-v1.sop): aceleași caracteristici și aceleași date.
- [Probleme și etichete](../../data/intuition/problems.sop): 570 de probleme sintetice cu dovezi verificabile.
- [Metrici](../../models/intuition-relevance/metrics.sop), [exemple de lărgire a selecției](../../models/intuition-relevance/demo.sop), [verificări negative](../../models/intuition-relevance/negative-checks.sop), [latență](../../models/intuition-relevance/latency.sop).
- [Testele](../../tests/v7-intuition.test.mjs): separarea datelor, absența etichetelor din caracteristici, verificarea dovezilor, colectare, indexare, promovare și rollback.

Modelul neuronal și baseline-ul liniar au aceleași rezultate agregate pe testul acestei iterații. Modelul liniar este mai bun pe validarea la buget 12; [decizia efectivă de promovare](../../models/intuition-relevance/promotion-v1.sop) respinge înlocuirea sa cu modelul neuronal. Rețeaua neuronală rămâne un model experimental selectabil și este executată în demonstrații. Există astfel o infrastructură reală de învățare și comparație, fără presupunerea că o rețea trebuie să câștige automat.

## Reproducere

```sh
node scripts/intuition-train.mjs
node scripts/intuition-evaluate.mjs
node scripts/intuition-collect-demo.mjs
node --test tests/v7-intuition.test.mjs
```

Inferența folosește doar modulele JavaScript din distribuție. Antrenarea cere Python și NumPy, folosite numai offline. Nu sunt necesare PyTorch, GPU, un LLM sau servicii externe. Tabelele numerice temporare ale antrenării sunt șterse; datele, modelele și rapoartele publice rămân SOP.
