import {result} from '../../tools/default/reasoning-common.mjs';
import {collection,effect,fact,identity,need,obligationIdentifier,obligationTool,observation,obstructionEffect,partial,scope} from './contracts.mjs';

const miss=()=>result({},'The selected source did not establish the requested observation.',
    {status:'not-found',epistemic:'summary'});
const named=value=>typeof value==='string'&&Boolean(value.trim())&&value.length<=240;
const itemsOK=items=>Array.isArray(items)&&items.length<=256&&items.every(obligationIdentifier)&&new Set(items).size===items.length;
const sourceKeys=['source','revision'];
const evidenceOf=read=>Array.isArray(read?.evidence)?read.evidence:[];
function memberRows(items,rows){
    return Array.isArray(rows)&&rows.length<=items.length&&rows.every(row=>row&&items.includes(row.entity))&&
        new Set(rows.map(row=>row.entity)).size===rows.length;
}
const stringRow=(row,fields)=>row&&Object.keys(row).length===fields.length&&fields.every(key=>typeof row[key]==='string');

/** Source methods receive independent, scoped ports and never the original task or expected result. */
export function createObligationSource({name,source,revision,resolve,enumerate,classes,dates,cost=1,capabilities}){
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
    const catalogFacts=[{concept:'qo-source-capability',source,revision,snapshot}];
    const declarations=[],guard={};
    if(capabilities){
        const {profile,relations,classes,dates}=capabilities;
        const advertise=(operation,concept,fields,rows)=>{
            guard[operation]=need(concept,[...sourceKeys,...fields],{profile});
            declarations.push(effect(concept,{outcomes:[],provide:false}));
            catalogFacts.push(...rows.map(row=>({concept,source,revision,profile,...row})));
        };
        advertise('enumerate','qo-relation-capability',['relation','orientation'],relations);
        advertise('classes','qo-class-capability',['classKey'],classes);
        advertise('dates','qo-date-capability',['dateField'],dates);
    }
    const definition=(operation,description,inputs,outputs,needs,effects,run,extra)=>obligationTool({
        name:name+'.'+operation,kind:'read',cost,description,inputs,outputs,needs:[scopeNeed,...(guard[operation]?[guard[operation]]:[]),...needs],effects,run:checked(run),...extra
    });
    const classInput={...collection,classKey:'string'};
    const dateInput={...collection,dateField:'string'};
    const identityTool=definition('identify','Resolve one explicit label in the pinned source.',identity,['anchor'],
        [],
        [effect('qo-identity',{parameters:Object.keys(identity),outputs:['anchor']}),installed,...declarations,
            effect('qo-identity-ambiguity',{parameters:Object.keys(identity),outcomes:['partial'],provide:false})],
        async(args,context)=>{
            const read=await resolve(args,context);
            if(read?.status==='ambiguous'&&itemsOK(read.candidates)&&typeof read.truncated==='boolean'&&
                (read.candidates.length>1||read.truncated)){
                const value={candidates:read.candidates,truncated:read.truncated};
                return result({...value,...(read.sourceObservation!==undefined&&{sourceObservation:read.sourceObservation})},
                    'The source has competing identities for this label.',{status:'partial',epistemic:'candidate',
                        evidence:evidenceOf(read),facts:[fact('qo-identity-ambiguity',args,value)]});
            }
            if(!read||read.status!=='ok'||!obligationIdentifier(read.anchor))return miss();
            return observation('qo-identity',args,{anchor:read.anchor},'observed',evidenceOf(read));
        },{catalogFacts});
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
            const sourceObservation=read.sourceObservation===undefined?{}:{sourceObservation:read.sourceObservation};
            const observed=[fact('qo-enumerated-set',args,values),fact('qo-scope',args,values)];
            if(!values.enumerationComplete||!values.scopeVerified){
                const stopped=partial(args,'enumerate','incomplete-source-scope','The source returned recorded members with unresolved scope.',observed);
                return {...stopped,value:{...stopped.value,...sourceObservation},evidence:evidenceOf(read)};
            }
            return result({...values,...sourceObservation},'The source established the bounded relation scope and complete enumeration.',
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
                const accepted=observation(concept,args,{[port]:read.rows},'observed',evidenceOf(read));
                if(read.sourceObservation===undefined)return accepted;
                return {...accepted,value:{...accepted.value,sourceObservation:read.sourceObservation}};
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
