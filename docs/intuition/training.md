# Antrenarea și evaluarea v1

## Datele folosite efectiv

Prima versiune folosește exclusiv probleme sintetice produse de [generatorul livrat](../../lib/intuition/dataset.mjs): deducție Horn pozitivă finită, drumuri cu costuri nenegative și lanțuri de limite de diferență. Verificatoarele calculează o dovadă și premisa/muchia care o susține. Nu se folosesc răspunsuri generate de un LLM.

Sunt 360 de probleme de antrenare, 90 de validare și 120 de test. Antrenarea conține 16.260 de candidați; validarea 4.680; testul 6.320. Grupurile și identitățile premiselor sunt distincte. Configurațiile generatorului au adâncime 3–4 în train, 5 în validation și 6 în test, cu variante de conjuncții și ocoluri. Etichetele de familie sunt configurații ale acelorași generatoare; aceasta este o schimbare controlată de adâncime/configurație, nu testarea unor formalisme de raționament complet noi.

Un exemplu de date, în aceeași schemă:

```sop
@p intuition.problem name="example" group="conversation_a" split="train" family="horn-chain" seed=1 concept="prove" target="c" known="a"
@a intuition.candidate problem=$p name="a_fact" concept="assertion" atom="a" polarity="positive"
@r intuition.candidate problem=$p name="a_to_c" concept="rule" head="c" body="a" polarity="positive"
@noise intuition.candidate problem=$p name="unused_fact" concept="assertion" atom="other" polarity="positive"
@la intuition.label problem=$p candidate=$a relevance=1 basis="verified-proof-support" verifier="finite-positive-horn-v1"
@lr intuition.label problem=$p candidate=$r relevance=1 basis="verified-proof-support" verifier="finite-positive-horn-v1"
@ln intuition.label problem=$p candidate=$noise relevance=0 basis="unused-in-this-verified-proof" verifier="finite-positive-horn-v1"
```

Eticheta zero din corpusul sintetic înseamnă că premisa nu este utilizată în dovada aleasă. Nu afirmă că ea este falsă sau inutilă pentru orice dovadă alternativă. Aceste etichete sunt supervizare pentru ranking. În colectarea conversațională, un candidat neales rămâne necunoscut; nu primește automat zero.

## Procedura

Python/NumPy antrenează MLP-ul și un model logistic liniar, cu seed 7319, maximum 80 de epoci, mini-batch 256, Adam și pierdere logistică echilibrată după frecvența claselor de train. Se salvează epoca cu pierderea de validare cea mai mică. Datele de test nu sunt transmise procesului de fit. Modelul neuronal a selectat epoca 2; cel liniar, epoca 37. Jurnalul efectiv este [training-output.txt](../../models/intuition-relevance/training-output.txt).

Fișierul [training.sop](../../models/intuition-relevance/training.sop) păstrează seedul, numărul grupurilor, hashurile datelor și timpul real. [splits.sop](../../models/intuition-relevance/splits.sop) păstrează separarea verificată. Antrenarea durează aproximativ o secundă pe mediul CPU al acestei rulări; acest timp nu include căutarea sau descărcarea unui corpus extern.

## Rezultate pe testul cu adâncime mai mare

Valorile provin din [metrics.sop](../../models/intuition-relevance/metrics.sop). Recallul este fracția premiselor dovezii de referință păstrate. „Scopuri verificate” este proporția problemelor pentru care verificatorul poate construi soluția folosind doar lotul selectat.

| Metodă | Recall@12 | Scopuri verificate la 12 | Recall@24 | Scopuri verificate la 24 |
|---|---:|---:|---:|---:|
| Aleatoare, seed fix | 24,31% | 0% | 45,56% | 0% |
| Suprapunere lexicală | 26,32% | 0% | 41,11% | 0% |
| Euristică simbolică locală | 12,36% | 0% | 27,78% | 0% |
| Coridor simbolic, patru salturi | 75,90% | 2,50% | 79,10% | 25,83% |
| Logistic liniar antrenat | 74,31% | 29,17% | 96,53% | 79,17% |
| MLP antrenat | 74,31% | 29,17% | 96,53% | 79,17% |

Acest rezultat nu susține superioritatea MLP-ului față de baseline-ul liniar. Susține că învățarea unei ordini din dovezi poate ajuta față de selectorii comparați în acest test. La buget 12, coridorul simbolic păstrează în medie puțin mai multe premise, dar ratează mai frecvent cel puțin o premisă esențială. De aceea contează și acoperirea întregii dovezi.

Pe validation, coridorul simbolic rezolvă 100% la buget 12, modelul liniar 20%, iar MLP-ul 0%. Saltul la probleme mai adânci schimbă ordinea metodelor. O aplicație trebuie să aleagă strategia dintr-o validare reprezentativă; acest experiment nu justifică promovarea automată a rețelei. [Gate-ul măsurat](../../models/intuition-relevance/promotion-v1.sop) respinge candidatul neuronal față de modelul liniar curent.

Cele trei demonstrații din [demo.sop](../../models/intuition-relevance/demo.sop) folosesc prima problemă din fiecare configurație de test, nu exemple alese pentru un scor favorabil. Problema Horn și cea de graf nu sunt stabilite la 8/12 candidați, dar sunt demonstrate la 24. Problema de limite este demonstrată la 8. În plus, 120 de variante fără o premisă necesară sunt verificate ca nerezolvabile în întregul lor corpus finit; selecțiile lexicale, simbolice și neuronale produc zero acceptări false în [negative-checks.sop](../../models/intuition-relevance/negative-checks.sop).

## Latență și interpretarea numărului de operații

[latency.sop](../../models/intuition-relevance/latency.sop) măsoară extracția caracteristicilor plus rankingul JavaScript, cu cinci încălziri și 20 de probe. Ordinul observat este sub o milisecundă pentru 64 de candidați, câteva milisecunde pentru 512 și aproximativ 15 ms pentru 2.048, pe Node 24.22.3 în mediul livrării. Tabelul SOP păstrează valorile exacte ale ultimei rulări.

Acest timp exclude retrievalul dintr-un serviciu, încărcarea modelului, verificarea soluției și persistența. Nu măsoară un miliard de fapte. Contorul `meanVerifierOperations` din metrici include și încercările care eșuează pe un lot prea mic; nu trebuie interpretat singur drept accelerare la aceeași rată de succes.

## Ce extinzi în următoarea iterație

Păstrează setul de test înghețat și adaugă probleme noi numai în grupuri noi. Introdu alternative de dovadă, tabele de adevăr și CSP-uri cu certificate, operații de conversație cu corecții, surse incomplete și contexte cu identități ambigue. Măsoară recallul candidaților înainte de reranker separat de recallul după reranker. Folosește mai multe seeduri și raportează variația; prezenta livrare are o singură antrenare deterministă și nu oferă intervale statistice de încredere.
