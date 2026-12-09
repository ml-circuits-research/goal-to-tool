# Cele 20 de execuții

Acest document este generat de `node scripts/demo.mjs` din execuții reale ale motorului și ale simulatorului. Fișierele virtuale se modifică efectiv în memoria simulatorului. Fiecare apel produce un circuit semantic-goal; traseele nu sunt răspunsuri preînregistrate.

Manifestul [scenariilor](../../examples/scenarios.sop) conține rezultatul așteptat pentru verificare. Câmpul `expected` nu este trimis motorului sau adaptorului. Starea lumii și incidentele sunt accesibile numai simulatorului; motorul primește cererea, contextul și rezultatele apelurilor.

| Caz | Status observat | Apeluri | Modificări efective |
|---|---|---:|---:|
| 01 — Scop deja satisfăcut din context | `solved` | 0 | 0 |
| 02 — Verifică existența și citește fișierul | `solved` | 2 | 0 |
| 03 — Creează directorul lipsă înainte de scriere | `solved` | 4 | 2 |
| 04 — Copiază conținutul unui fișier | `solved` | 4 | 1 |
| 05 — Compune copierea și ștergerea confirmată | `solved` | 5 | 2 |
| 06 — Descoperă calea și apoi citește | `solved` | 3 | 0 |
| 07 — Citește, transformă și salvează rezultatul | `solved` | 7 | 2 |
| 08 — Rulează sort și scrie rezultatul | `solved` | 5 | 1 |
| 09 — Descriere de comandă cu argumente wc -l | `solved` | 3 | 0 |
| 10 — Fallback de la serviciu indisponibil la tool local | `solved` | 4 | 0 |
| 11 — Calculează suma coloanei și scrie raportul | `solved` | 8 | 2 |
| 12 — Refuz confirmat fără efect | `tool_stopped` | 2 | 0 |
| 13 — Conflict de versiune și observație nouă | `solved` | 3 | 1 |
| 14 — Retry după busy fără efect | `solved` | 3 | 0 |
| 15 — Reconciliere fără repetarea scrierii | `solved` | 3 | 1 |
| 16 — Rezultat incert fără confirmare | `needs_observation` | 3 | 1 |
| 17 — Task respins ca observație | `invalid_observation` | 2 | 0 |
| 18 — Fișier absent observat | `blocked` | 1 | 0 |
| 19 — Buget de execuție epuizat | `budget` | 1 | 0 |
| 20 — Query cu două rezultate | `needs_input` | 1 | 0 |

Toate cele 20/20 statusuri coincid cu rezultatul așteptat. Această comparație nu înlocuiește testele: [testele celor 20 de scenarii](../../tests/scenarios.test.mjs) verifică separat conținutul și versiunea fișierelor, rezultatele calculelor, ordinea modificărilor, absența duplicării și starea cunoașterii.

În [rezumatul SOP](../../runs/summary.sop), `milliseconds` măsoară o singură rulare locală a motorului cu adaptoare în memorie, fără citirea fixturelor și fără scrierea rapoartelor. Nu reprezintă latența unor comenzi sau servicii reale și nici un benchmark de scalabilitate.

## Cum se inspectează un caz

`request.sop` este intrarea semantică; `context.sop` este informația oferită inițial agentului. `state.sop` descrie lumea virtuală inițială, iar `events.sop` injectează incidente la anumite apeluri. În rezultatele generate, `beliefs.sop` reprezintă ceea ce agentul a putut confirma; `world.sop` arată starea efectivă a simulatorului. Ele diferă intenționat în cazul 16, unde scrierea a avut loc, dar dovada s-a pierdut.

Fiecare fișier `iterations/NNN.plan.sop` conține circuitul compilat la acea iterație. Numai apelul cu `selected=true` se execută. Fișierul pereche `NNN.observation.sop` păstrează exact răspunsul primit. În cazul 17 acesta este un task: valid ca fir semantic-goal, dar respins de protocolul de observație. `actual-effects` este jurnalul de verificare al simulatorului; agentul nu îl poate consulta direct.

## 01. Scop deja satisfăcut din context

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Rezultat:** `solved`; 0 apeluri. 

**Apeluri efective:** niciun apel.

[Context inițial](../../examples/01_already_known/context.sop) · [Lume inițială](../../examples/01_already_known/state.sop) · [Incidente](../../examples/01_already_known/events.sop) · [Raport](../../runs/01_already_known/report.sop) · [Jurnal](../../runs/01_already_known/events.sop) · [Obligații și dovezi](../../runs/01_already_known/progress.sop) · [Cunoaștere finală](../../runs/01_already_known/beliefs.sop) · [Lume finală](../../runs/01_already_known/world.sop)

## 02. Verifică existența și citește fișierul

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Rezultat:** `solved`; 2 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read`.

[Context inițial](../../examples/02_read_file/context.sop) · [Lume inițială](../../examples/02_read_file/state.sop) · [Incidente](../../examples/02_read_file/events.sop) · [Raport](../../runs/02_read_file/report.sop) · [Jurnal](../../runs/02_read_file/events.sop) · [Obligații și dovezi](../../runs/02_read_file/progress.sop) · [Cunoaștere finală](../../runs/02_read_file/beliefs.sop) · [Lume finală](../../runs/02_read_file/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/02_read_file/iterations/001.plan.sop) | [semantic-goal](../../runs/02_read_file/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/02_read_file/iterations/002.plan.sop) | [semantic-goal](../../runs/02_read_file/iterations/002.observation.sop) |

## 03. Creează directorul lipsă înainte de scriere

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/nested/out/result.txt"
@text semantic-goal.attachment concept="text" text="Salut din circuit.\n"
```

**Rezultat:** `solved`; 4 apeluri. 

**Apeluri efective:** `path.parent` → `fs.stat` → `fs.mkdir` → `fs.write`.

[Context inițial](../../examples/03_write_missing_directory/context.sop) · [Lume inițială](../../examples/03_write_missing_directory/state.sop) · [Incidente](../../examples/03_write_missing_directory/events.sop) · [Raport](../../runs/03_write_missing_directory/report.sop) · [Jurnal](../../runs/03_write_missing_directory/events.sop) · [Obligații și dovezi](../../runs/03_write_missing_directory/progress.sop) · [Cunoaștere finală](../../runs/03_write_missing_directory/beliefs.sop) · [Lume finală](../../runs/03_write_missing_directory/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/03_write_missing_directory/iterations/001.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/001.observation.sop) |
| 2 | `fs.stat` | [SOP](../../runs/03_write_missing_directory/iterations/002.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/002.observation.sop) |
| 3 | `fs.mkdir` | [SOP](../../runs/03_write_missing_directory/iterations/003.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/003.observation.sop) |
| 4 | `fs.write` | [SOP](../../runs/03_write_missing_directory/iterations/004.plan.sop) | [semantic-goal](../../runs/03_write_missing_directory/iterations/004.observation.sop) |

## 04. Copiază conținutul unui fișier

```sop
@task semantic-goal.task concept="copy" agent=assistant theme="/docs/source.txt" destination="/docs/copy.txt"
```

**Rezultat:** `solved`; 4 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `path.parent` → `fs.copy`.

[Context inițial](../../examples/04_copy_file/context.sop) · [Lume inițială](../../examples/04_copy_file/state.sop) · [Incidente](../../examples/04_copy_file/events.sop) · [Raport](../../runs/04_copy_file/report.sop) · [Jurnal](../../runs/04_copy_file/events.sop) · [Obligații și dovezi](../../runs/04_copy_file/progress.sop) · [Cunoaștere finală](../../runs/04_copy_file/beliefs.sop) · [Lume finală](../../runs/04_copy_file/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/04_copy_file/iterations/001.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/04_copy_file/iterations/002.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/002.observation.sop) |
| 3 | `path.parent` | [SOP](../../runs/04_copy_file/iterations/003.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/003.observation.sop) |
| 4 | `fs.copy` | [SOP](../../runs/04_copy_file/iterations/004.plan.sop) | [semantic-goal](../../runs/04_copy_file/iterations/004.observation.sop) |

## 05. Compune copierea și ștergerea confirmată

```sop
@task semantic-goal.task concept="move" agent=assistant theme="/docs/source.txt" destination="/docs/moved.txt"
```

**Rezultat:** `solved`; 5 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `path.parent` → `fs.copy` → `fs.delete`.

[Context inițial](../../examples/05_move_file/context.sop) · [Lume inițială](../../examples/05_move_file/state.sop) · [Incidente](../../examples/05_move_file/events.sop) · [Raport](../../runs/05_move_file/report.sop) · [Jurnal](../../runs/05_move_file/events.sop) · [Obligații și dovezi](../../runs/05_move_file/progress.sop) · [Cunoaștere finală](../../runs/05_move_file/beliefs.sop) · [Lume finală](../../runs/05_move_file/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/05_move_file/iterations/001.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/05_move_file/iterations/002.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/002.observation.sop) |
| 3 | `path.parent` | [SOP](../../runs/05_move_file/iterations/003.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/003.observation.sop) |
| 4 | `fs.copy` | [SOP](../../runs/05_move_file/iterations/004.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/004.observation.sop) |
| 5 | `fs.delete` | [SOP](../../runs/05_move_file/iterations/005.plan.sop) | [semantic-goal](../../runs/05_move_file/iterations/005.observation.sop) |

## 06. Descoperă calea și apoi citește

```sop
@task semantic-goal.task concept="read" agent=assistant theme=$located
@located semantic-goal.query concept="file" name="report.txt"
```

**Rezultat:** `solved`; 3 apeluri. 

**Apeluri efective:** `fs.find` → `fs.stat` → `fs.read`.

[Context inițial](../../examples/06_find_then_read/context.sop) · [Lume inițială](../../examples/06_find_then_read/state.sop) · [Incidente](../../examples/06_find_then_read/events.sop) · [Raport](../../runs/06_find_then_read/report.sop) · [Jurnal](../../runs/06_find_then_read/events.sop) · [Obligații și dovezi](../../runs/06_find_then_read/progress.sop) · [Cunoaștere finală](../../runs/06_find_then_read/beliefs.sop) · [Lume finală](../../runs/06_find_then_read/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.find` | [SOP](../../runs/06_find_then_read/iterations/001.plan.sop) | [semantic-goal](../../runs/06_find_then_read/iterations/001.observation.sop) |
| 2 | `fs.stat` | [SOP](../../runs/06_find_then_read/iterations/002.plan.sop) | [semantic-goal](../../runs/06_find_then_read/iterations/002.observation.sop) |
| 3 | `fs.read` | [SOP](../../runs/06_find_then_read/iterations/003.plan.sop) | [semantic-goal](../../runs/06_find_then_read/iterations/003.observation.sop) |

## 07. Citește, transformă și salvează rezultatul

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$upper destination="/out/upper.txt"
@upper semantic-goal.query concept="upper" property="asked" theme=$source_text
@source_text semantic-goal.query concept="content" property="asked" theme="/docs/input.txt"
```

**Rezultat:** `solved`; 7 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `text.upper` → `path.parent` → `fs.stat` → `fs.mkdir` → `fs.write`.

[Context inițial](../../examples/07_read_upper_write/context.sop) · [Lume inițială](../../examples/07_read_upper_write/state.sop) · [Incidente](../../examples/07_read_upper_write/events.sop) · [Raport](../../runs/07_read_upper_write/report.sop) · [Jurnal](../../runs/07_read_upper_write/events.sop) · [Obligații și dovezi](../../runs/07_read_upper_write/progress.sop) · [Cunoaștere finală](../../runs/07_read_upper_write/beliefs.sop) · [Lume finală](../../runs/07_read_upper_write/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/07_read_upper_write/iterations/001.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/07_read_upper_write/iterations/002.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/002.observation.sop) |
| 3 | `text.upper` | [SOP](../../runs/07_read_upper_write/iterations/003.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/003.observation.sop) |
| 4 | `path.parent` | [SOP](../../runs/07_read_upper_write/iterations/004.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/004.observation.sop) |
| 5 | `fs.stat` | [SOP](../../runs/07_read_upper_write/iterations/005.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/005.observation.sop) |
| 6 | `fs.mkdir` | [SOP](../../runs/07_read_upper_write/iterations/006.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/006.observation.sop) |
| 7 | `fs.write` | [SOP](../../runs/07_read_upper_write/iterations/007.plan.sop) | [semantic-goal](../../runs/07_read_upper_write/iterations/007.observation.sop) |

## 08. Rulează sort și scrie rezultatul

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$sorted destination="/docs/sorted.txt"
@sorted semantic-goal.query concept="sorted" property="asked" theme="/docs/lines.txt"
```

**Rezultat:** `solved`; 5 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `cmd.sort` → `path.parent` → `fs.write`.

[Context inițial](../../examples/08_sort_and_write/context.sop) · [Lume inițială](../../examples/08_sort_and_write/state.sop) · [Incidente](../../examples/08_sort_and_write/events.sop) · [Raport](../../runs/08_sort_and_write/report.sop) · [Jurnal](../../runs/08_sort_and_write/events.sop) · [Obligații și dovezi](../../runs/08_sort_and_write/progress.sop) · [Cunoaștere finală](../../runs/08_sort_and_write/beliefs.sop) · [Lume finală](../../runs/08_sort_and_write/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/08_sort_and_write/iterations/001.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/08_sort_and_write/iterations/002.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/002.observation.sop) |
| 3 | `cmd.sort` | [SOP](../../runs/08_sort_and_write/iterations/003.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/003.observation.sop) |
| 4 | `path.parent` | [SOP](../../runs/08_sort_and_write/iterations/004.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/004.observation.sop) |
| 5 | `fs.write` | [SOP](../../runs/08_sort_and_write/iterations/005.plan.sop) | [semantic-goal](../../runs/08_sort_and_write/iterations/005.observation.sop) |

## 09. Descriere de comandă cu argumente wc -l

```sop
@task semantic-goal.task concept="count" agent=assistant theme="/docs/lines.txt"
```

**Rezultat:** `solved`; 3 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `cmd.count`.

[Context inițial](../../examples/09_count_lines/context.sop) · [Lume inițială](../../examples/09_count_lines/state.sop) · [Incidente](../../examples/09_count_lines/events.sop) · [Raport](../../runs/09_count_lines/report.sop) · [Jurnal](../../runs/09_count_lines/events.sop) · [Obligații și dovezi](../../runs/09_count_lines/progress.sop) · [Cunoaștere finală](../../runs/09_count_lines/beliefs.sop) · [Lume finală](../../runs/09_count_lines/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/09_count_lines/iterations/001.plan.sop) | [semantic-goal](../../runs/09_count_lines/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/09_count_lines/iterations/002.plan.sop) | [semantic-goal](../../runs/09_count_lines/iterations/002.observation.sop) |
| 3 | `cmd.count` | [SOP](../../runs/09_count_lines/iterations/003.plan.sop) | [semantic-goal](../../runs/09_count_lines/iterations/003.observation.sop) |

## 10. Fallback de la serviciu indisponibil la tool local

```sop
@task semantic-goal.task concept="checksum" agent=assistant theme="/docs/input.txt"
```

**Rezultat:** `solved`; 4 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `cmd.hash.remote` → `cmd.hash.local`.

[Context inițial](../../examples/10_hash_fallback/context.sop) · [Lume inițială](../../examples/10_hash_fallback/state.sop) · [Incidente](../../examples/10_hash_fallback/events.sop) · [Raport](../../runs/10_hash_fallback/report.sop) · [Jurnal](../../runs/10_hash_fallback/events.sop) · [Obligații și dovezi](../../runs/10_hash_fallback/progress.sop) · [Cunoaștere finală](../../runs/10_hash_fallback/beliefs.sop) · [Lume finală](../../runs/10_hash_fallback/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/10_hash_fallback/iterations/001.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/10_hash_fallback/iterations/002.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/002.observation.sop) |
| 3 | `cmd.hash.remote` | [SOP](../../runs/10_hash_fallback/iterations/003.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/003.observation.sop) |
| 4 | `cmd.hash.local` | [SOP](../../runs/10_hash_fallback/iterations/004.plan.sop) | [semantic-goal](../../runs/10_hash_fallback/iterations/004.observation.sop) |

## 11. Calculează suma coloanei și scrie raportul

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$formatted destination="/reports/total.txt"
@formatted semantic-goal.query concept="formatted" property="asked" theme=$total
@total semantic-goal.query concept="total" quantity=asked theme="/docs/sales.csv" topic="amount"
```

**Rezultat:** `solved`; 8 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `cmd.sum` → `text.number` → `path.parent` → `fs.stat` → `fs.mkdir` → `fs.write`.

[Context inițial](../../examples/11_csv_total_report/context.sop) · [Lume inițială](../../examples/11_csv_total_report/state.sop) · [Incidente](../../examples/11_csv_total_report/events.sop) · [Raport](../../runs/11_csv_total_report/report.sop) · [Jurnal](../../runs/11_csv_total_report/events.sop) · [Obligații și dovezi](../../runs/11_csv_total_report/progress.sop) · [Cunoaștere finală](../../runs/11_csv_total_report/beliefs.sop) · [Lume finală](../../runs/11_csv_total_report/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/11_csv_total_report/iterations/001.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/11_csv_total_report/iterations/002.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/002.observation.sop) |
| 3 | `cmd.sum` | [SOP](../../runs/11_csv_total_report/iterations/003.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/003.observation.sop) |
| 4 | `text.number` | [SOP](../../runs/11_csv_total_report/iterations/004.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/004.observation.sop) |
| 5 | `path.parent` | [SOP](../../runs/11_csv_total_report/iterations/005.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/005.observation.sop) |
| 6 | `fs.stat` | [SOP](../../runs/11_csv_total_report/iterations/006.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/006.observation.sop) |
| 7 | `fs.mkdir` | [SOP](../../runs/11_csv_total_report/iterations/007.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/007.observation.sop) |
| 8 | `fs.write` | [SOP](../../runs/11_csv_total_report/iterations/008.plan.sop) | [semantic-goal](../../runs/11_csv_total_report/iterations/008.observation.sop) |

## 12. Refuz confirmat fără efect

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/docs/blocked.txt"
@text semantic-goal.attachment concept="text" text="must not be written"
```

**Rezultat:** `tool_stopped`; 2 apeluri. Detaliu raportat: fs.write: denied. 

**Apeluri efective:** `path.parent` → `fs.write`.

[Context inițial](../../examples/12_write_denied/context.sop) · [Lume inițială](../../examples/12_write_denied/state.sop) · [Incidente](../../examples/12_write_denied/events.sop) · [Raport](../../runs/12_write_denied/report.sop) · [Jurnal](../../runs/12_write_denied/events.sop) · [Obligații și dovezi](../../runs/12_write_denied/progress.sop) · [Cunoaștere finală](../../runs/12_write_denied/beliefs.sop) · [Lume finală](../../runs/12_write_denied/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/12_write_denied/iterations/001.plan.sop) | [semantic-goal](../../runs/12_write_denied/iterations/001.observation.sop) |
| 2 | `fs.write` | [SOP](../../runs/12_write_denied/iterations/002.plan.sop) | [semantic-goal](../../runs/12_write_denied/iterations/002.observation.sop) |

## 13. Conflict de versiune și observație nouă

```sop
@task semantic-goal.task concept="copy" agent=assistant theme="/docs/source.txt" destination="/docs/copy.txt"
```

**Rezultat:** `solved`; 3 apeluri. 

**Apeluri efective:** `path.parent` → `fs.copy` → `fs.copy`.

[Context inițial](../../examples/13_copy_version_conflict/context.sop) · [Lume inițială](../../examples/13_copy_version_conflict/state.sop) · [Incidente](../../examples/13_copy_version_conflict/events.sop) · [Raport](../../runs/13_copy_version_conflict/report.sop) · [Jurnal](../../runs/13_copy_version_conflict/events.sop) · [Obligații și dovezi](../../runs/13_copy_version_conflict/progress.sop) · [Cunoaștere finală](../../runs/13_copy_version_conflict/beliefs.sop) · [Lume finală](../../runs/13_copy_version_conflict/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/13_copy_version_conflict/iterations/001.plan.sop) | [semantic-goal](../../runs/13_copy_version_conflict/iterations/001.observation.sop) |
| 2 | `fs.copy` | [SOP](../../runs/13_copy_version_conflict/iterations/002.plan.sop) | [semantic-goal](../../runs/13_copy_version_conflict/iterations/002.observation.sop) |
| 3 | `fs.copy` | [SOP](../../runs/13_copy_version_conflict/iterations/003.plan.sop) | [semantic-goal](../../runs/13_copy_version_conflict/iterations/003.observation.sop) |

## 14. Retry după busy fără efect

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Rezultat:** `solved`; 3 apeluri. 

**Apeluri efective:** `fs.stat` → `fs.read` → `fs.read`.

[Context inițial](../../examples/14_retry_busy_read/context.sop) · [Lume inițială](../../examples/14_retry_busy_read/state.sop) · [Incidente](../../examples/14_retry_busy_read/events.sop) · [Raport](../../runs/14_retry_busy_read/report.sop) · [Jurnal](../../runs/14_retry_busy_read/events.sop) · [Obligații și dovezi](../../runs/14_retry_busy_read/progress.sop) · [Cunoaștere finală](../../runs/14_retry_busy_read/beliefs.sop) · [Lume finală](../../runs/14_retry_busy_read/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/14_retry_busy_read/iterations/001.plan.sop) | [semantic-goal](../../runs/14_retry_busy_read/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/14_retry_busy_read/iterations/002.plan.sop) | [semantic-goal](../../runs/14_retry_busy_read/iterations/002.observation.sop) |
| 3 | `fs.read` | [SOP](../../runs/14_retry_busy_read/iterations/003.plan.sop) | [semantic-goal](../../runs/14_retry_busy_read/iterations/003.observation.sop) |

## 15. Reconciliere fără repetarea scrierii

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/docs/result.txt"
@text semantic-goal.attachment concept="text" text="committed exactly once\n"
```

**Rezultat:** `solved`; 3 apeluri. 

**Apeluri efective:** `path.parent` → `fs.write` → `operation.status`.

[Context inițial](../../examples/15_reconcile_committed_write/context.sop) · [Lume inițială](../../examples/15_reconcile_committed_write/state.sop) · [Incidente](../../examples/15_reconcile_committed_write/events.sop) · [Raport](../../runs/15_reconcile_committed_write/report.sop) · [Jurnal](../../runs/15_reconcile_committed_write/events.sop) · [Obligații și dovezi](../../runs/15_reconcile_committed_write/progress.sop) · [Cunoaștere finală](../../runs/15_reconcile_committed_write/beliefs.sop) · [Lume finală](../../runs/15_reconcile_committed_write/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/15_reconcile_committed_write/iterations/001.plan.sop) | [semantic-goal](../../runs/15_reconcile_committed_write/iterations/001.observation.sop) |
| 2 | `fs.write` | [SOP](../../runs/15_reconcile_committed_write/iterations/002.plan.sop) | [semantic-goal](../../runs/15_reconcile_committed_write/iterations/002.observation.sop) |
| 3 | `operation.status` | [SOP](../../runs/15_reconcile_committed_write/iterations/003.plan.sop) | [semantic-goal](../../runs/15_reconcile_committed_write/iterations/003.observation.sop) |

## 16. Rezultat incert fără confirmare

```sop
@task semantic-goal.task concept="write" agent=assistant theme=$text destination="/docs/result.txt"
@text semantic-goal.attachment concept="text" text="effect exists but receipt is lost\n"
```

**Rezultat:** `needs_observation`; 3 apeluri. Detaliu raportat: Reconciliation did not confirm the original operation and result. 

**Apeluri efective:** `path.parent` → `fs.write` → `operation.status`.

[Context inițial](../../examples/16_unresolved_write_outcome/context.sop) · [Lume inițială](../../examples/16_unresolved_write_outcome/state.sop) · [Incidente](../../examples/16_unresolved_write_outcome/events.sop) · [Raport](../../runs/16_unresolved_write_outcome/report.sop) · [Jurnal](../../runs/16_unresolved_write_outcome/events.sop) · [Obligații și dovezi](../../runs/16_unresolved_write_outcome/progress.sop) · [Cunoaștere finală](../../runs/16_unresolved_write_outcome/beliefs.sop) · [Lume finală](../../runs/16_unresolved_write_outcome/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `path.parent` | [SOP](../../runs/16_unresolved_write_outcome/iterations/001.plan.sop) | [semantic-goal](../../runs/16_unresolved_write_outcome/iterations/001.observation.sop) |
| 2 | `fs.write` | [SOP](../../runs/16_unresolved_write_outcome/iterations/002.plan.sop) | [semantic-goal](../../runs/16_unresolved_write_outcome/iterations/002.observation.sop) |
| 3 | `operation.status` | [SOP](../../runs/16_unresolved_write_outcome/iterations/003.plan.sop) | [semantic-goal](../../runs/16_unresolved_write_outcome/iterations/003.observation.sop) |

## 17. Task respins ca observație

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Rezultat:** `invalid_observation`; 2 apeluri. Detaliu raportat: Expected a tool-result semantic observation root. 

**Apeluri efective:** `fs.stat` → `fs.read`.

[Context inițial](../../examples/17_reject_task_observation/context.sop) · [Lume inițială](../../examples/17_reject_task_observation/state.sop) · [Incidente](../../examples/17_reject_task_observation/events.sop) · [Raport](../../runs/17_reject_task_observation/report.sop) · [Jurnal](../../runs/17_reject_task_observation/events.sop) · [Obligații și dovezi](../../runs/17_reject_task_observation/progress.sop) · [Cunoaștere finală](../../runs/17_reject_task_observation/beliefs.sop) · [Lume finală](../../runs/17_reject_task_observation/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/17_reject_task_observation/iterations/001.plan.sop) | [semantic-goal](../../runs/17_reject_task_observation/iterations/001.observation.sop) |
| 2 | `fs.read` | [SOP](../../runs/17_reject_task_observation/iterations/002.plan.sop) | [semantic-goal](../../runs/17_reject_task_observation/iterations/002.observation.sop) |

## 18. Fișier absent observat

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/absent.txt"
```

**Rezultat:** `blocked`; 1 apeluri. Detaliu raportat: No eligible continuation under current observations. 

**Apeluri efective:** `fs.stat`.

[Context inițial](../../examples/18_missing_file/context.sop) · [Lume inițială](../../examples/18_missing_file/state.sop) · [Incidente](../../examples/18_missing_file/events.sop) · [Raport](../../runs/18_missing_file/report.sop) · [Jurnal](../../runs/18_missing_file/events.sop) · [Obligații și dovezi](../../runs/18_missing_file/progress.sop) · [Cunoaștere finală](../../runs/18_missing_file/beliefs.sop) · [Lume finală](../../runs/18_missing_file/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/18_missing_file/iterations/001.plan.sop) | [semantic-goal](../../runs/18_missing_file/iterations/001.observation.sop) |

## 19. Buget de execuție epuizat

```sop
@task semantic-goal.task concept="read" agent=assistant theme="/docs/input.txt"
```

**Rezultat:** `budget`; 1 apeluri. Detaliu raportat: Invocation budget exhausted. 

**Apeluri efective:** `fs.stat`.

[Context inițial](../../examples/19_execution_budget/context.sop) · [Lume inițială](../../examples/19_execution_budget/state.sop) · [Incidente](../../examples/19_execution_budget/events.sop) · [Raport](../../runs/19_execution_budget/report.sop) · [Jurnal](../../runs/19_execution_budget/events.sop) · [Obligații și dovezi](../../runs/19_execution_budget/progress.sop) · [Cunoaștere finală](../../runs/19_execution_budget/beliefs.sop) · [Lume finală](../../runs/19_execution_budget/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.stat` | [SOP](../../runs/19_execution_budget/iterations/001.plan.sop) | [semantic-goal](../../runs/19_execution_budget/iterations/001.observation.sop) |

## 20. Query cu două rezultate

```sop
@task semantic-goal.task concept="read" agent=assistant theme=$located
@located semantic-goal.query concept="file" name="report.txt"
```

**Rezultat:** `needs_input`; 1 apeluri. Detaliu raportat: Query @located has 2 different values. 

**Apeluri efective:** `fs.find`.

[Context inițial](../../examples/20_ambiguous_file_query/context.sop) · [Lume inițială](../../examples/20_ambiguous_file_query/state.sop) · [Incidente](../../examples/20_ambiguous_file_query/events.sop) · [Raport](../../runs/20_ambiguous_file_query/report.sop) · [Jurnal](../../runs/20_ambiguous_file_query/events.sop) · [Obligații și dovezi](../../runs/20_ambiguous_file_query/progress.sop) · [Cunoaștere finală](../../runs/20_ambiguous_file_query/beliefs.sop) · [Lume finală](../../runs/20_ambiguous_file_query/world.sop)

| Iterație | Apel selectat | Circuit | Observație |
|---:|---|---|---|
| 1 | `fs.find` | [SOP](../../runs/20_ambiguous_file_query/iterations/001.plan.sop) | [semantic-goal](../../runs/20_ambiguous_file_query/iterations/001.observation.sop) |

