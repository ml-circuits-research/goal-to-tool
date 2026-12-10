# Latență locală măsurată în v6

[Scriptul](../../scripts/benchmark-v6.mjs) și [rezultatele SOP](../../runs/review-v6/latency.sop) permit reproducerea măsurării. Profilul local al raportului este [latency-schema.sop](../../runs/review-v6/latency-schema.sop). Măsurarea a fost efectuată la 10 decembrie 2026, cu Node **24.22.3**, Linux x64; CPU raportat de mediu: **AMD EPYC 9V74 80-Core Processor**. Algoritmul JavaScript al fiecărei cereri este secvențial; numele procesorului nu înseamnă că s-au folosit 80 de nuclee pentru planificare.

| Caz măsurat | Probe | Apeluri per probă | Mediană | p95 |
|---|---:|---:|---:|---:|
| Cerere exactă în sesiune nouă | 40 | 2 | 4,593 ms | 7,615 ms |
| Concept scris greșit, întrebare și confirmare | 40 | 2 | 7,236 ms | 12,376 ms |
| Query ambiguu, alegerea unui candidat | 40 | 2 | 9,214 ms | 29,466 ms |
| Două funcții și CLI real | 20 | 3 | 68,938 ms | 94,085 ms |
| Diagnostic pentru premisă lipsă | 40 | 0 | 1,574 ms | 2,900 ms |

Fiecare familie are trei iterații de încălzire neincluse în statistici. Cronometrul cuprinde construirea sesiunii unde există, încărcarea/compilarea runtime a catalogului, căutarea, apelurile, validarea observațiilor și producerea rapoartelor publice. Datele sursă sunt citite înaintea cronometrului, iar targeturile de funcții/comandă sunt înregistrate o singură dată. Cazul CLI include lansarea procesului copil la fiecare probă.

În cazurile cu întrebare, confirmarea este transmisă imediat de script. Timpul de gândire al utilizatorului nu este măsurat. Scriptul verifică statusul și numărul real de apeluri la fiecare iterație. Nu folosește un mock care întoarce direct răspunsul planificatorului; funcțiile execută calculele proprii. Toolurile de fișiere ale dialogului lucrează totuși într-o lume mică simulată, fără I/O la un serviciu extern.

Valorile arată că mecanismele noi pot rula în milisecunde pe CPU pentru aceste cataloage și contexte mici. Nu estimează costul unui plan lung, al unui vocabular foarte mare, al unei conversații lungi, al persistării pe disc sau al unui API extern. Nici mediana, nici p95 nu sunt un SLA, un benchmark multicore sau o comparație controlată cu un LLM.

Pentru milioane de fapte, aplicația trebuie să păstreze corpusul în depozitul extern și să încarce selectiv premisele prin query-uri indexate. Pentru miliarde de fapte, sunt necesare măsurători și un backend adecvat volumului; această revizie nu a efectuat acea probă. [Stocarea](../architecture/storage.md) și [reviewul v4](version-4.md) descriu indexurile și măsurătorile istorice. Numerele lor nu sunt remăsurări ale v6.

```sh
node scripts/benchmark-v6.mjs
```

Argumentul numeric opțional stabilește 10..200 de probe; familia cu CLI rămâne limitată la 20. Scriptul rescrie doar rapoartele sale din `runs/review-v6/`. Când compari două versiuni, folosește aceeași mașină, aceleași cataloage, aceleași limite și aceeași configurație a rapoartelor/jurnalului.
