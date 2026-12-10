# Surse externe și import în masă

## 1. Ce este implementat și ce este procedură de integrare

V5 citește pachete locale cu **CSV și fapte SOP native**. Declară sursele, convertește tipuri scalare, aplică dicționare explicite, validează schemele și verifică înlocuirile în SQLite. Nu descarcă automat URI-ul sursei și nu include un parser RDF/OWL sau un conector SQL generic.

| Sursă | Intrare disponibilă astăzi | Pregătirea necesară |
|---|---|---|
| CSV | Direct, prin `knowledge.dataset format="csv"`. | Mapping al coloanelor, valori canonice, tipuri și timestamp justificat. |
| Export SOP | Direct, prin `format="sop"`. | Fapte conforme catalogului și, când sunt cunoscute, dovezi `kb.evidence`. |
| Bază SQL de business | Export CSV ori generator SOP într-un adaptor separat. | Query de extracție, identitate stabilă, snapshot și conversii de tip/unitate. |
| RDF/SKOS | Transformare într-un adaptor separat, apoi CSV/SOP. | Interpretarea predicatelor, dicționar IRI → ID canonic și alegerea relațiilor necesare. |
| Ontologie OWL | Proiecție explicită într-un adaptor sau un reasoner extern. | Clasificarea axiomelor suportate, traduceri justificate și evidența celor neacoperite. |
| Documente text | Formalizare înaintea acestui pipeline. | Un agent poate propune fapte și reguli, apoi acestea trec prin revizie și testele de acceptare. |

Rețetele de mai jos descriu cum proiectăm adaptoarele suplimentare. Ele nu adaugă în mod implicit funcționalități la CLI-ul livrat.

## 2. SQL: exportă sensul și identitatea

Pentru fiecare tabel sau view ales, stabilește o mapare la conceptele canonice. Nu utiliza automat cheia surrogate a unui tabel ca identificator universal: două baze pot avea aceeași valoare numerică pentru entități diferite. Folosește o cheie de business justificată sau un ID cu spațiu de nume stabil în registrul de identități.

Un export util pentru exemplu conține `Asset`, `Model`, `State`, fără a îngloba un dump întreg într-un câmp text. Regula de conversie `PUMP-A → pump-17` trebuie să fie stabilă între revizii. Dacă sursa își schimbă cheia, păstrează maparea istorică și verifică explicit continuitatea entității.

Extrage loturile dintr-un snapshot coerent sau păstrează versiunea sursei. Un adaptor trebuie să distingă `NULL`, șirul gol, valoarea necunoscută și valoarea zero. Pipeline-ul actual nu inventează valori pentru câmpuri obligatorii: exportatorul fie produce o valoare justificată, fie omite/respinge înregistrarea și raportează decizia în pregătirea sursei.

Tratează ștergerile separat. Un export mai mic nu dovedește că obiectele lipsă au fost șterse din lume. V5 nu face reconcilierea automată a unui snapshot de sursă prin ștergerea tuturor faptelor absente; un protocol de retractare trebuie proiectat explicit înainte de a folosi exporturi de tip snapshot ca sursă de ștergeri.

## 3. RDF: păstrează identitatea, normalizează vocabularul la graniță

RDF reprezintă afirmații prin triple; nodurile pot folosi IRI-uri, literali sau blank nodes. IRI-urile au semnificație de identificatori globali, în timp ce blank nodes nu trebuie tratați ca identificatori globali stabili între două exporturi. Sursa normativă este [RDF 1.1 Concepts and Abstract Syntax, secțiunile 1.1–1.3 și 3](https://www.w3.org/TR/rdf11-concepts/).

Procedura propusă pentru un adaptor este:

1. Citește serializarea RDF cu un parser al formatului respectiv; nu împărți textul după spații.
2. Selectează predicatele de care au nevoie query-urile, regulile și toolurile domeniului.
3. Mapează fiecare entitate la un ID canonic stabil și fiecare predicat utilizat la o relație ori un câmp declarat în `fact.spec`.
4. Păstrează IRI-ul original, formatul sursei și mappingul în stratul de proveniență/configurare al adaptorului. Emite în baza operațională ID-urile și conceptele canonice.
5. Convertește literalii și unitățile conform schemei; respinge valorile fără o conversie justificată.
6. Produce pachete SOP/CSV și rulează aceleași verificări de import și acceptare ca pentru date locale.

Nu este necesar ca un tool de deviz să primească URI-ul unui predicat. El primește `equipmentId`, `minutes` și `rateCentsPerHour`. Relația dintre vocabularul extern și aceste câmpuri este o decizie a adaptorului, verificată înainte de publicarea datelor. URI-ul nu este apelat în timpul planificării pentru a obține automat sensul predicatului.

O mapare unificată nu presupune că orice predicat extern devine un câmp al aceluiași obiect. Relațiile cu mai mulți participanți, temporalitatea și calificatorii pot cere concepte distincte. Definirea acestor concepte păstrează semantica; eliminarea participanților pentru a simplifica forma ar schimba afirmația.

## 4. SKOS: nu confunda etichetele, ierarhia și identitatea

SKOS distinge etichetele lexicale, legăturile ierarhice și mapările dintre scheme. `broader` și `narrower` nu sunt declarate tranzitive; `broaderTransitive` are alt rol. `closeMatch` și `exactMatch` nu sunt sinonime pentru identitatea individuală `owl:sameAs`. `exactMatch` are o semantică de corespondență între concepte pentru utilizări de regăsire, nu o autorizație generală de a uni toate obiectele operaționale. Vezi [SKOS Reference, secțiunile 5, 8.6.6 și 10.6.8](https://www.w3.org/TR/skos-reference/).

În adaptorul nostru, păstrează patru categorii separate:

| Informație de sursă | Tratament în domeniul canonic |
|---|---|
| O etichetă alternativă | Alias lexical pentru găsirea unui concept, fără a deduce identitatea altor entități cu aceeași etichetă. |
| O relație mai general/mai specific | Relație direcțională, cu propriul concept și reguli numai dacă domeniul le declară. |
| O corespondență între scheme | Candidat de aliniere; verifică dacă substituția este valabilă pentru câmpurile consumate de tooluri. |
| Două chei care identifică aceeași resursă reală | Mapare de identitate acceptată explicit și testată pentru coliziuni. |

Exemplu: „pompă” și „echipament” nu sunt două valori interschimbabile ale `modelId`. O relație de categorie poate ajuta un query de clasificare, dar nu permite folosirea procedurii unui model de pompă pentru orice echipament. Doar o regulă de compatibilitate suficient de precisă ar permite acea substituție.

Pipeline-ul `knowledge.value` este un dicționar de conversie local unui câmp. Nu implementează de la sine întregul sistem SKOS. Adaptorul poate construi acel dicționar din echivalări deja acceptate, păstrând separat justificarea lor.

## 5. OWL: declară exact ce ai tradus

OWL oferă clase, proprietăți, indivizi și axiome cu o semantică formală. Lipsa unei afirmații într-o ontologie nu este, în general, o demonstrație a falsității ei. Aceste distincții sunt explicate în [OWL 2 Primer, secțiunile 2–6](https://www.w3.org/TR/owl2-primer/).

Pentru acest motor, inventariază axiomă cu axiomă proiecția acceptată:

| Conținut | Tratament propus |
|---|---|
| Afirmații concrete despre entități | Fapte canonice, după validarea identității și a tipurilor. |
| O incluziune simplă folosită pentru clasificare | Regulă pozitivă între concepte declarate, cu test pentru consecințele acceptate. |
| O relație tranzitivă relevantă | Reguli recursive cu toate variabilele concluziei legate în premise și cu bugete de inferență. |
| Egalitate între indivizi | Revizie explicită a identităților și a tuturor referințelor dependente; nu simplă redenumire a unei etichete. |
| Cardinalități, existențiale sau alte construcții neacoperite | Păstrează ca neacoperite ori delegă unui reasoner cu un contract de tool și proveniența concluziilor. |

Acesta este un plan de proiecție într-un profil restrâns, nu un compilator OWL complet. Nu transforma lipsa unei triple în `polarity="negative"`. Nu genera un individ concret doar pentru că o axiomă spune că există ceva. Dacă un reasoner extern furnizează o concluzie, descrie exact premisele, versiunea ontologiei și ce garantează verificarea lui.

O regulă importată trebuie să respecte [fragmentul executat de motor](semantics.md): concluzie cu variabile din premise, gărzi suportate și un concept derivat declarat. Un agent poate ajuta la redactare, dar fiecare familie de traduceri cere exemple pozitive și contraexemple. Conținutul care nu poate fi proiectat fidel rămâne declarat neacoperit; nu este introdus sub forma unei reguli aproximative fără marcaj.

## 6. Loturi mari și publicații coerente

Un pachet v5 are implicit cel mult 10.000 de fapte și 16 MiB de text total. Împarte corpusul în loturi reproductibile, de exemplu după o cheie stabilă sau după domeniu. Menține un registru al loturilor cu identificatorul sursei, versiunea, digestul, intervalul cheilor și rezultatul importului; acest registru aparține procesului de ingestie, nu este un nou tip de fir executat de CLI.

Fluxul pentru un corpus mare este:

1. Extrage și normalizează un lot bounded.
2. Validează-l și calculează previzualizarea pentru generația curentă a bazei.
3. Aplică lotul cu digestul și snapshotul verificate; reia exact același lot după o întrerupere și verifică deciziile de replay.
4. Rulează verificările stocate și testele de acceptare relevante; înregistrează rezultatul.
5. Publică versiunea de date numai când setul de loturi care definește acea versiune este complet verificat.

Fiecare lot este atomic, dar corpusul întreg nu este. Dacă execuțiile citesc baza în timpul importurilor, generația se schimbă și traversările începute pe generația veche pot primi `stale_cursor`. Pentru o publicație coerentă a unui corpus întreg, gazda poate pregăti o bază nouă izolată și poate comuta explicit consumatorii după verificare. Mecanismul de publicare și comutare nu este implementat de aceste comenzi; nu se pretinde că un singur `import` realizează o migrare distribuită.

Nu include toate faptele importate în `contextText` sau `domainContextText`. În execuție se furnizează `knowledgeStore`, iar analiza de retrieval cere selectori legați de scop și de precondiții. Păstrează indexuri și chei utile query-urilor reale. Un câmp fără constante selective sau o cerere de enumerare foarte mare poate consuma bugetul chiar dacă rezultatul final este mic.

## 7. Dovezi pentru acceptarea unei surse noi

Verifică măcar un query pe cheie, un query pe o relație, un join între două surse, o actualizare repetată, un conflict și o cerere semantic-goal care consumă informația nouă. Compară rezultatele cu un set independent extras din sursă. Pentru reguli, adaugă un contraexemplu și o retragere a suportului. Pentru tooluri cu efecte, păstrează separat testele de reconciliere și idempotency.

Scalarea se măsoară pe distribuția reală a cheilor și pe query-urile reale, cu persistență și concurență dacă acestea sunt cerute de aplicație. Importul reușit al unui milion de rânduri nu demonstrează singur eficiența tuturor combinațiilor de reguli și planuri.
