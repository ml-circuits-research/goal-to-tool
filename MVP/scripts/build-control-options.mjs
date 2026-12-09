import {writeFile} from 'node:fs/promises';
import {controlDefinitions,controlSchemas} from '../src/controls.mjs';
import {schemasText} from '../src/contracts.mjs';
import {serializeCircuit,validateWires} from '../src/sop.mjs';
const rows=[];
for(const option of controlDefinitions){
 const id='control_'+option.concept+'_'+option.property.replaceAll('-','_'),reference={$ref:id};
 rows.push({id:reference,type:'control.option',concept:option.concept,property:option.property,kind:option.kind,scope:option.topicRequired?'tool':option.scoped?'concept-or-query':'global',...(option.default!==null?{default:option.default}:{}),...(option.minimum!==undefined?{minimum:option.minimum}:{})});
 for(const [index,value]of (option.values??[]).entries())rows.push({id:{$ref:id+'_choice_'+(index+1)},type:'control.choice',option:reference,value});
 if(option.kind==='duration')for(const [name,factor]of Object.entries({millisecond:1,second:1000,minute:60000,hour:3600000,day:86400000}))rows.push({id:{$ref:id+'_unit_'+name},type:'control.unit',option:reference,name,factor});
}
const errors=validateWires(rows,controlSchemas);if(errors.length)throw Error(errors.join('; '));
await writeFile(new URL('../schemas/controls.sop',import.meta.url),'# Operational control registry schema 3.0.0\n'+schemasText(controlSchemas,'controls_schema_'));
await writeFile(new URL('../catalog/control-options.sop',import.meta.url),'# Exact options interpreted from semantic-goal.preference. An omitted default means no additional constraint.\n'+serializeCircuit(rows));
console.log('Generated '+controlDefinitions.length+' operational controls and their SOP schema.');
