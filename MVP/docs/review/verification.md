# Verificarea versiunii 3

Verificare efectuată la 9 decembrie 2026, cu Node **24.22.3**, Linux x64. Rezultatul suitei complete: **181 de teste trecute, 0 eșuate, 0 omise**, în aproximativ 1,52 secunde în acest mediu. [Ieșirea efectivă a runnerului](test-output.txt) este inclusă în pachet.

## 1. Testele automate

```sh
node --test tests/*.test.mjs
```

| Grup | Teste | Proprietatea verificată |
|---|---:|---|
| Profilul anterior: contracte, circuite, valori, reguli, politici, simulatoare și progres | 101 | Compatibilitate, compoziție, invalidări, rezultate și opriri explicite |
| [Preferințe și cunoaștere](../../tests/preferences-knowledge.test.mjs) | 16 | Precedență, tipuri, prospețime, surse, paginare, bugete și depozit extern |
| [Planificare globală](../../tests/global-planning.test.mjs) | 13 | Conjuncții, costuri, efecte conflictuale, contradicții, modele incomplete și deviere la execuție |
| [Indexuri și depozit](../../tests/storage.test.mjs) | 9 | Selecție indexată, scanare de referință, SQLite persistent și protocol HTTP real |
| [Inferență incrementală](../../tests/incremental.test.mjs) | 7 | Adăugări, retrageri, recursie, dovezi alternative și aceeași închidere ca recalcularea completă |
| [Frontiere relevante](../../tests/retrieval-frontiers.test.mjs) | 4 | Regresie prin reguli și tooluri, legarea selectorilor și limitele explorării |
| [Consistența acoperirii](../../tests/coverage-consistency.test.mjs) | 4 | Pagini contradictorii, repetări identice, invalidarea certificatelor și verificarea sursei după o modificare |
| [Codec și jurnale](../../tests/restart-codec.test.mjs) | 8 | SOP fără pierderi, checksum, generații, CAS și integritatea restaurării |
| [Restart al executivului](../../tests/restart-engine.test.mjs) | 11 | Oprire reală între efect și răspuns, reconciliere, replay limitat, identitate și confirmări pierdute |
| [Legarea argumentelor](../../tests/task-bindings.test.mjs) | 7 | Ținte stabile, proveniență istorică, query-uri comune și reluare după schimbarea propriei intrări |
| [Modulul browser](../../tests/browser.test.mjs) | 1 | Același modul al interfeței, executat pe toate cele 38 de scenarii |
| **Total** | **181** | **Toate trecute** |

Testele verifică starea efectivă și apelurile, nu doar statusul returnat. În testul pentru `max-replays=1`, prima transmitere și o retransmitere sunt permise; două reluări ulterioare se opresc fără transmitere sau efect suplimentar. Contorul păstrat în checkpoint rămâne `1`.

## 2. Cele 41 de execuții livrate

Comenzile pentru regenerare sunt în [README](../README.md). Rezultatele includ rapoarte, circuite de apel, observații și urme ale obligațiilor.

| Familie | Cazuri | Rezultate observate |
|---|---:|---|
| [Fișiere și comenzi](../examples/files.md) | 20 | 14 scopuri satisfăcute și 6 opriri deliberate; 64 de apeluri în total |
| [Workspace și abonamente](../examples/workspace.md) | 5 | Normal: 3 apeluri; deja activ: 0; neeligibil: `blocked` în 2; conflict: 6; efect incert reconciliat: 4 |
| [Deployment global](../architecture/global-planning.md) | 5 | Global: 2 apeluri; reactiv: buget epuizat după 40; contradicție: 0; lipsa unei căi: 0; mediu schimbat: 4 |
| [Cunoaștere și acoperire](../guides/freshness-and-coverage.md) | 8 | Răspuns cunoscut, răspuns recent, listă completă, ambiguitate, listă goală, snapshot schimbat și două erori de protocol |
| [Valori structurate](../guides/structured-values.md) | 2 | Intrare validă: 2 apeluri și 1 efect; invalidă: `invalid_input`, 0 apeluri |
| [Restart](../architecture/persistence.md) | 1 | Două procese reale, 2 operații logice, exact 1 efect în lumea exemplului |
| **Total** | **41** | Rezultatele așteptate au fost verificate la regenerare |

### Planificarea globală

În cererea „API pornit și baza de date migrată”, pornirea API-ului împiedică migrarea, iar oprirea lui invalidează primul obiectiv. Plannerul global alege **migrare → pornire**, cu două apeluri și două efecte. Varianta reactivă ordonată alternează între pornire și oprire până la cele 40 de operații permise. Două valori incompatibile cerute pentru aceeași identitate produc `inconsistent_goal` înaintea vreunui apel.

### Prospețime și exhaustivitate

În inventar, răspunsul cunoscut folosește contextul și nu citește sursa. Cererea recentă face o citire. Lista completă necesită două pagini și un apel de formulare a răspunsului. Schimbarea generației între pagini provoacă reluarea traversării: patru pagini citite și un apel de formulare. O pagină fără certificatul cerut ori un cursor care nu avansează produc `invalid_observation`.

### Persistență

Primul proces se închide cu codul `73` după aplicarea efectului ne-idempotent, înaintea răspunsului. Procesul următor restaurează operația `durable_demo_operation_1`, consultă dovada operației originale și confirmă rezultatul. Starea lumii păstrează un singur efect. O nouă reluare a execuției deja încheiate nu repetă acel efect. Aceasta verifică protocolul de identitate și reconciliere al exemplului; jurnalul local și un serviciu exterior nu formează automat o singură tranzacție.

## 3. Măsurarea cunoașterii: 50.000 de fapte

[Raportul SOP efectiv](../../runs/scaling/benchmark.sop) se regenerează prin `node scripts/storage-benchmark.mjs`.

| Operație | Durată măsurată | Lucru observabil |
|---|---:|---|
| Import în memorie | 992,027 ms | 50.000 de fapte |
| Selecție prin cheie | 0,301 ms | 1 candidat examinat, 1 rezultat |
| Selecție prin rol | 0,046 ms | 1 candidat examinat, 1 rezultat |
| Inferență inițială | 126,798 ms | 50.000 de potriviri |
| Inferență incrementală după adăugare | 0,895 ms | 2 potriviri, 2 concluzii |
| Recalculare completă pentru aceeași modificare | 547,139 ms | 50.002 potriviri; aceeași închidere logică |
| Import SQLite | 1.895,699 ms | 50.000 de fapte persistate |
| Selecție indexată SQLite | 12,776 ms | 1 candidat examinat, 1 rezultat |
| Redeschidere și selecție SQLite | 6,914 ms | Rezultatul este păstrat; fișier de 40.022.016 octeți |

Sunt măsurători ale unei singure rulări locale, cu un catalog și o distribuție de date precise. Ele demonstrează folosirea indexurilor și diferența dintre actualizarea incrementală și recalcularea completă pentru cazul livrat. Nu sunt o extrapolare la milioane de fapte sau la orice structură de reguli. Fișierul SQLite temporar al benchmarkului este eliminat; generatorul permite refacerea lui.

## 4. Ce s-a verificat pentru browser

Testul execută modulul real `browser/app.mjs` într-un harness DOM/fetch, cu elementele identificate din HTML. Verifică **38 de scenarii selectabile**: 20 pentru fișiere, 5 API, 5 globale și 8 pentru cunoaștere. Scenariul implicit este planificarea globală cu două apeluri. Sunt verificate statusurile, circuitele SOP afișate, evaluările, preferințele și editarea cererii.

Aceasta este o verificare funcțională a modulului, fără verificare grafică într-un browser real. Adaptorul IndexedDB este inclus, dar nu a fost executat într-un browser real în această livrare. Persistența pe disc, oprirea procesului, SQLite și schimburile HTTP au fost verificate efectiv.

## 5. Integritatea pachetului

```sh
node scripts/verify-package.mjs
```

Scriptul compară structural cele **11 profile proprii** cu exporturile implementării, verifică registrul celor **38 de preferințe**, parsează fișierele SOP, validează circuitele de progres și verifică legăturile locale. Toată documentația este în `docs/`. Pachetul nu conține fișiere JSON.

Schema upstream semantic-goal rămâne neschimbată, cu SHA-256:

```text
91b5e647196354884372a8d6e0511db197c71408f2f1a82d2b6c9653596fc3b2
```

Cele două livrări `.zip` și `.zipy` conțin aceeași arhivă ZIP, verificată la împachetare. Extensia diferită nu schimbă formatul sau conținutul.
