# Review v5 — cunoaștere adăugată printr-o procedură verificabilă

## Rezultatul acestei iterații

V5 transformă adăugarea cunoașterii într-un flux implementat: manifest SOP, surse și mapări explicite, validare, simularea modificărilor, import atomic condiționat de snapshot și conținut, verificări de query și testarea utilizării prin motor. Skillul [SOP Knowledge Authoring](../../skills/sop-add-knowledge/SKILL.md) instruiește un coding agent să parcurgă acest flux și să extindă și regulile/contractele când datele singure nu sunt suficiente.

| Problemă verificată în v4 | Schimbarea din v5 | Granița rămasă |
|---|---|---|
| Procedura de ingestie era lăsată adaptorului | Pachet și CLI `validate`, `preview`, `import`, `check` | CSV/SOP sunt implementate; SQL/RDF/OWL necesită adaptoare de pregătire explicite. |
| Identități suprascrise fără compararea dovezii | Import verificat cu `reject-conflict` și `same-source-newer`, metadate per fapt și replay fără modificări | Nu există arbitraj automat între surse sau istorie completă a dovezilor alternative. |
| Preview fără legătură obligatorie cu aplicarea | Snapshot CAS în tranzacție, digest al conținutului încărcat și copie compilată privată | Digestul nu autentifică sursa; workspace-ul local este controlat de gazdă. |
| O schemă validă putea părea dovadă a utilității | Verificări de query distincte de teste `runAgent`; exemplu cu 7 cereri și compunere în 3 apeluri | Corectitudinea modelării domeniului cere teste/adaptoare adecvate fiecărei surse. |
| O pagină mică putea examina foarte mulți candidați | Fereastră SQL limitată înaintea filtrelor reziduale, cursor pentru pagini parțiale chiar goale | Limita candidaților nu preemptă toate instrucțiunile SQL sau I/O. |
| Un tool putea rămâne așteptat fără termen | `execution.call-timeout`, `AbortSignal`, ignorarea răspunsului întârziat, conservarea efectului incert | Anularea este cooperativă; CPU sincron, callbacks și jurnalul cer control suplimentar al gazdei. |
| Lipsa unui ghid operațional coerent | [Import, ownership, timeout, recuperare, backup și migrare](../operations/README.md) | Jurnalul incremental, compactarea completă și coordonarea multiworker nu sunt implementate. |

## 1. Ce rulează efectiv

[Exemplul mentenanței](../knowledge/walkthrough.md) importă registrul echipamentelor, procedurile și bugetele într-o bază SQLite, o redeschide și execută cererile. Toate folosesc același catalog și aceiași cinci algoritmi expuși ca tooluri. Adaptorul nu primește identificatorul scenariului.

Sunt verificate: un răspuns din cunoaștere, o concluzie derivată prin join, un deviz prin calcul → comparare → formulare, un deviz peste buget, două cereri fără premise suficiente și o entitate nouă adăugată numai prin date. Rezultatele negative au zero apeluri. Un import repetat schimbă zero fapte; actualizarea veche și conflictul între surse sunt respinse atomic. Vezi [rezultatele SOP](../../runs/knowledge-authoring/summary.sop).

```sh
node scripts/knowledge-demo.mjs
node --test tests/v5-knowledge-demo.test.mjs
```

Testele de query ale pachetului nu execută reguli sau tooluri. Ele verifică faptele efectiv stocate și disting o limită inferioară deja demonstrată de o limită superioară ce cere parcurgere completă. Un buget epuizat fără dovadă suficientă este `inconclusive`, nu succes.

## 2. Schema și controalele

Schema semantic-goal upstream este păstrată. V5 adaugă două profile de autorare generate: [pachete](../../schemas/knowledge-package.sop) și [rapoarte de cunoaștere](../../schemas/knowledge-reports.sop). Rezultatele demonstrațiilor au propria [schemă](../../schemas/knowledge-demo.sop). Registrul are 41 de preferințe executate, inclusiv cele două noi pentru deadline și examinarea candidaților.

Pachetele sunt limitate implicit la 10.000 de fapte și 16 MiB. Aceasta este o unitate de lucru atomică și verificabilă; un corpus mare se pregătește în pachete deterministe. Pipeline-ul nu materializează un miliard de fapte în memoria unui agent și nu promite o tranzacție atomică peste toate pachetele.

## 3. Verificare și limite ale dovezilor

[Logul suitei](../../runs/review-v5/test-run.txt) consemnează **222 de teste trecute, zero eșecuri și zero teste omise**, în aproximativ 2,6 secunde pentru această rulare a suitei (nu latența unei cereri). Testele noi verifică sursele/mapările, păstrarea provenienței, conflictele, CAS, identitatea pachetului compilat, paginile limitate, deadline/anulare și folosirea cunoașterii de către agent. [Verificatorul distribuției](../../scripts/verify-package.mjs) verifică schemele generate, circuitele SOP, circuitele de progres, legăturile documentației și absența fișierelor JSON publice.

Mediul acestei revizii este Node 24.22.3, Linux x64, CPU. Rulările v4 din [reviewul anterior](version-4.md) rămân dovezi istorice pe altă versiune Node; nu sunt remăsurate și nu trebuie prezentate ca performanța v5. Nu a fost măsurat un corpus de un miliard de fapte și nu a fost realizată o comparație cu LLM.

## 4. Următoarea graniță de implementare

Această revizie consolidează adăugarea și consumarea cunoașterii, precum și două limite operaționale concrete. Păstrează checkpointuri integrale; nu introduce inferență distribuită, lease-uri ale execuției, migrare automată de ontologii, `map` universal sau planificare contingentă. Pentru un pilot, folosește domeniul, adaptoarele și criteriile măsurabile din [ghidul de operare](../operations/README.md).


## 5. Skill folosit pe o sursă nouă

Skillul a fost aplicat într-un context separat, folosind alte nume de coloane, alte identități și sume în euro cu zecimale. Agentul a pregătit conversia exactă în eurocenți și mapările explicite, apoi a folosit catalogul și handler-ele existente. [Integrarea facility-register](../knowledge/facility-register.md) conține sursele, adaptorul de pregătire, pachetul și testele rezultate.

Cinci fapte importate permit devizul pentru `fan-63`: 13.813 eurocenți prin trei apeluri, în limita bugetului de 15.000. Pentru `fan-64`, starea `ready` nu justifică intervenția; motorul se oprește cu zero apeluri. Catalogul a rămas identic. Acesta este un exercițiu independent de folosire a skillului pe o sursă nouă; nu este o estimare statistică a succesului său pe orice domeniu.

Reviewul independent a găsit și o verificare insuficientă la granița magazinului extern: un checker putea număra rânduri din afara patternului sau din snapshoturi diferite. V5 verifică acum schema, potrivirea, snapshotul efectiv, avansarea cursorului și duplicatele înainte de a certifica numărul rezultatelor. Digestul pachetului este păstrat și în rapoartele de import respins. Testele de regresie reproduc aceste cazuri.
