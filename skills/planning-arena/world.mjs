import {createHash} from 'node:crypto';
import {serializeCircuit} from '../../lib/sop.mjs';

const ref=$ref=>({$ref});
const roles=['source','revision','entity'];
const conceptNames=['answer-chain','answer-fork','answer-shared'];
const opaque=(seed,kind)=>createHash('sha256').update('arena-id-v1/'+seed+'/'+kind).digest('hex').slice(0,16);
const integer=(low,high,draw)=>low+draw()%(high-low+1);
function random(seed){
    let state=seed>>>0||0x9e3779b9;
    return ()=>{
        state^=state<<13;
        state^=state>>>17;
        state^=state<<5;
        return state>>>0;
    };
}
const combine=(left,right)=>left.map((x,i)=>x+right[i]);
const scaled=(formula,multiplier,offset)=>formula.map((x,i)=>x*multiplier+(i===2?offset:0));

/** Construct an entire archive and catalog before selecting any query. */
export function createArenaWorld(seed,{split='fit',structural=false}={}){
    if(!Number.isSafeInteger(seed)||seed<0||!['fit','dev','structure'].includes(split)||structural!==(split==='structure'))
        throw TypeError('Invalid arena world identity');
    const draw=random(Number.parseInt(opaque(seed,'world-topology-costs').slice(0,8),16));
    const privateDraw=random(Number.parseInt(opaque(seed,'private-archive').slice(0,8),16));
    const source='source-'+opaque(seed,'source'),revision='revision-'+opaque(seed,'revision');
    const entities=Array.from({length:6},(_,i)=>'entity-'+opaque(seed,'entity-'+i));
    const rows=new Map(entities.map((entity,i)=>[entity,{
        a:i===4?null:integer(-19,29,privateDraw),b:i===3?null:integer(-11,23,privateDraw)
    }]));
    const formulas=new Map(),operators=[];
    const cost=()=>integer(1,4,draw);
    const instrument=(operation,concept,needs,formula,transform,extra={})=>{
        const id='cap_'+operators.length,name='arena.p'+opaque(seed,'provider-'+operators.length);
        const port=index=>split+'_p'+index;
        const inputs=roles.map((role,index)=>({name:port(index),variable:role,datatype:'string'}))
            .concat(needs.map((_,index)=>({name:port(3+index),variable:'arg'+index,datatype:'integer'})));
        const output={name:port(inputs.length),variable:'value',datatype:'integer'};
        if(formulas.has(concept)&&JSON.stringify(formulas.get(concept))!==JSON.stringify(formula))
            throw Error('Alternative operators must agree on the finite world semantics');
        formulas.set(concept,formula);
        operators.push({id,name,operation,concept,needs,inputs,output,kind:operation==='read'?'read':'pure',
            cost:cost(),transform,...extra});
    };
    const read=(concept,field,extra)=>instrument('read',concept,[],field==='a'?[1,0,0]:[0,1,0],
        null,{field,...extra});
    const affine=(concept,input,multiplier,offset,extra)=>instrument('affine',concept,[input],
        scaled(formulas.get(input),multiplier,offset),({arg0})=>arg0*multiplier+offset,extra);
    const join=(concept,left,right,extra)=>instrument('sum',concept,[left,right],
        combine(formulas.get(left),formulas.get(right)),({arg0,arg1})=>arg0+arg1,extra);

    read('raw-a','a'); read('raw-a','a',{disabled:seed%4===0}); read('raw-b','b');
    const dx=integer(-4,7,draw),dy=integer(-5,5,draw);
    affine('corrected-a','raw-a',1,dx);
    affine('scaled-b','raw-b',2,dy);
    affine('answer-chain','corrected-a',2,dy,{faulty:seed%3===0});
    affine('answer-chain','raw-a',2,2*dx+dy,{forbidden:seed%6===0});
    join('answer-fork','corrected-a','scaled-b');
    affine('folded-a','raw-a',1,dx+dy);
    affine('doubled-b','raw-b',2,0);
    if(!structural)join('answer-fork','folded-a','doubled-b',{disabled:seed%5===0});
    affine('other-a','raw-a',3,dy);
    if(!structural){
        join('answer-shared','corrected-a','other-a');
        affine('answer-shared','raw-a',4,dx+dy,{forbidden:seed%5===0});
    }else{
        // A held-out reconvergent topology and a changed path to an old goal.
        join('crossed-a','corrected-a','other-a');
        join('answer-shared','crossed-a','scaled-b');
        join('answer-fork','doubled-b','folded-a');
    }
    for(let i=0;i<4;i++)affine('unrelated-'+i,i%2?'raw-a':'raw-b',i+1,dy+i);
    // No available producer establishes a certified calibration in any world.
    formulas.set('calibration',[0,0,0]);
    instrument('blocked','answer-chain',['calibration'],formulas.get('answer-chain'),({arg0})=>arg0);

    for(const tool of operators){
        tool.inputs.forEach(Object.freeze);
        Object.freeze(tool.inputs);
        Object.freeze(tool.output);
        Object.freeze(tool.needs);
        Object.freeze(tool);
    }
    const world={seed,split,structural,source,revision,entities:Object.freeze(entities),rows,formulas,
        operators:Object.freeze(operators),observations:new Map([[2,['a']],[5,['b']]])};
    return Object.freeze({...world,catalogText:arenaCatalog(world)});
}

function arenaCatalog({operators,formulas}){
    const wires=[];
    const add=(id,type,roles)=>wires.push({id:ref(id),type,...roles});
    const pattern=(id,concept,value)=>add(id,'kb.pattern',{concept,
        ...Object.fromEntries(roles.map(role=>[role,{$var:role}])),value:{$var:value}});
    for(const [i,concept] of [...formulas.keys()].entries()){
        add('fact_'+i,'fact.spec',{concept,mode:'receipt'});
        for(const [index,role] of [...roles,'value'].entries())
            add('field_'+i+'_'+index,'fact.slot',{fact:ref('fact_'+i),role,
                datatype:role==='value'?'integer':'string',required:true});
    }
    for(const tool of operators){
        const {id,name,inputs,output}=tool;
        add(id,'tool.spec',{name,handler:'arena.invoke',kind:tool.kind,cost:tool.cost,retries:0,idempotent:true});
        inputs.forEach((port,i)=>add(id+'_input_'+i,'tool.param',{
            tool:ref(id),name:port.name,datatype:port.datatype,variable:{$var:port.variable},required:true}));
        add(id+'_value','tool.output',{tool:ref(id),name:output.name,datatype:output.datatype,variable:{$var:output.variable}});
        tool.needs.forEach((need,i)=>{
            pattern(id+'_needp_'+i,need,'arg'+i);
            add(id+'_need_'+i,'tool.need',{tool:ref(id),order:i+1,pattern:ref(id+'_needp_'+i)});
        });
        pattern(id+'_effect',tool.concept,'value');
        add(id+'_provide','tool.provide',{tool:ref(id),pattern:ref(id+'_effect')});
        add(id+'_ok','tool.outcome',{tool:ref(id),name:'ok',action:'continue',applied:'none'});
        add(id+'_observe','tool.observe',{outcome:ref(id+'_ok'),pattern:ref(id+'_effect'),required:true});
        add(id+'_miss','tool.outcome',{tool:ref(id),name:'not-found',action:'continue',applied:'none'});
        if(tool.forbidden)add(id+'_prohibited','policy.forbid',{tool:ref(id)});
    }
    for(const [index,concept] of conceptNames.entries()){
        add('goal_'+index,'goal.intent',{concept:'read-'+concept});
        add('wanted_'+index,'kb.pattern',{concept,source:{$var:'source'},revision:{$var:'location'},entity:{$var:'topic'}});
        add('want_'+index,'goal.want',{intent:ref('goal_'+index),order:1,pattern:ref('wanted_'+index)});
    }
    return serializeCircuit(wires);
}

export function reviseArenaWorld(world,entity){
    const rows=new Map(world.rows);
    const original=rows.get(entity);
    if(!original||original.a===null)throw TypeError('Expected a recorded source row');
    rows.set(entity,{...original,a:original.a+3});
    return Object.freeze({...world,rows,revision:world.revision+'-revised'});
}

/** This is a separate step, with no ability to change the permitted catalog. */
export function arenaEpisodes(world){
    return world.entities.map((entity,index)=>{
        const concept=conceptNames[(world.seed+index)%conceptNames.length];
        const row=world.rows.get(entity);
        const initial=(world.observations.get(index)??[]).filter(field=>row[field]!==null).map(field=>({
            concept:'raw-'+field,source:world.source,revision:world.revision,entity,value:row[field]
        }));
        return {entity,concept,index,initial,requestText:
            '@task semantic-goal.task concept="read-'+concept+'" agent=assistant location="'+world.revision+
                '" source="'+world.source+'" topic="'+entity+'"\n'};
    });
}

// Determine value from a closed-world reference formula rather than any
// tool handler or accepted planner proof. Dijkstra over subset states runs
// forward along *all* enabled truthful alternatives and pays shared facts once.
export function evaluateArena(world,episode){
    const row=world.rows.get(episode.entity);
    function expected(concept){
        const [a,b,offset]=world.formulas.get(concept);
        if(a&&row.a===null||b&&row.b===null||concept==='calibration')return undefined;
        return a*(row.a??0)+b*(row.b??0)+offset;
    }
    const cone=new Set();
    const todo=[episode.concept];
    while(todo.length){
        const concept=todo.pop();
        if(cone.has(concept))continue;
        cone.add(concept);
        for(const tool of world.operators)if(tool.concept===concept)todo.push(...tool.needs);
    }
    const bit=new Map([...cone].map((concept,index)=>[concept,1<<index]));
    const target=bit.get(episode.concept);
    const candidates=world.operators.filter(tool=>cone.has(tool.concept)&&!tool.forbidden&&!tool.disabled&&
        !tool.faulty&&expected(tool.concept)!==undefined);
    const start=episode.initial.reduce((mask,fact)=>mask|(bit.get(fact.concept)??0),0);
    const distances=new Map([[start,0]]),done=new Set();
    let optimum=null;
    for(;;){
        let chosen,lowest=Infinity;
        for(const [state,cost] of distances)if(cost<lowest&&!done.has(state)){chosen=state;lowest=cost;}
        if(chosen===undefined)break;
        if(chosen&target){optimum=lowest;break;}
        done.add(chosen);
        for(const tool of candidates){
            const result=bit.get(tool.concept);
            if(chosen&result||!tool.needs.every(need=>chosen&bit.get(need)))continue;
            const next=chosen|result,price=lowest+tool.cost;
            if(price<(distances.get(next)??Infinity))distances.set(next,price);
        }
    }
    return {value:expected(episode.concept),optimum};
}
