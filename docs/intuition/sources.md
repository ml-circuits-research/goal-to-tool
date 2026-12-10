# Cercetări și surse externe pentru relevanță

## Ce este folosit efectiv

Datele antrenării v1 sunt generate local; niciun corpus extern nu a fost descărcat sau importat pentru a obține cifrele livrate. [sources.sop](../../data/intuition/sources.sop) înregistrează originea locală, transformarea și hashul corpusului. Referințele de mai jos fundamentează arhitectura și propun surse pentru iterații ulterioare.

**Selecția premiselor.** [DeepMath — Deep Sequence Models for Premise Selection](https://arxiv.org/abs/1606.04442) studiază selecția neuronală a premiselor pentru demonstrarea automată pe corpusul Mizar, într-o abordare în două etape. Legătura utilă aici este separarea selecției de demonstrare. Modelul nostru este mult mai mic și primește caracteristici structurale explicite; nu reproduce modelul sau rezultatele articolului.

**Extragerea dependențelor din dovezi.** [LeanDojo](https://arxiv.org/abs/2306.15626) și [implementarea autorilor](https://github.com/lean-dojo/LeanDojo) oferă infrastructură pentru interacțiune cu Lean și retrieval de premise. [Release-ul v5 al benchmarkului](https://zenodo.org/records/10114157) identifică un artefact concret și declară CC BY 2.0 pentru date. Licența codului și licențele proiectelor Lean din care se extrag dovezi sunt aspecte distincte; un import trebuie să păstreze atribuirea și versiunea exactă.

**Preantrenarea contrastivă.** [Unsupervised Dense Information Retrieval with Contrastive Learning](https://arxiv.org/abs/2112.09118) și [Contriever](https://github.com/facebookresearch/contriever) descriu învățarea unor reprezentări de retrieval din vederi pozitive și negative contrastive. Aceasta inspiră propunerea de două encodere, nu o componentă implementată în v1. Vecinătatea semantică învățată nu constituie o dovadă logică.

**Evaluarea retrievalului pe distribuții diferite.** [BEIR](https://github.com/beir-cellar/beir) reunește benchmarkuri de regăsire a informației și permite comparații între sisteme lexicale, dense și rerankere. Repository-ul declară Apache 2.0 pentru cod; corpusurile componente au propriile condiții. Etichetele de relevanță ale documentelor pot antrena retrievalul, dar nu certifică suportul unei demonstrații SOP.

**Indexare vectorială.** [Faiss](https://faiss.ai/) și [documentația indexurilor](https://github.com/facebookresearch/faiss/wiki/Faiss-indexes) descriu alternative exacte și aproximative, inclusiv compresie. Acesta este un candidat de backend pentru corpusul global; distribuția v7 nu include Faiss și nu a fost benchmarkată pe miliarde de fapte.

## Plan de import, cu semantica păstrată

| Sursă | Ce poate deveni candidat | Etichetă disponibilă | Adaptor necesar |
|---|---|---|---|
| Generatoare Horn/graf locale | Fapt, regulă conjunctivă, muchie, limită | Suport reverificat de solverul livrat | Implementat în `dataset.mjs`. |
| LeanDojo / proiect Lean | Teoremă, lemă, stare de dovadă, premisă accesibilă | Dependențe dintr-o dovadă reexecutată | AST, legături de identitate și verificator Lean extern; nu conversie textuală în Horn. |
| Corpus Mizar pentru premise | Conjectură și formule candidate | Premise ale unei dovezi verificate | Parser al formalismului, versiune de bibliotecă, verificator compatibil. |
| O componentă BEIR | Document/pasaj și cerere | Judecată de relevanță a sursei | Schema de documente, proveniență, encoder textual; evaluare retrieval separată de proof coverage. |
| Execuții ale aplicației | Fapte folosite, reguli aplicate, observații din tools | Suport confirmat de verificatorul aplicației | Colectorul livrat plus identități stabile și verificator specific domeniului. |

Pentru fiecare sursă definește un tabel de mapare înainte de import: câmp extern → concept/rol SOP, identitate, tip, unitate, polaritate, domeniul cuantificării și versiunea interpretării. De exemplu, o regulă Horn ground `p(a) ∧ q(a) → r(a)` poate fi reprezentată printr-un candidat `rule` cu corpul format din două identități de atomi și un cap. O formulă Lean dependentă nu poate fi redusă la aceeași reprezentare fără pierderea semanticii: păstrează AST-ul și delegă verificarea către Lean.

Același fapt din două surse primește aceeași identitate canonică numai dacă regulile de echivalare o justifică. Altfel păstrează două afirmații și legătura explicită de echivalare sau incompatibilitate. Un nume asemănător sau un embedding apropiat nu produce această echivalare. Proveniența și drepturile de utilizare stau în manifestul de import, la nivelul sursei, nu repetate ca URL pe fiecare rol.

Schema `intuition.source` permite un manifest SOP minimal. Acesta este un exemplu de plan, nu dovada unui import executat:

```sop
@lean_release intuition.source name="leandojo-benchmark" version="v5" origin="https://zenodo.org/records/10114157" license="CC-BY-2.0" artifact="external/leandojo-v5" checksum="to-be-computed-after-download" transform="planned:lean-ast-adapter-v1" verification="planned:Lean-replay" status="proposed-not-imported"
```

La import, înlocuiește hashul și starea cu valori calculate și păstrează manifestul lângă artefactul convertit. Verifică în sursa primară licența release-ului exact, atribuirea și drepturile corpusurilor incluse. Nu deduce licența datelor din licența codului. Păstrează sursele originale necesare auditului, dar oferă motorului circuitul canonic și indexurile sale.

## Construirea exemplelor de ranking

Exemplul pozitiv trebuie legat de un scop și de contextul în care premisa este disponibilă. Nu este suficientă perechea „două expresii asemănătoare”. Dintr-o dovadă extrage suportul verificat; dintr-un drum extrage muchiile; dintr-un workflow extrage observațiile care justifică precondițiile acțiunii. Verifică din nou rezultatul după conversie.

Pentru candidați dificili folosește retrievalul real: predicate identice cu alte argumente, reguli cu concluzia cerută și o premisă lipsă, informație mai veche despre aceeași entitate și rute aproape valabile. Marchează separat nepotrivirea verificată, nefolosirea într-o dovadă și simpla necunoaștere. Negativul ales automat de miner este o propunere care trebuie verificată ori păstrată ca supervizare slabă explicită.

Împarte conversațiile, documentele, modulele și problemele în grupuri înainte de minerit. Îngheață testul și evită perechile aproape identice între splituri. Înregistrează și recallul primului retrieval: un reranker nu poate recupera o premisă absentă din lot. Antrenează numai după aceste verificări, compară cu euristici structurale și un model liniar, apoi aplică procedura de [promovare și revenire](collection.md).

Pentru o aplicație nouă, agentul de coding trebuie să livreze trei lucruri separat: adaptorul semantic, verificatorul rezultatelor și datele pentru ranking. Aceste componente au contracte și teste diferite. Un model mai mare nu înlocuiește primele două.
