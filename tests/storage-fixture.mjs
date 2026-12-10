export const storageCatalog=`
@datum fact.spec concept="datum" mode="state"
@datum_id fact.slot fact=$datum role="theme" datatype="string" required=true
@datum_group fact.slot fact=$datum role="property" datatype="string" required=true
@datum_value fact.slot fact=$datum role="quantity" datatype="integer" required=true
@datum_key fact.key fact=$datum role="theme" order=1
@high fact.spec concept="high" mode="derived"
@high_id fact.slot fact=$high role="theme" datatype="string" required=true
@high_key fact.key fact=$high role="theme" order=1
@report fact.spec concept="report" mode="derived"
@report_id fact.slot fact=$report role="theme" datatype="string" required=true
@report_key fact.key fact=$report role="theme" order=1
@qualify rule.spec name="qualify"
@data_pattern sg.pattern concept="datum" theme=?id quantity=?value
@high_pattern sg.pattern concept="high" theme=?id
@data_when rule.when rule=$qualify order=1 pattern=$data_pattern
@data_threshold rule.guard rule=$qualify order=1 operator="ge" left=?value right=10
@data_then rule.then rule=$qualify pattern=$high_pattern
@report_rule rule.spec name="report"
@report_pattern sg.pattern concept="report" theme=?id
@report_when rule.when rule=$report_rule order=1 pattern=$high_pattern
@report_then rule.then rule=$report_rule pattern=$report_pattern
`;
export const datum=(theme,quantity=1,property='group-a')=>({concept:'datum',theme,property,quantity});
