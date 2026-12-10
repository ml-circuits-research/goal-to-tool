# Cum extinzi biblioteca pentru o aplicație

## Pornește de la contribuția necesară

Un coding agent primește codul toolului, documentația sa, o cerere semantic-goal și observația care ar dovedi îndeplinirea cererii. El verifică dacă lipsește o sursă de date, o mapare, o regulă, un algoritm sau doar legătura declarativă dintre două capabilități existente. Nu este necesar să creeze încă un tool dacă rezultatul se poate obține prin compunerea celor existente.

Procedura completă pentru funcții și comenzi este în [authoring](../tools/authoring.md). [Skillul SOP Knowledge Authoring](../../skills/sop-add-knowledge/SKILL.md) adaugă procedura v7. Un test independent pornește de la [funcția de medie ponderată](../../examples/learning-extension/weighted-mean.mjs) și documentația ei, fără modificarea plannerului sau a celor 100 de definiții implicite.

## Contract, implementare, cunoaștere

Contractul precizează argumentele, unitățile, mutația, outcomes, limitele, anularea, identitatea operației și rezultatele observabile. Implementarea este funcția reală sau un adaptor pentru protocol. Cunoașterea auxiliară precizează cum se obțin parametrii, ce concepte sunt echivalente, ce reguli se aplică și ce observații rămân valabile după o schimbare.

Pentru operațiile cognitive finite, descriptorul din `src/default-tools/catalog.mjs` este o cale comodă: generatorul produce contractele și bindingurile SOP. Pentru tooluri cu efecte fizice sau argumente obținute prin joinuri, contractele native oferă controlul complet. Ambele căi ajung la același executiv.

Extensia se înregistrează în gazdă alături de `defaultTools`; nu se inserează o ramură nouă în `engine.mjs` după numele capabilității. Catalogul implicit rămâne exact 100. Pregătirea și validarea contractelor se pot face o dată; fiecare execuție primește o instanță izolată a mapărilor și politicilor.

## Ce cunoaștere simbolică adaugi

| Nevoie | Formă SOP |
|---|---|
| Identitatea unui obiect și câmpurile sale | `fact.spec`, `fact.slot`, `fact.key` |
| Legătura cu rolurile unei întrebări | `query.role`, `query.binding` |
| Rezultatul cerut de un concept de task | `goal.intent`, `goal.want`, `kb.pattern` |
| Condiții derivabile din fapte | `rule.spec`, `rule.when`, `rule.then`, guards |
| Un input obținut de alt tool | `tool.need` și `tool.provide` |
| Starea confirmată după apel | `tool.outcome`, `tool.observe`, invalidări |
| Origine, licență și conversii de sursă | `knowledge.source`, mappings și manifestul pachetului |
| Costul sau admisibilitatea unei operații | `policy.*` și preferințe semantic-goal |
| O reinterpretare justificată | Metadatele `interpretation.*` și etichetele `cnl.*` |

Descrie exact semantica sursei. Păstrează negația și necunoscutul, cheile, unitățile și timpul observației. [Adaptorul Horn](../../knowledge/relevance-horn.mjs) arată o mapare verificată din fapte canonice în candidați, apoi în inputul solverului. `sign` nu este pierdut; un indiciu de retrieval din `goal.known` nu este transformat în premisă demonstrată.

## Ce date înveți

Mai întâi măsoară dacă premisa utilă intră în pool. Dacă nu, repară selectorii/indexurile. Dacă intră dar este eliminată de top-k, pregătește date de ranking. Păstrează scopul, candidații și versiunile lor, selecția, bugetul, dovada, verificatorul și costul real. Un rezultat dorit de utilizator nu este o etichetă de adevăr; un rezultat verificat poate oferi suport pozitiv.

[Skillul de antrenare](../../skills/sop-train-intuition/SKILL.md), [colecția](../intuition/collection.md) și [sursele externe](../intuition/sources.md) descriu separarea pe grupuri, negativele, datele necunoscute, fitul offline și promovarea. Coding agentul poate scrie un parser de sursă ori un verificator pentru un formalism nou. Fiecare asemenea schimbare cere exemple independente și o versiune semantică nouă, înainte de a produce etichete pentru învățare.

## Cum dovedești că extensia este utilă

Testează un input nou, cel puțin un caz de compunere prin motor, un caz negativ și un efect observabil independent. Pentru solver, verifică martorul. Pentru tool cu stare, verifică modificarea și reluarea. Pentru retrieval, verifică identitatea și acoperirea sub buget. Pentru un rezultat inductiv, caută contraexemple și păstrează statutul de ipoteză.

Păstrează cererea, circuitul de apel, observația acceptată și raportul în SOP. Documentează fragmentul exact rezolvat, sursele și limitele în `docs/`. O nouă capabilitate este acceptată când aceste artefacte confirmă semantica contractului, nu doar când parserul acceptă schema.
