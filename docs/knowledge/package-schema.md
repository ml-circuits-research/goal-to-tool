# Schema pachetului de cunoaștere

Definițiile executabile sunt `packageSchemas` și `knowledgeReportSchemas` în [knowledge-package.mjs](../../knowledge/knowledge-package.mjs). Loaderul Node este [knowledge-node.mjs](../../knowledge/knowledge-node.mjs); acesta adaugă accesul local la fișiere, digestul și operațiile SQLite. Parserul și normalizarea din primul modul folosesc ES Modules portabile. Browserul trebuie să furnizeze textele fișierelor; nu importă modulul Node.

## Manifestul

| Tip de fir | Câmpuri | Interpretare |
|---|---|---|
| `knowledge.package` | `name`, `version`, `catalog`, `policy`; opțional `description` | Exact un fir. Catalogul este o cale locală relativă. Politica este `reject-conflict` sau `same-source-newer`. |
| `knowledge.source` | `name`, `uri`, `license` | Identitatea canonică a sursei și metadatele ei. Nu autentifică sursa. |
| `knowledge.dataset` | `source=$ref`, `path`, `format`; opțional `mapping=$ref`, `observedAt`, `delimiter` | Un fișier local CSV sau SOP. CSV cere mapping; SOP nu acceptă mapping CSV. |
| `knowledge.mapping` | `concept` | Conceptul canonic declarat în catalog. |
| `knowledge.field` | `mapping=$ref`, `column`, `role`, `datatype`; opțional `trim` | Proiectează o coloană într-un câmp. Tipurile de conversie sunt `string`, `integer`, `number`, `boolean`. |
| `knowledge.constant` | `mapping=$ref`, `role`, `value` | Un scalar fix adăugat fiecărui rând. |
| `knowledge.value` | `mapping=$ref`, `role`, `from`, `to` | Dicționar explicit de conversie a valorilor pentru un câmp mapat. |
| `kb.pattern` | `concept` și câmpurile conceptului | Selector pentru o verificare; folosește scalari și variabile, nu referințe la alte fire. |
| `knowledge.check` | `name`, `pattern=$ref`, `min`; opțional `max` | Limite asupra numărului de potriviri stocate. Fiecare pachet are cel puțin una. |

Câmpurile structurale sunt închise: un câmp necunoscut produce eroare. Câmpurile deschise ale `kb.pattern` sunt apoi verificate față de `fact.spec` și `fact.slot` din catalog. Referințele trebuie să indice tipul corect de fir. Nu se acceptă `../`, căi absolute sau legături simbolice care conduc în afara directorului pachetului.

## O mapare efectivă

Acesta este un fragment din [manifestul complet](../../examples/knowledge-authoring/manifest.sop); toate referințele fragmentului sunt definite aici:

```sop
@equipment_mapping knowledge.mapping concept="equipment"
@equipment_condition knowledge.field mapping=$equipment_mapping column="State" role="condition" datatype="string"
@condition_needed knowledge.value mapping=$equipment_mapping role="condition" from="NEEDS_SERVICE" to="service-needed"
@condition_ready knowledge.value mapping=$equipment_mapping role="condition" from="READY" to="ready"
```

Fragmentul explică un singur câmp; mappingul executabil complet mai declară `equipmentId` și `modelId`, obligatorii în schema domeniului. Pentru acest câmp, orice valoare în afara celor două intrări declarate este respinsă. Nu se păstrează accidental `BROKEN` ca o a treia valoare canonică și nu se ghicește că înseamnă `service-needed`.

`trim` este implicit `false`. Conversiile numerice nu interpretează separatorul zecimal local sau unități scrise în celulă. CSV acceptă câmpuri între ghilimele, delimitatori în câmpuri și ghilimele dublate. Antetele duplicate, rândurile cu alt număr de coloane, tipurile greșite și câmpurile obligatorii nemapate sunt erori. După conversie se aplică și tipurile mai restrictive din catalog, de exemplu intervalele pentru `ServiceMinutes` și `EuroCents`.

## Fapte SOP și proveniență

```sop
@budget_a kb.fact concept="service-budget" equipmentId="pump-17" maxCents=15000
@budget_a_evidence kb.evidence fact=$budget_a observedAt=1796803200000 source="budget-office"
```

`kb.evidence` se referă la faptul din același fișier. Sursa trebuie să corespundă sursei declarate pentru dataset. Pentru un fapt fără `kb.evidence`, se utilizează sursa datasetului și, dacă există, `knowledge.dataset.observedAt`; altfel timpul rămâne necunoscut. O declarație de sursă nu reprezintă o verificare criptografică a originii. Pachetul nu are dreptul să importe concluzii cu `mode="derived"`.

## Verificări de conținut

```sop
@asset_check kb.pattern concept="equipment" equipmentId="pump-17" condition="service-needed"
@asset_exists knowledge.check name="canonical-asset" pattern=$asset_check min=1 max=1
```

Această verificare cere exact un fapt stocat care se potrivește. Un `min=1` fără `max` poate trece după găsirea unui martor, fără epuizarea sursei. Un maxim sau un rezultat de absență trebuie justificat prin acoperirea selectorului în snapshotul verificat. Dacă bugetul de examinare ori de pagini este epuizat înaintea deciziei, rezultatul este `inconclusive`, nu o dovadă că limitele sunt respectate. Verificările aceluiași apel folosesc același snapshot; o schimbare concurentă invalidează verificarea.

Aceste verificări privesc fapte stocate. Nu rulează `rule.when`, nu apelează tooluri și nu demonstrează că taskul utilizatorului este rezolvabil. Pentru aceasta se adaugă teste de acceptare cu `runAgent`.

## Limite și atomicitate

Limitele implicite sunt 10.000 de fapte, 16 MiB de text pentru pachet, 100 de dataseturi, 100 de verificări și 1.000 de coloane CSV. Gazda poate furniza limite explicite prin API. Loaderul nu citește întregul corpus de miliarde de fire într-un singur obiect; un corpus se împarte în loturi, conform [procedurii pentru volume mari](sources.md).

Importul unui pachet este atomic. O succesiune de pachete nu constituie automat o tranzacție comună. Nu există ștergere implicită a faptelor care lipsesc dintr-un export nou. Nu există nici rezolvarea automată a unui conflict între două surse diferite.

## Rapoarte SOP și API

Rapoartele folosesc `knowledge.report`, `knowledge.count`, `knowledge.decision`, `knowledge.notice` și `knowledge.check-result`. `knowledge.decision.index` indică intrarea normalizată, iar `identity` identifică cheia canonică. Snapshotul leagă evaluarea de starea depozitului; digestul leagă evaluarea de manifest, catalog și conținutul dataseturilor.

API-ul Node oferă `loadKnowledgePackage`, `previewKnowledgePackage`, `importKnowledgePackage` și `checkKnowledgePackage`. Importul cere `expectedSnapshot` și `expectedDigest`. API-ul portabil oferă `prepareKnowledgePackage`, cu textele manifestului, catalogului și dataseturilor. Rezultatul conține intrările normalizate, catalogul compilat și observațiile statice despre utilizare. Digestul SHA-256 este produs de loaderul Node; importul portabil într-un alt backend cere responsabilități echivalente în gazdă.

CLI-ul întoarce codul 0 la succes, 2 când o previzualizare sau verificare întoarce `ok=false`, respectiv 1 la eroare de validare ori import. Raportul SOP precizează cauza. Aceste coduri nu exprimă separat toate clasele semantice; folosește câmpurile raportului pentru decizia ulterioară.
