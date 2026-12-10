# Măsurători CPU v7

Datele brute sunt în [scaling-1000000.sop](../../runs/review-v7/scaling-1000000.sop). Scriptul [benchmark-v7.mjs](../../scripts/benchmark-v7.mjs) recreează baza temporară, importă faptele pe loturi, închide/redeschide SQLite, verifică planul SQL și execută pipelineul complet. Baza temporară se șterge după probă; arhiva conține codul și măsurătorile, nu o copie de 500 MB a datelor sintetice regenerabile.

```sh
node scripts/benchmark-v7.mjs 1000000
```

## Condiții

Node v24.22.3, Linux x64, CPU raportat de mediu AMD EPYC 9V74 80-Core Processor. Scriptul este JavaScript obișnuit, fără GPU și fără paralelizare a solverului. Numele procesorului gazdei nu înseamnă că au fost folosite 80 de nuclee. Opt probe, dintre care primele două încălzesc calea; cele șase rămase determină mediana și p95. Mediul poate avea alte activități, deci acestea sunt măsurători demonstrative reproductibile, nu un studiu statistic de throughput.

## Import și acces

| Măsură | Valoare |
|---|---:|
| Fapte importate | 1.000.000 |
| Mărimea lotului de import | 5.000 |
| Timpul importului | 27,253 s |
| Fișier SQLite după închidere | 521.330.688 bytes |
| Max RSS al procesului până la raportul de import | 398.811.136 bytes |
| Fapte candidate examinate per cerere | 56 |
| Candidați reținuți | 56 |
| Candidați selectați pentru dovadă | 24 |
| Apeluri pentru demonstrația simbolică | 3 |

999.944 de fapte sunt fundal, iar 56 sunt premisele unei probleme held-out, cu distractori. Selectorul `concept="premise"` plus identificatorul explicit al problemei delimitează acel pool. Indexul pe concept este selectiv; planul SQL și contoarele sunt salvate. Nu s-a făcut o scanare neuronală peste milionul de fapte. Nici scorul modelului nu a inventat selectorul; acesta este cunoaștere declarată a aplicației.

Contorul `examined` acoperă ferestrele de candidați ale protocolului store. Navigarea în B-tree, probele limitate pentru alegerea indexului, decodarea, calculul caracteristicilor și serializarea sunt muncă suplimentară. De aceea raportăm și timpul total.

## Latențe observate

| Operație | Mediană | p95 |
|---|---:|---:|
| Parse + validare catalog extins | 66,834 ms | 78,603 ms |
| Instanță izolată din catalog pregătit | 4,606 ms | 4,962 ms |
| Retrieval + ranking | 18,109 ms | 28,053 ms |
| Planificare/execuție a celor trei tooluri Horn | 88,558 ms | 98,246 ms |
| Retrieval, ranking, execuție și verificare independentă | **105,673 ms** | **126,477 ms** |

Medianele componentelor nu se adună în general la mediana totalului. Costul executivului include cererea SOP, instanțierea catalogului, planurile, cele trei apeluri, observațiile, dovezile și raportul complet. Timpul total include și verificarea independentă a suportului față de candidații originali.

## Costul modelului separat

[latency.sop](../../models/intuition-relevance/latency.sop) include extragerea caracteristicilor structurale și rankingul JavaScript, nu numai multiplicările matricei MLP. Ultima probă livrată a măsurat aproximativ 0,44 ms pentru 64 de candidați, 3,25 ms pentru 512 și 12,55 ms pentru 2.048. P95 și condițiile exacte sunt păstrate în fișier; valorile se schimbă la rerulare.

Antrenarea NumPy a ambelor modele a durat aproximativ 1,25 s în [training.sop](../../models/intuition-relevance/training.sop). Importul unei surse externe și construirea corpusului nu sunt incluse. Inferența folosește numai modulele JavaScript din proiect.

## Ce rezultă pentru o aplicație

Acest workload mic de raționament, peste un store mare și selectiv, poate răspunde în fracțiuni de secundă pe CPU. Timpul altor probleme depinde de mărimea subproblemei, de selectivitatea query-urilor și de algoritmul cerut. SAT, abducția enumerativă și CSP pot atinge bugetul; interfața trebuie să accepte dovezi parțiale și continuări unde există.

Pentru miliarde de fapte, păstrează un backend extern cu chei, indexuri, partiționare, control de versiune și protocol de paginare compatibil. Browserul păstrează poolul finit și folosește adaptorul remote. Un model mic de relevanță reduce partea locală de selecție; el nu elimină costul indexului și nici nevoia de a recupera premisele corecte. În această livrare nu există măsurători de miliarde, backend distribuit sau comparație pe același hardware cu un LLM.
