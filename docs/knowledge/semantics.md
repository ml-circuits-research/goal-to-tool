# Cum devine cunoașterea utilă planificării

Motorul nu citește descrieri pentru a ghici un plan. El caută o condiție finală declarată, urmărește producătorii ei și leagă variabilele din fapte, reguli și observații. Acest document urmărește legăturile din [catalogul executabil de mentenanță](../../examples/knowledge-authoring/catalog.sop).

## 1. Faptul, cheia și sursa au responsabilități diferite

```sop
@equipment fact.spec concept="equipment" mode="state"
@equipment_id fact.slot fact=$equipment role="equipmentId" datatype="string" required=true
@equipment_model fact.slot fact=$equipment role="modelId" datatype="string" required=true
@equipment_condition fact.slot fact=$equipment role="condition" datatype="MaintenanceCondition" required=true
@equipment_key fact.key fact=$equipment role="equipmentId" order=1
```

Acesta este fragmentul de schemă; tipul `MaintenanceCondition`, definit în catalog, admite `service-needed` și `ready`. Faptul canonic este:

```sop
@pump kb.fact concept="equipment" equipmentId="pump-17" modelId="P-100" condition="service-needed"
@evidence kb.evidence fact=$pump observedAt=1796803200000 source="asset-registry"
```

`equipmentId` identifică resursa. `modelId` este o relație către modelul pentru care există o procedură; nu identifică aceeași entitate. `source` indică de unde vine afirmația și nu schimbă identitatea echipamentului. Două surse cu același `equipmentId` pot intra în conflict; nu devin două stări independente doar pentru că vin din surse diferite.

La import, `PUMP-A` este echivalat explicit cu `pump-17`. Această conversie se efectuează înaintea stocării. Toolurile nu trebuie să cunoască variantele locale ale ID-ului. Semantica echivalării rămâne responsabilitatea autorului mapării, iar testele trebuie să includă coliziuni și identificatori asemănători care reprezintă obiecte diferite.

## 2. O regulă declară o relație verificabilă

În acest domeniu, un echipament este eligibil pentru calcularea devizului dacă are nevoie de mentenanță și există o procedură pentru modelul lui:

```sop
@eligibility_rule rule.spec name="needs-service-with-known-procedure"
@equipment_needs_service kb.pattern concept="equipment" equipmentId=?equipment modelId=?model condition="service-needed"
@known_procedure kb.pattern concept="procedure" modelId=?model
@eligible_result kb.pattern concept="service-eligible" equipmentId=?equipment modelId=?model
@eligible_when_equipment rule.when rule=$eligibility_rule order=1 pattern=$equipment_needs_service
@eligible_when_procedure rule.when rule=$eligibility_rule order=2 pattern=$known_procedure
@eligible_then rule.then rule=$eligibility_rule pattern=$eligible_result
```

Schemele celor trei concepte se află în catalog; `service-eligible` are `mode="derived"`. Pentru echipamentul de mai sus, prima premisă leagă `?equipment="pump-17"` și `?model="P-100"`. A doua premisă devine un query precis pentru procedura lui `P-100`. Faptul registrului și cel al catalogului de proceduri provin din surse distincte, însă folosesc aceeași valoare canonică pentru `modelId`.

Această regulă nu autorizează o reparație și nu demonstrează că echipamentul este sigur. Ea definește eligibilitatea limitată a exemplului. Dacă regula este prea slabă pentru domeniul real, se completează cu premisele relevante; nu se presupun condiții suplimentare din `description`.

Concluzia păstrează suportul premiselor. O stare nouă care retrage `service-needed` invalidează justificarea. Importarea directă a unui `service-eligible` ar pierde această relație; pipeline-ul de pachete respinge importarea conceptelor declarate `derived`.

## 3. Scopul spune ce trebuie să existe

```sop
@quote_intent goal.intent concept="quote-service"
@quote_wanted kb.pattern concept="quote-report" equipmentId=?theme
@quote_goal goal.want intent=$quote_intent order=1 pattern=$quote_wanted
```

Pentru taskul cu `theme="pump-17"`, condiția devine existența unui `quote-report` pentru acel ID. Nu este scrisă o listă de trei apeluri în cerere. Legarea `?theme` este declarată prin sensul taskului.

Un query folosește rolurile semantic-goal și mapările explicite către câmpuri nominale:

```sop
@equipment_id_projection query.role concept="equipment" semantic="theme" field="equipmentId"
@equipment_condition_projection query.role concept="equipment" semantic="property" field="condition"
```

În [cererea de stare](../../examples/knowledge-authoring/requests/01-known-condition.sop), `theme="pump-17"` restrânge echipamentul, iar `query.binding concept="equipment" role="condition"` declară câmpul returnat când nu apare un rol `asked` explicit. Slotul upstream `property` acceptă șiruri și referințe, nu atomul `asked`; `property="asked"` ar fi o valoare literală, nu un necunoscut. Rezoluția query-ului leagă valoarea canonică și o transmite toolului de redare a răspunsului.

## 4. Contractele leagă scopul de calcule

| Tool | Date confirmate cerute | Fapt produs |
|---|---|---|
| `service.calculate` | Eligibilitate; minutele și tariful procedurii modelului | `service-estimate` cu `cents`. |
| `budget.compare` | Deviz și plafonul aferent aceluiași echipament | `service-decision` cu `withinBudget`. |
| `quote.render` | Deviz și decizie pentru același echipament | `quote-report` cu valori și text controlat. |

`quote.render` poate produce condiția cerută de scop. Premisele lui cer devizul și decizia. Decizia are nevoie de deviz și buget. Devizul are nevoie de eligibilitate și procedură. Regresia descoperă această dependență prin `tool.provide` și `tool.need`; analiza de retrieval urmărește aceleași legături pentru a cere numai faptele necesare.

Unificarea păstrează aceeași variabilă `?equipment` între premise. Nu este suficient să existe un deviz oarecare și un buget oarecare. Ele trebuie să privească exact echipamentul pentru care se construiește răspunsul.

Calculul `ceil(minutes × rateCentsPerHour / 60)` se execută în adaptor. Motorul de reguli nu inventează în prealabil valoarea de 12.000. Contractul declară un port de ieșire `cents`, care devine cunoscut după observație. Compunerea funcționează la fel când acel adaptor conține un algoritm mult mai complex, dacă îi declarăm corect condițiile și rezultatele.

## 5. Circuitul de apel păstrează necunoscutele

[Primul plan generat](../../runs/knowledge-authoring/03-composed-quote/plan-1.sop) conține trei apeluri. Numai calculul este `selected=true`. Argumentul `cents` al comparației referă portul de ieșire al calculului, nu un număr presupus. După ce observația confirmă suma, executivul replanifică și produce un apel cu argumente complet determinate.

Observația efectivă a calculului este:

```sop
@observation kb.observation operation="knowledge_03-composed-quote_operation_1" tool="service.calculate" outcome="ok"
@fact_1 kb.fact concept="service-estimate" equipmentId="pump-17" cents=12000 polarity="positive"
```

Contractul verifică operația, toolul, identitatea echipamentului, tipul și prezența rezultatului promis. Compunerea planului nu demonstrează singură că suma este corectă; [testul de domeniu](../../tests/v5-knowledge-demo.test.mjs) o verifică independent față de datele de intrare. Pentru un solver extern complex, un verificator separat poate produce dovada cerută înaintea continuării.

## 6. Ce poate exprima cunoașterea executabilă actuală

Regulile au premise pozitive potrivite pe fapte, o concluzie și gărzi suportate de motor. Variabilele concluziei și ale gărzilor provin din premise. Negația explicită poate apărea ca fapt cu `polarity="negative"`; lipsa unui fapt nu devine negație. În acest sens, fragmentul este de tip Horn cu variabile restricționate la premise, fără generarea unor entități noi din concluzie.

Comparațiile și apartenența la liste pot restrânge o regulă. Calculele generale, optimizarea, agregările și construirea unor obiecte noi se expun ca tooluri. Un câmp `description` nu extinde aceste mecanisme. Dacă o ontologie folosește o semantică mai puternică, se păstrează separat axiomele neacoperite ori se apelează un reasoner cu un contract explicit; nu se declară că au fost importate corect doar pentru că au devenit șiruri SOP.
