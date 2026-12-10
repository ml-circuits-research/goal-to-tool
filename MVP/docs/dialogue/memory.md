# Memorie, corecții și persistență

## Trei categorii distincte

| Categorie | Conținut | Participare la cererea nouă |
|---|---|---|
| Arhiva conversației | Cereri originale/efective, întrebări, răspunsuri, observații acceptate sau respinse, rapoarte | Păstrată integral și inspectabilă; nu execută automat taskuri istorice. |
| Context activ | Afirmații canonice încă valabile, preferințe persistente, observații a căror retenție este declarată | Folosit pentru query, inferență și planificare. |
| Starea tentativei curente | Rezultate intermediare, receipturi și legături necesare continuării aceluiași task | Păstrată în timpul clarificării; nu devine automat un rezultat pentru un task nou. |

`semantic-goal.info` din context și din `given` este o afirmație. Un `semantic-goal.task` afirmă o cerere, nu faptul că rezultatul există. O propunere de reinterpretare este ipotetică până la alegere. O observație respinsă rămâne în arhivă cu `accepted=false`, fără a deveni cunoaștere.

## Retenția stărilor observate

```sop
@files dialogue.memory concept="file" scope="session"
@counts dialogue.memory concept="word-count" scope="turn"
```

`scope=session` permite reutilizarea unui fapt de stare observat în cererile următoare. Este potrivit, de exemplu, pentru existența și conținutul unui fișier observat, cu evidența și timpul său. Preferințele de prospețime pot totuși să-l facă neeligibil.

`scope=turn` este implicit pentru rezultatele toolurilor care nu au o declarație. Este potrivit pentru rezultate calculate care trebuie recalculate când intrările se schimbă. În exemplu, o numărare de cuvinte nu rămâne activă după ce utilizatorul corectează conținutul fișierului. Rezultatul vechi rămâne în arhivă.

Receipturile de finalizare și concluziile inferate nu acceptă `scope=session`. Un receipt vechi nu trebuie să facă un task nou să pară deja executat. Concluziile se recalculează din premisele curente. În schimb, pe durata clarificării aceluiași task, receipturile confirmate rămân disponibile pentru a nu repeta o operație deja făcută.

Când un tool înlocuiește sau invalidează un fapt, sesiunea elimină vechea afirmație chiar dacă noua valoare are `scope=turn` sau bugetul nu permite păstrarea ei. „Nu păstrăm valoarea nouă” nu înseamnă „continuăm să credem valoarea despre care știm că este veche”. Acest caz și ștergerea fără înlocuire au teste dedicate.

Executivul transmite intern snapshotul confirmat prin `onState`, independent de `execution.report`. Astfel, raportul `summary` nu împiedică actualizarea corectă a memoriei și nu face să reapară un fapt invalidat.

## Corecții

O corecție se exprimă prin schema upstream existentă:

```sop
@fix semantic-goal.correction concept="replace" theme=$new
@new semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$body
@body semantic-goal.attachment concept="text" text="now there are four"
```

`replace` este o convenție explicită a API-ului de conversație. `theme` trebuie să indice un `info` valid, iar identitatea canonică a acestuia trebuie să existe deja. În catalogul exemplului, identitatea este `file.path`; noul fapt înlocuiește starea lui `notes.txt`. Un fișier cu altă cale rămâne altă entitate și poate produce ambiguitate.

Se poate furniza și o nouă afirmație obișnuită cu aceeași identitate. Integrarea atomică păstrează regula de înlocuire a stării. Wrapperul `correction` explicitează faptul că utilizatorul corectează o identitate existentă și este păstrat în istoricul conversației.

Nu există o comandă textuală ascunsă în `attachment`. Câmpul `text` transportă date. Numai proiecțiile și regulile declarate le pot folosi ca valori.

## Snapshotul conversației

[Schema dialogue](../../schemas/dialogue.sop) separă:

- `dialogue.session`: identitatea, versiunea, revizia și contractele exacte.
- `dialogue.context`: starea canonică și preferințele persistente, ca texte SOP.
- `dialogue.turn`: cererea originală, cererea efectivă, statusul, rapoartele și costul cumulat.
- `dialogue.observation`: observația originală și acceptarea ei de către executiv.
- `dialogue.exchange`: întrebările și răspunsurile exacte, inclusiv reinterpretările automate.
- `dialogue.execution`: contabilitatea fiecărei tentative, pentru bugete care supraviețuiesc clarificării și restartului.
- `dialogue.pending` și `dialogue.choice`: întrebarea încă deschisă.
- `dialogue.suspended`: identitatea execuției care trebuie reluată sau reconciliată.

`restoreText` cere o sesiune nouă, același `sessionId` și aceleași texte de contract. Verifică schemele, faptele, referințele relevante, contabilitatea și relația dintre cererea originală și propuneri. CNL este reconstruit din circuite.

Snapshotul este un artefact de stare al aplicației, destinat stocării controlate de host. Nu este un certificat semnat al adevărului observațiilor și nu autentifică sursele. Nu încărca un snapshot străin ca memorie deja autorizată. Importul de cunoaștere externă folosește [procedura de pachete](../knowledge/workflow.md), cu politici și proveniență separate.

## Restart și efecte incerte

Snapshotul conversației și jurnalul executivului au scopuri diferite. Primul păstrează dialogul și selecțiile; al doilea păstrează operația trimisă și reconcilierea. Pentru un apel de scriere al cărui rezultat nu este confirmat, `resume` necesită jurnalul original. Nu se generează o operație nouă prin simpla restaurare a conversației.

Un restart între o întrebare și răspuns este demonstrat în [simularea 14](../../runs/dialogue/14-restored-question). Un restart între apel și observație rămâne responsabilitatea mecanismului documentat în [persistența executivului](../architecture/persistence.md). `resume` impune existența checkpointului original. Un jurnal gol nu pornește o nouă scriere cu identitatea veche; statusul rămâne `needs_checkpoint`, costurile deja cunoscute rămân în contabilitate și sesiunea nu acceptă un task înlocuitor.

## Limite explicite și scalare

Implicit, o sesiune permite 1.000 de taskuri, 10.000 de fapte active și un snapshot de cel mult 16 MiB. Bugetele sunt configurabile de host. Depășirea lor produce un rezultat explicit; istoricul nu este tăiat arbitrar pentru a lăsa impresia că motorul vede tot.

O bază cu milioane sau miliarde de fire trebuie să rămână în store extern, accesat prin indicii și paginare. Arhiva conversației și checkpointurile curente sunt încă serializări complete la export. V6 nu implementează un jurnal conversațional distribuit sau compacție incrementală a întregului istoric.
