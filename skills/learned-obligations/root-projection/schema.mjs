const shape=fields=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([key,type])=>
    [key,{type:type.replace(/\?$/u,''),required:!type.endsWith('?')}]))});
export const atomicSchemas={
    'atomic.pattern':shape({wire_type:'string',effect:'string'}),
    'atomic.slot':shape({owner:'ref',role:'string',kind:'string',literal:'string?',port:'string?'}),
};
export const schemas={...atomicSchemas,
    'fragment-root.case':shape({seed:'number',variant:'number',original:'string',catalog_digest:'string',world_digest:'string'}),
    'fragment-root.outcome':shape({case_id:'string',arm:'string',arm_position:'number',verdict:'string',
        native_status:'string',expected:'number',value:'string',compile_us:'number',runtime_us:'number',
        calls:'number',cost:'number',expansions:'number',max_invocation:'number',pending:'string',applications:'string',
        consumed_roles:'number',terminal:'string',goal_proof:'string',chosen_proofs:'string',observations:'string'})
};
export function schemaSop(module){
    const definitions=Object.entries(schemas).filter(([name])=>name.startsWith(module+'.'));
    return ['@'+module+' core.module name='+module+' version=1'+
        definitions.map(([name])=>' exports='+name.split('.')[1]).join(''),
        ...definitions.flatMap(([name,{fields}])=>[
            '@'+name+' core.type of='+name+' closed=true',
            ...Object.entries(fields).map(([key,{type,required}])=>'@'+name+'.'+key+' core.slot of='+name+
                ' key='+key+' kind='+(type==='number'?'integer':type)+(type==='ref'?' type=atomic.pattern':'')+
                (required?' present=true':''))
        ])
    ].join('\n')+'\n';
}
