import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {sourceRecordFacts} from './facts.mjs';

const concept='answer.focused-source-field';
const tool='knowledge.read-focused-source-field';
const reference=id=>({$ref:id});
const variable=name=>({$var:name});

export const focusedCatalogTool={
    name:tool,kind:'read',family:'knowledge',nativeParameters:true,
    description:'Read a declared field from the exact verified source record held in the current public catalog focus.',
    observedFacts:sourceRecordFacts,
    inputFields:['source','revision','record','name','profile'].map(name=>field(name,'string')),
    async run(input,{catalogFacts,parameters,signal}={}) {
        return await catalogFacts?.readFocused(input,parameters?.field,{signal})??
            result({reason:'unavailable-focused-field'},'That source record does not establish the requested field.',
                {status:'not-found',epistemic:'summary'});
    }
};

export function focusedCatalogRequest({name,attribute,profile}) {
    const writer=createValueWriter('focused');
    return emitSemantic([
        {id:reference('task'),type:'semantic-goal.task',concept,agent:'assistant',theme:reference('focus'),
            property:writer.lower('property',attribute)},
        {id:reference('focus'),type:'semantic-goal.query',concept:'source-focus',topic:writer.lower('topic',name),
            ...(profile&&{property:writer.lower('property',profile)})},
        ...writer.wires
    ]);
}

export function declareFocusedCatalog(compiled) {
    const rows=parseSop(compiled.catalogText).wires;
    const info=rows.find(row=>row.type==='tool.spec'&&row.name===tool);
    const outcome=rows.find(row=>row.type==='tool.outcome'&&row.tool.$ref===info?.id.$ref&&row.name==='ok');
    if(!outcome)throw Error('Missing source focus tool contract');
    const add=(id,type,values)=>rows.push({id:reference('source_focus_'+id),type,...values});
    const ref=id=>reference('source_focus_'+id);
    add('binding','query.binding',{concept:'source-focus',role:'selector'});
    add('name','query.role',{concept:'source-focus',semantic:'topic',field:'name'});
    add('profile','query.role',{concept:'source-focus',semantic:'property',field:'profile'});
    add('field','tool.param',{tool:info.id,name:'field',variable:variable('field'),datatype:'string',required:true});
    add('read','kb.pattern',{concept:'source-field',selector:variable('input'),field:variable('field')});
    add('provide','tool.provide',{tool:info.id,pattern:ref('read')});
    add('observe','tool.observe',{outcome:outcome.id,pattern:ref('read'),required:true});
    add('intent','goal.intent',{concept,description:'Read a field of the confirmed public source record.'});
    add('target','kb.pattern',{concept:'source-field',selector:variable('theme'),field:variable('property')});
    add('want','goal.want',{intent:ref('intent'),pattern:ref('target'),order:1});
    return {...compiled,catalogText:serializeCircuit(rows)};
}
