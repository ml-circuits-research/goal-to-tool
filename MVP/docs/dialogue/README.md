# Conversație, interpretare și clarificare

Sesiunea de conversație introdusă în v6 este consolidată în v8 pentru intrări semantic-goal incomplete sau ușor greșite. Intrarea rămâne un circuit `semantic-goal` produs de analiza anterioară. Sesiunea păstrează afirmațiile, preferințele persistente, cererile originale, circuitele efective, întrebările, răspunsurile și observațiile toolurilor. Argumentele literale cu tip declarat sunt verificate înaintea apelurilor; o valoare lipsă sau cu tip greșit produce o întrebare precisă. Apoi executivul încearcă interpretarea primită, inclusiv toolurile de căutare disponibile. Variantele semantice apropiate sunt propuse după un blocaj explicat, iar modificările de sens necesită confirmare.

Implementarea este în [dialogue.mjs](../../src/dialogue.mjs), [interpretation.mjs](../../src/interpretation.mjs) și [input-clarification.mjs](../../src/input-clarification.mjs). Aceste module nu apelează un LLM. Funcțiile sunt module ES utilizabile în Node și în browser. Interfețele toolurilor rămân cele descrise în [ghidul de tooluri](../guides/tool-authoring.md).

## Parcurs de revizie

| Document | Întrebarea la care răspunde |
|---|---|
| [Protocol și API](protocol.md) | Ce trimite aplicația și ce primește? Cum răspunde utilizatorul? |
| [Reinterpretare și CNL](interpretation.md) | Ce modificări sunt generate, cum sunt verificate și când se execută? |
| [Memorie și reluare](memory.md) | Ce se păstrează, ce se recalculează și cum se aplică o corecție? |
| [Tooluri de căutare în istoric](history-tools.md) | Cum recuperează efectiv un rezultat vechi sau cererea originală fără să le trateze ca stare ori instrucțiuni curente? |
| [Exemplu complet și simulări](walkthrough.md) | Cum devine cererea un plan, apoi o întrebare, o confirmare și apeluri? |
| [Diagnosticarea unui blocaj](diagnostics.md) | Ce a fost demonstrat și ce mai lipsește pentru următorul pas? |

## Executare imediată

Din rădăcina proiectului:

```sh
node scripts/dialogue-demo.mjs
node scripts/dialogue-history-demo.mjs
node --test tests/v6-dialogue*.test.mjs tests/v8-dialogue.test.mjs tests/v8-interpretation.test.mjs
node scripts/serve.mjs
```

Pentru demo-ul actual cu întregul catalog implicit, deschide `/browser/thinking.html`; vezi [ghidul demo-ului de chat](../guides/chat-demo.md). Pagina `/browser/dialogue.html` păstrează exemplul mai mic introdus în v6. Ultima comandă afișează adresa serverului. Pagina include scenarii pentru ambiguitate, eroare de scriere, corecție de context, alias echivalent, căutare externă și valoare lipsă. Folosește același `createDialogue`, același catalog și același executiv ca testele.

`dialogue-demo.mjs` produce 16 simulări reproductibile în [runs/dialogue](../../runs/dialogue). Pentru fiecare sunt salvate cererile originale și efective, răspunsurile și întrebările în SOP, planurile efective, observațiile, diagnosticele și starea conversației. [Sumarul executat](../../runs/dialogue/summary.sop) raportează rezultatul și numărul de apeluri pentru fiecare scenariu.

`dialogue-history-demo.mjs` execută separat trei cazuri în [runs/dialogue-history](../../runs/dialogue-history): recuperarea rezultatelor de 3 și 4 cuvinte din turnuri diferite, inspectarea cererii originale și efective, respectiv excluderea unei observații respinse. Toolurile de istoric sunt declarate prin contracte și bindinguri obișnuite.

## Ce înseamnă toleranța în v8

| Intrare sau replică | Răspunsul sistemului |
|---|---|
| Concept necunoscut apropiat de unul declarat | Propune circuitul corectat; nu confundă asemănarea cu echivalența. |
| Concept corectat, dar argument încă absent | Confirmă mai întâi sensul, apoi cere valoarea; păstrează același task. |
| Record parțial sau valoare cu tip greșit | Cere un câmp concret, precum `theme/b`; nu invocă toolul cu intrarea incompletă. |
| `Yes` la o singură variantă | Confirmă; dacă există mai multe variante, cere un număr. |
| `No` la o propunere | Închide clarificarea fără apeluri și păstrează cererea originală. |
| `info`, `preference`, `correction` ca mesaj separat | Validează și reține contextul într-un turn fără apeluri. |
| Context nou în timpul unei clarificări | Reface imediat întrebarea din datele actuale. |
| Eroare care nu are o corecție declarată | Explică lipsa; nu elimină constrângeri pentru a forța un plan. |

Există o singură clarificare activă, bugete explicite și un vocabular CNL finit. Expresii precum „la fel pentru celălalt” trebuie formalizate de stratul anterior sau legate prin query-uri declarate. O valoare care are tipul corect, dar sensul greșit, nu poate fi detectată în general doar din existența unui plan. [Protocolul](protocol.md) și [algoritmul de interpretare](interpretation.md) precizează aceste frontiere.

## Ce adaugă autorul unui tool

Contractul operațional descrie parametrii, precondițiile, observațiile și efectele. Pentru integrarea în conversație, autorul declară separat:

1. `query.role` și `query.binding`: legătura dintre rolurile `semantic-goal` și schema nominală a domeniului.
2. `interpretation.alias`: denumiri echivalente sau reinterpretări explicit propuse.
3. `interpretation.slot`: unde pot fi căutate argumentele omise sau ce tip trebuie cerut utilizatorului. Schemele de record/listă permit întrebări pentru câmpurile imbricate.
4. `dialogue.memory`: ce stări observate pot rămâne eligibile în cererile următoare.
5. `cnl.intent`, `cnl.role`, `cnl.concept`: etichetele din care se formează propozițiile și întrebările englezești.

Aceste declarații sunt date SOP. Adăugarea unui domeniu nou nu cere ramuri specifice domeniului în generatorul de întrebări. Un exemplu integral este [interpretation.sop](../../examples/dialogue/interpretation.sop), alături de [catalogul de tooluri](../../examples/dialogue/catalog.sop).

## Semnificația lui „vede toată conversația”

Sesiunea arhivează toate intrările și ieșirile acceptate de API, fără trunchiere silențioasă. Indexul activ conține afirmații canonice și stări a căror reutilizare este declarată. Un task vechi rămâne în istoric; nu devine automat o afirmație și nu este executat din nou când sosește alt task. Un rezultat calculat anterior rămâne în istoric, dar reutilizarea lui ca stare actuală este o decizie semantică explicită. În schimb, toate afirmațiile și preferințele persistente încă valabile participă la cererea curentă.

Bugetele explicite separă acest context activ de baza externă cu milioane de fire. Sesiunea nu încarcă automat baza externă întreagă. Aceasta rămâne accesibilă prin `knowledgeStore` și prin tooluri de căutare.

Arhiva turnurilor poate fi consultată în timpul planificării prin tooluri înregistrate de host. Turnul aflat în execuție are `status="running"`, inclusiv după un răspuns de clarificare; hostul îl poate exclude din istoricul anterior, cum face `createThinkingSession`. [Exemplul executabil de istoric](history-tools.md) arată getterul read-only, contractele, apelurile generate și formularea CNL a unui fapt istoric. Cererile vechi rămân valori inspectabile; observațiile respinse rămân dovezi de audit, fără a justifica răspunsuri factuale.
