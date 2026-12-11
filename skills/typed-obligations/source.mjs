import {result} from '../../tools/default/reasoning-common.mjs';
import {collection,effect,fact,identity,need,obligationTool,observation,obstructionEffect,partial,scope} from './contracts.mjs';

const miss=()=>result({},'The selected source did not establish the requested observation.',
    {status:'not-found',epistemic:'summary'});
const named=value=>typeof value==='string'&&Boolean(value.trim())&&value.length<=240;
const itemsOK=items=>Array.isArray(items)&&items.length<=256&&items.every(named)&&new Set(items).size===items.length;
const sourceKeys=['source','revision'];
const evidenceOf=read=>Array.isArray(read?.evidence)?read.evidence:[];
function memberRows(items,rows){
    return Array.isArray(rows)&&rows.length<=items.length&&rows.every(row=>row&&items.includes(row.entity))&&
        new Set(rows.map(row=>row.entity)).size===rows.length;
}
const stringRow=(row,fields)=>row&&Object.keys(row).length===fields.length&&fields.every(key=>typeof row[key]==='string');

/** Source methods receive independent, scoped ports and never the original task or expected result. */
export function createObligationSource({name,source,revision,resolve,enumerate,classes,dates,cost=1}){
    if(![name,source,revision].every(named)||![resolve,enumerate,classes,dates].every(method=>typeof method==='function'))
        throw Error('A typed obligation source needs pinned read-only capabilities');
    const owns=args=>args.source===source&&args.revision===revision;
    const checked=(handler)=>async(args,context)=>{
        if(!owns(args))return miss();
        context.signal?.throwIfAborted();
        const outcome=await handler(args,context);
        context.signal?.throwIfAborted();
        return outcome;
    };
    const snapshot=JSON.stringify([source,revision]);
    const scopeNeed=need('qo-source-capability',sourceKeys,{snapshot});
    const installed=effect('qo-source-capability',{outcomes:[],provide:false});
    const definition=(operation,description,inputs,outputs,needs,effects,run,extra)=>obligationTool({
        name:name+'.'+operation,kind:'read',cost,description,inputs,outputs,needs:[scopeNeed,...needs],effects,run:checked(run),...extra
    });
    const classInput={...collection,classKey:'string'};
    const dateInput={...collection,dateField:'string'};
    const identityTool=definition('identify','Resolve one explicit label in the pinned source.',identity,['anchor'],
        [],
        [effect('qo-identity',{parameters:Object.keys(identity),outputs:['anchor']}),installed],
        async(args,context)=>{
            const read=await resolve(args,context);
            if(!read||read.status!=='ok'||!named(read.anchor))return miss();
            return observation('qo-identity',args,{anchor:read.anchor},'observed',evidenceOf(read));
        },{catalogFacts:[{concept:'qo-source-capability',source,revision,snapshot}]});
    const enumeration=definition('enumerate','Enumerate the scoped relation at the pinned source revision.',scope,
        ['items','enumerationComplete','scopeVerified'],[],[
            effect('qo-enumerated-set',{parameters:Object.keys(scope),outputs:['items','enumerationComplete'],outcomes:['ok','partial']}),
            effect('qo-scope',{parameters:Object.keys(scope),outputs:['scopeVerified'],outcomes:['ok','partial']}),
            obstructionEffect
        ],
        async(args,context)=>{
            const read=await enumerate(args,context);
            if(!read||!itemsOK(read.items)||typeof read.enumerationComplete!=='boolean'||typeof read.scopeVerified!=='boolean')
                return miss();
            const values={items:read.items,enumerationComplete:read.enumerationComplete,scopeVerified:read.scopeVerified};
            const observed=[fact('qo-enumerated-set',args,values),fact('qo-scope',args,values)];
            if(!values.enumerationComplete||!values.scopeVerified){
                const stopped=partial(args,'enumerate','incomplete-source-scope','The source returned recorded members with unresolved scope.',observed);
                return {...stopped,evidence:evidenceOf(read)};
            }
            return result(values,'The source established the bounded relation scope and complete enumeration.',
                {epistemic:'observed',facts:observed,evidence:evidenceOf(read)});
        });
    function details(operation,description,inputs,concept,port,load,validate){
        return definition(operation,description,inputs,[port],[need('qo-enumerated-set',Object.keys(collection))],
            [effect(concept,{parameters:Object.keys(inputs),outputs:[port]}),obstructionEffect],
            async(args,context)=>{
                const read=await load(args,context);
                if(!read)return miss();
                if(!memberRows(args.items,read.rows)||!read.rows.every(validate))
                    return partial(args,operation,'malformed-source-observation','The source returned duplicate, foreign or malformed rows.');
                return observation(concept,args,{[port]:read.rows},'observed',evidenceOf(read));
            });
    }
    return [identityTool,enumeration,
        details('classes','Read declared class evidence for the given collection.',classInput,
            'qo-class-evidence','decisions',classes,row=>stringRow(row,['entity','membership','evidence'])&&
                ['member','excluded','unknown'].includes(row.membership)),
        details('dates','Read recorded dates for the given collection and date dimension.',dateInput,
            'qo-date-evidence','dates',dates,row=>stringRow(row,['entity','value','precision','evidence'])&&
                ['day','year','unknown'].includes(row.precision))
    ];
}
