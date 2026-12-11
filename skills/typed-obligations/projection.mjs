import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {readCalendarComponents} from '../calendar-day/components.mjs';
import {calendarDay,calendarRoles,isIsoDay} from '../calendar-day/index.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';

export const intent='answer.typed-collection-extremum';
export const comparisons=new Set(['after','since','before','until']);
const participants=new Set(['agent','theme','recipient','beneficiary','topic','location','source','destination','instrument']);
const orderKeys=new Set(['most','least']);
const directions=new Set(['min','max']);
export const orientations=new Set(['forward','inverse']);
const ref=$ref=>({$ref});
const text=value=>typeof value==='string'&&value.length<=240&&value===value.trim()&&Boolean(value);
const vocabularyFields={
    'qo.frame':['predicate','anchor_role','answer_role','relation','orientation','date_field'],
    'qo.class':['term','class_key'],
    'qo.order':['key','term','direction'],
    'qo.temporal':['relation','comparison']
};
export function compileObligationVocabulary(sop){
    const {wires}=parseSop(sop);
    const frames=new Map(),classes=new Map(),orders=new Map(),temporal=new Map();
    for(const row of wires){
        const fields=vocabularyFields[row.type];
        if(!fields||Object.keys(row).length!==fields.length+2||!fields.every(key=>text(row[key])))
            throw Error('Invalid closed typed-obligation vocabulary wire');
        let store,key;
        if(row.type==='qo.frame'){
            if(!participants.has(row.anchor_role)||!participants.has(row.answer_role)||
                row.anchor_role===row.answer_role||!orientations.has(row.orientation))throw Error('Invalid typed-obligation relation frame');
            store=frames;key=row.predicate;
        }else if(row.type==='qo.class'){
            store=classes;key=row.term;
        }else if(row.type==='qo.order'){
            if(!orderKeys.has(row.key)||!directions.has(row.direction))throw Error('Invalid typed-obligation order');
            store=orders;key=row.key+' '+row.term;
        }else{
            if(!comparisons.has(row.relation)||!comparisons.has(row.comparison)||row.relation!==row.comparison)
                throw Error('Invalid typed-obligation time comparison');
            store=temporal;key=row.relation;
        }
        if(store.has(key))throw Error('Ambiguous typed-obligation vocabulary');
        store.set(key,row);
    }
    if(!frames.size||!classes.size||!orders.size||!temporal.size)throw Error('Incomplete typed-obligation vocabulary');
    return {frames,classes,orders,temporal};
}

export {isIsoDay};

export const requestRoles={source:'source',revision:'location',label:'topic',relation:'property',
    orientation:'manner',classKey:'theme',dateField:'instrument',comparison:'condition',bound:'time',order:'most'};
export function lowerObligation(obligation){
    const writer=createValueWriter('obligation');
    const calendar=typeof obligation.bound==='object'?obligation.bound:null;
    const bound=Object.fromEntries(Object.entries(requestRoles).map(([field,role])=>[
        role,field==='bound'&&calendar?ref('calendar'):writer.lower(role,obligation[field])
    ]));
    const requestText=emitSemantic([
        {id:ref('request'),type:'semantic-goal.task',concept:intent,agent:'assistant',recipient:ref('anchor'),given:ref('partial'),...bound},
        {id:ref('anchor'),type:'semantic-goal.query',concept:'qo-identity',source:bound.source,
            location:bound.location,topic:bound.topic},
        {id:ref('partial'),type:'semantic-goal.preference',concept:'planning',property:'partial-frontier',theme:'required'},
        ...(calendar?[{id:ref('calendar'),type:'semantic-goal.query',concept:calendarDay,
            ...Object.fromEntries(Object.entries(calendarRoles).map(([key,role])=>[role,calendar[key]]))}]:[]),
        ...writer.wires
    ]);
    if(!checkSemanticGoal(requestText).ok)throw Error('Typed obligation could not be represented by the native goal');
    return requestText;
}

// These are obligations over the original semantic roles. The request transform
// only uses the native location slot as an internal transport for source revision.
export function projectTypedObligation(sop,{vocabulary,source,revision,calendarMonths}={}){
    const checked=checkSemanticGoal(sop);
    const used=new Set(),diagnostics=[];
    let recognized=false;
    const account=()=>checked.wires.flatMap(wire=>wire.slots.map((slot,index)=>({
        wire:wire.id,index,role:slot.key,kind:slot.kind,value:slot.value,used:used.has(slot)
    })));
    const report=(obligation,requestText)=>{
        const slots=account();
        return {originalSemanticGoal:sop,recognized,consumed:slots.filter(row=>row.used),pending:slots.filter(row=>!row.used),
            diagnostics,...(obligation&&{obligation}),...(requestText&&{requestText})};
    };
    if(!checked.ok)return {originalSemanticGoal:sop,consumed:[],pending:[],diagnostics:['invalid-semantic-goal'],findings:checked.findings};
    const graph=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const get=(wire,role)=>{
        const matches=wire?.slots.filter(slot=>slot.key===role)??[];
        if(matches.length>1)diagnostics.push('ambiguous-'+role);
        return matches.length===1?matches[0]:undefined;
    };
    const lexical=slot=>slot?.kind==='string'&&text(slot.value)?slot.value:null;
    const mark=(slot,value)=>{if(slot&&value)used.add(slot);return value;};
    const link=(slot,types)=>{
        const node=slot?.kind==='ref'&&graph.get(slot.value.$ref);
        return node&&types.includes(node.type)?mark(slot,node):null;
    };
    const root=graph.get(checked.root);
    if(root?.type!=='semantic-goal.query')return {...report(),diagnostics:['unsupported-root']};
    const head=get(root,'concept'),classKey=mark(head,vocabulary?.classes.get(lexical(head))?.class_key);
    const ordering=root.slots.filter(slot=>orderKeys.has(slot.key));
    const orderSlot=ordering.length===1?ordering[0]:undefined;
    const order=mark(orderSlot,orderSlot&&vocabulary?.orders.get(orderSlot.key+' '+lexical(orderSlot))?.direction);
    const event=link(get(root,'property'),['semantic-goal.info','semantic-goal.query']);
    recognized=Boolean(event&&classKey&&ordering.length);
    const verb=get(event,'concept'),frame=mark(verb,vocabulary?.frames.get(lexical(verb)));
    const anchor=frame&&get(event,frame.anchor_role);
    const named=link(anchor,['semantic-goal.info','semantic-goal.query']);
    const names=named?.slots.filter(slot=>slot.key==='name')??[];
    const label=named&&names.length&&names.every(lexical)?names.map(slot=>slot.value).join(' '):lexical(anchor);
    const validLabel=text(label)&&!/[\u0000-\u001f\u007f]/u.test(label);
    if(validLabel){
        if(named)names.forEach(slot=>used.add(slot));
        else used.add(anchor);
    }
    const target=frame&&get(event,frame.answer_role);
    // The declared frame allows the described root to supply the unfilled role.
    // An explicit role may instead be asked or point to this same query node.
    if(target&&(target.kind==='ref'&&target.value.$ref===root.id||target.kind==='atom'&&target.value==='asked'))used.add(target);
    const window=link(get(event,'time'),['semantic-goal.info','semantic-goal.query']);
    const precision=get(window,'concept');
    mark(precision,lexical(precision)==='date');
    const temporal=get(window,'relation');
    const comparison=mark(temporal,temporal?.kind==='atom'&&vocabulary?.temporal.get(temporal.value)?.comparison);
    const endpoint=get(window,'theme');
    let bound=null;
    if(lexical(precision)==='date'&&isIsoDay(lexical(endpoint))){
        bound=endpoint.value;
        used.add(endpoint);
    }else{
        const calendar=readCalendarComponents(window,calendarMonths);
        if(calendar){
            bound=calendar.components;
            calendar.slots.forEach(slot=>used.add(slot));
        }
    }
    if(!classKey||!order||!frame||!comparison)diagnostics.push('missing-declared-meaning');
    const roleNodes=[root,event,window,...(named?[named]:[])];
    if(!event||!window||!validLabel||new Set(roleNodes).size!==roleNodes.length)
        diagnostics.push('missing-or-conflicting-link');
    if(!bound)diagnostics.push('unsupported-day-precision');
    if(!text(source)||!text(revision))diagnostics.push('missing-source-snapshot');
    if(account().some(row=>!row.used))diagnostics.push('uninterpreted-original-scope');
    const obligation=classKey&&order&&frame&&comparison&&validLabel&&bound&&text(source)&&text(revision)?
        {source,revision,label,relation:frame.relation,orientation:frame.orientation,classKey,
            dateField:frame.date_field,comparison,bound,order}:null;
    return report(obligation,!diagnostics.length&&obligation?lowerObligation(obligation):null);
}
