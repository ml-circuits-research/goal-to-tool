# Skill pentru coding agent: SOP Knowledge Authoring

Skillul livrat este în [docs/skills/sop-add-knowledge/SKILL.md](../skills/sop-add-knowledge/SKILL.md). El este o procedură pentru agentul care pregătește și verifică proiectul; nu intră în bucla simbolică de execuție. Instrucțiunile sale sunt în engleză pentru reutilizare de către coding agents, iar ghidurile proiectului sunt în română.

## Ce sarcină îi dai

Un exemplu de cerere completă:

> Folosește skillul SOP Knowledge Authoring din `docs/skills/sop-add-knowledge/SKILL.md`. Adaugă exportul CSV al inventarului din directorul indicat, păstrând sursa și momentul observației. Refolosește conceptele existente și explică maparea fiecărei coloane. Pregătește un pachet, importă într-o bază temporară și demonstrează cererea semantic-goal cerută, inclusiv un caz fără premise suficiente. Nu modifica baza de producție în această sarcină.

Dacă importul în baza țintă este deja autorizat, spune calea bazei și domeniul schimbării. Skillul cere preview și verificarea conținutului/snapshotului, fără să transforme aceste verificări într-o aprobare repetată a aceleiași acțiuni.

## Ce trebuie să producă

| Rezultat | De ce este necesar |
|---|---|
| Contractul sursei: identități, câmpuri, unități, timp, proveniență | Împiedică echivalarea arbitrară a unor etichete asemănătoare. |
| Manifest, mapări și date canonice | Permite repetarea importului cu aceeași semantică. |
| Reguli sau contracte suplimentare, numai dacă lipsesc | Face explicită legătura de la date la condițiile unui tool sau scop. |
| Rapoarte `validate`, `preview`, `import`, `check` | Arată ce a fost verificat și ce modificări s-au aplicat. |
| Cerere semantic-goal, planuri, observații și teste | Arată folosirea efectivă a cunoașterii și oprirea corectă când lipsește o premisă. |
| Documentarea modificării în `docs/knowledge/` | Permite altui agent sau inginer să revizuiască sensul și să continue. |

Skillul nu cere un tool nou pentru fiecare întrebare. Întâi caută dacă noile date se potrivesc catalogului existent. Adaugă o regulă sau un contract numai când relația necesară lipsește. Pentru o capacitate în afara fragmentului logic, cere o implementare explicită a algoritmului ori o extensie a motorului; nu ascunde acea capacitate într-un text descriptiv.

## Cum îl reutilizezi

Poți indica direct fișierul unui coding agent capabil să citească instrucțiuni locale. Dacă mediul tău are un mecanism de instalare a skillurilor, copiază întregul director `sop-add-knowledge`, inclusiv `references/` și `agents/`, conform acelui mecanism. Numele skillului este `sop-add-knowledge`. Nu presupune că simpla existență a unui director în `docs/` îl instalează automat în orice agent.

Skillul verifică mai întâi că lucrează cu o versiune care include `scripts/knowledge.mjs` și `src/knowledge-package.mjs`. Nu trebuie aplicate comenzi v5 unei copii v4 fără această verificare. Documentația detaliată este în [procedură](workflow.md), [schema pachetului](package-schema.md) și [surse](sources.md).

## Funcții și comenzi existente în v6

Skillul include acum procedura [din sursă în contract și binding](../skills/sop-add-knowledge/references/tool-bindings.md). Pentru o astfel de sarcină, poți cere:

> Folosește sop-add-knowledge pe acest proiect. Citește modulul și documentația API indicate. Integrează funcțiile prin contracte și bindinguri SOP, fără ramuri în motor după numele toolului. Declarează premisele, unitățile, identitățile rezultatelor și toate outcome-urile relevante. Demonstrează o cerere semantic-goal care compune cel puțin două funcții, o intrare nouă și cazuri negative. Pentru dialog, adaugă etichete CNL, surse de argumente și echivalențe justificate. Păstrează toate ghidurile în docs/ și urmele în SOP.

Autorul produce separat semantica `tool.*`, legarea interfeței `binding.*` și cererile de acceptare. Circuitele `agent.call` sunt produse de executiv. Funcțiile obișnuite pot întoarce valori native; binderul le transformă în observații validate. Pentru un protocol în afara fragmentului generic, skillul cere un adaptor înregistrat și testează granița sa, fără a pretinde că schema singură execută acel protocol.

[Integrarea disponibilității](availability/README.md) este rezultatul aplicării skillului într-un context separat, pornind de la trei funcții și documentația lor. Agentul a autorat contractele, bindingurile, importul și nouă scenarii; nucleul nu a fost modificat. Exemplul demonstrează procedura pe un domeniu nou, cu rezultate verificate independent. [Istoricul conversației](../dialogue/history-tools.md) arată cum se poate expune și arhiva prin tooluri declarate, păstrând diferența dintre dovezi istorice și stare actuală.
