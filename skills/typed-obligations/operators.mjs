import {stableKey} from '../../lib/terms.mjs';
import {comparisons,isIsoDay} from './projection.mjs';
import {collection,constraints,effect,need,obligationIdentifier,obligationTool,observation,obstructionEffect,partial,qualified,recorded,request,select,schemas} from './contracts.mjs';

const keys=Object.keys;
const named=value=>typeof value==='string'&&value.trim().length>0&&value.length<=240;
const distinct=items=>Array.isArray(items)&&items.length<=256&&items.every(obligationIdentifier)&&new Set(items).size===items.length;
const subset=(items,values)=>distinct(values)&&values.every(value=>items.includes(value));
const auditRows=(items,rows)=>distinct(items)&&Array.isArray(rows)&&rows.length<=items.length&&
    rows.every(row=>row&&items.includes(row.entity))&&new Set(rows.map(row=>row.entity)).size===rows.length;

export function classSets(items,rows){
    if(!auditRows(items,rows)||rows.some(row=>!['member','excluded','unknown'].includes(row.membership)||
        row.membership!=='unknown'&&!named(row.evidence)))return null;
    const members=new Map(rows.map(row=>[row.entity,row.membership]));
    return {classMembers:items.filter(entity=>members.get(entity)==='member'),
        classUnknown:items.filter(entity=>!members.has(entity)||members.get(entity)==='unknown')};
}

function compare(date,bound,comparison){
    switch(comparison){
        case 'after':return date>bound;
        case 'since':return date>=bound;
        case 'before':return date<bound;
        case 'until':return date<=bound;
    }
}
const exact=row=>row?.precision==='day'&&isIsoDay(row.value)&&named(row.evidence);
export function temporalSets(items,rows,comparison,bound){
    if(!auditRows(items,rows)||!comparisons.has(comparison)||!isIsoDay(bound))return null;
    const dates=new Map(rows.map(row=>[row.entity,row]));
    return {timeMembers:items.filter(entity=>exact(dates.get(entity))&&compare(dates.get(entity).value,bound,comparison)),
        timeUnknown:items.filter(entity=>!exact(dates.get(entity)))};
}
function partition(items,yes,unknown){
    return subset(items,yes)&&subset(items,unknown)&&!yes.some(entity=>unknown.includes(entity));
}
export function qualify({items,classMembers,classUnknown,timeMembers,timeUnknown}){
    if(!distinct(items)||!partition(items,classMembers,classUnknown)||!partition(items,timeMembers,timeUnknown))return null;
    const classes=new Set(classMembers),times=new Set(timeMembers),unknownClass=new Set(classUnknown),unknownTime=new Set(timeUnknown);
    const qualified=[],pending=[];
    for(const entity of items){
        if(classes.has(entity)&&times.has(entity))qualified.push(entity);
        else if((classes.has(entity)||unknownClass.has(entity))&&(times.has(entity)||unknownTime.has(entity)))pending.push(entity);
    }
    return {qualified,pending};
}
export function findExtremum({items,qualified,pending,dates,order}){
    if(!distinct(items)||!partition(items,qualified,pending)||!auditRows(items,dates)||!['min','max'].includes(order))return null;
    const byEntity=new Map(dates.map(row=>[row.entity,row])),unknown=new Set(pending),winners=[];
    let bestDate='';
    for(const entity of qualified){
        const row=byEntity.get(entity);
        if(!exact(row)){unknown.add(entity);continue;}
        if(!bestDate||(order==='min'?row.value<bestDate:row.value>bestDate)){bestDate=row.value;winners.length=0;}
        if(row.value===bestDate)winners.push(entity);
    }
    return {winners:winners.sort(),bestDate,unknown:[...unknown].sort(),decidable:unknown.size===0};
}

const outputField=(concept,input,output)=>effect(concept,{parameters:input,outputs:output});
const pure=(name,description,inputs,outputs,needs,concept,run)=>obligationTool({
    name:'reason.qo-'+name,kind:'pure',description,inputs,outputs,needs,
    effects:[outputField(concept,keys(schemas[concept]).filter(key=>!outputs.includes(key)),outputs),obstructionEffect],
    run(args){
        const computed=run(args);
        return computed?observation(concept,args,computed):partial(args,name,'incomplete-or-inconsistent-evidence',
            'The scoped evidence is incomplete or inconsistent for '+name.replaceAll('-',' ')+'.');
    }
});
const classInput={...collection,classKey:'string',decisions:'QOClassDecisions'};
const timeInput={...collection,dateField:'string',comparison:'string',bound:'string',dates:'QODates'};
const joinInput={...collection,...constraints,classMembers:'QOEntities',classUnknown:'QOEntities',
    timeMembers:'QOEntities',timeUnknown:'QOEntities',dates:'QODates'};
const extremumInput={...qualified,order:'string'};
const witness={winners:'QOEntities',bestDate:'string',unknown:'QOEntities',decidable:'boolean'};
const closing={...request,anchor:'string',items:'QOEntities',qualified:'QOEntities',pending:'QOEntities',
    dates:'QODates',...witness};
const verifiedOutputs={selected:'QOEntities',selectedDate:'string',empty:'boolean'};
const closure=obligationTool({
    name:'reason.qo-verify-scope',kind:'pure',description:'Verify the complete scoped temporal extremum.',
    inputs:closing,outputs:verifiedOutputs,needs:[
        need('qo-identity',['source','revision','label','anchor']),
        need('qo-enumerated-set',keys(collection),{enumerationComplete:true}),
        need('qo-scope',keys(schemas['qo-scope']).filter(key=>key!=='scopeVerified'),{scopeVerified:true}),need('qo-qualified-set',keys(qualified)),
        need('qo-recorded-extremum',keys(schemas['qo-recorded-extremum']))
    ],effects:[
        {...effect('qo-verified-extremum',{parameters:[...keys(request),'anchor'],outputs:['empty']}),
            outputs:{winners:'selected',bestDate:'selectedDate',empty:'empty'}},
        obstructionEffect
    ],
    run(args){
        const witnessValue=findExtremum(args);
        if(!witnessValue?.decidable||
            stableKey(witnessValue)!==stableKey(select(args,witness)))
            return partial(args,'verify-scope','unverified-or-incomplete-scope','The source did not establish a complete decidable collection.');
        const final={winners:witnessValue.winners,bestDate:witnessValue.bestDate,empty:!witnessValue.winners.length};
        return observation('qo-verified-extremum',args,final);
    }
});

export const operators=[
    pure('filter-class','Partition collection members by observed class evidence.',
        classInput,['classMembers','classUnknown'],[need('qo-class-evidence',keys(classInput))],'qo-class-set',
        args=>classSets(args.items,args.decisions)),
    pure('filter-time','Partition collection members by exact calendar dates.',
        timeInput,['timeMembers','timeUnknown'],[need('qo-date-evidence',keys(schemas['qo-date-evidence']))],'qo-temporal-set',
        args=>temporalSets(args.items,args.dates,args.comparison,args.bound)),
    pure('intersect','Join class and time partitions on the same scoped collection.',
        joinInput,['qualified','pending'],[need('qo-class-set',keys(schemas['qo-class-set'])),
            need('qo-temporal-set',keys(schemas['qo-temporal-set']))],'qo-qualified-set',qualify),
    pure('record-extremum','Compute the recorded temporal extremum including ties and uncertainty.',
        extremumInput,keys(witness),[need('qo-qualified-set',keys(qualified))],'qo-recorded-extremum',findExtremum),
    closure
];
