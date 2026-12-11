import {parseSop} from '../../lib/sop.mjs';
import {semanticGoalSchema} from '../../lib/semantic-goal.mjs';
import {stableKey,unify} from '../../lib/terms.mjs';

const sequence=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const name=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(value);
const id=value=>value?.$ref;
const scalarKinds=new Set(['string','integer','atom']);
const only=(row,keys)=>Object.keys(row).every(key=>['id','type',...keys].includes(key));
const limits={steps:4096,nodes:64,slots:256};
const bounded=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;

function compile(rows,namespace){
    const schema=semanticGoalSchema;
    const type=suffix=>namespace+'.'+suffix;
    const byId=new Map(rows.map(row=>[id(row.id),row]));
    const select=suffix=>rows.filter(row=>row.type===type(suffix));
    const patterns=select('pattern'), nodes=select('node'), roles=select('role'), terms=select('term');
    const fail=()=>{throw Error('Invalid semantic circuit pattern declaration');};
    if(!patterns.length||patterns.length>32||byId.size!==rows.length||rows.length>512||
        patterns.length+nodes.length+roles.length+terms.length!==rows.length)fail();
    const require=(reference,suffix)=>{
        const row=byId.get(id(reference));
        if(row?.type!==type(suffix))fail();
        return row;
    };
    const termGroups=new Map(terms.map(row=>[id(row.id),row]));
    for(const term of terms){
        if(!only(term,['kind','literal','capture','target','choice'])||typeof term.kind!=='string')fail();
        if(term.kind==='choice'){
            if(term.literal!==undefined||term.target!==undefined||term.capture!==undefined||
                !bounded(sequence(term.choice).length,2,4))fail();
            for(const item of sequence(term.choice)){
                if(require(item,'term').kind==='choice')fail();
            }
        }else if(term.kind==='ref'){
            if(term.literal!==undefined||term.choice!==undefined||
                term.capture!==undefined&&!name(term.capture))fail();
            require(term.target,'node');
        }else{
            if(!scalarKinds.has(term.kind)||term.target!==undefined||term.choice!==undefined||
                (term.capture!==undefined)===(term.literal!==undefined)||
                term.capture!==undefined&&!name(term.capture)||
                term.literal!==undefined&&(term.kind==='integer'?!Number.isSafeInteger(term.literal):typeof term.literal!=='string'))fail();
        }
    }
    const kinds=term=>term.kind==='choice'?sequence(term.choice).map(choice=>termGroups.get(id(choice)).kind):[term.kind];
    const nodeRoles=new Map();
    for(const role of roles){
        const node=id(require(role.node,'node').id);
        const slot=schema.slots[role.key];
        const items=sequence(role.item);
        if(!slot||!only(role,['node','key','order','item','minimum','maximum','kind','capture'])||
            !['sequence','bag'].includes(role.order))fail();
        const accepts=kind=>slot.kinds.includes(kind)||kind==='atom'&&slot.options.length>0;
        const list=nodeRoles.get(node)??[];
        if(list.some(existing=>existing.key===role.key))fail();
        if(items.length>8||items.some(item=>kinds(require(item,'term')).some(kind=>!accepts(kind))))fail();
        if(role.capture!==undefined){
            if(!name(role.capture)||role.order!==(items.length?'bag':'sequence')||!scalarKinds.has(role.kind)||
                !accepts(role.kind)||!bounded(role.minimum,0,24-items.length)||!bounded(role.maximum,role.minimum,24-items.length)||
                !slot.many&&role.maximum+items.length>1)fail();
        }else if(role.kind!==undefined||role.minimum!==undefined&&role.minimum!==0||
            role.maximum!==undefined&&role.maximum!==items.length||!items.length||!slot.many&&items.length>1)fail();
        list.push({...role,items:items.map(item=>require(item,'term'))});
        nodeRoles.set(node,list);
    }
    for(const node of nodes){
        if(!only(node,['wire_kind'])||!schema.types.includes(node.wire_kind))fail();
    }
    const roots=new Map(patterns.map(row=>{
        if(!only(row,['root']))fail();
        return [id(row.id),require(row.root,'node')];
    }));
    const reachable=new Set();
    function visit(row){
        if(reachable.has(id(row.id)))return;
        reachable.add(id(row.id));
        if(row.type===type('node'))for(const role of nodeRoles.get(id(row.id))??[])visit(role);
        if(row.type===type('role'))for(const item of row.items)visit(item);
        if(row.type===type('term')){
            if(row.kind==='ref')visit(require(row.target,'node'));
            for(const choice of sequence(row.choice))visit(require(choice,'term'));
        }
    }
    for(const [pattern,node] of roots){reachable.add(pattern);visit(node);}
    if(reachable.size!==rows.length)fail();
    return {roots,termGroups,nodeRoles,byId};
}

function match(compiled,checked,active){
    if(!checked?.ok)return {status:'unmatched'};
    const actual=checked.wires;
    if(actual.length>limits.nodes||actual.reduce((count,wire)=>count+wire.slots.length,0)>limits.slots)return {status:'budget'};
    const byId=new Map(actual.map(row=>[row.id,row]));
    let steps=0;
    const exhausted={};
    const budget=()=>{if(++steps>limits.steps)throw exhausted;};
    function capture(state,key,kind,value){
        if(key===undefined)return state;
        if(state.captures.has(key)){
            const known=state.captures.get(key);
            return known.kind===kind&&unify(known.value,value)?state:null;
        }
        return {...state,captures:new Map([...state.captures,[key,{kind,value}]])};
    }
    function take(state,wire,slotIndex,rule){
        const slots=state.slots.get(wire)??[];
        return {...state,slots:new Map([...state.slots,[wire,[...slots,{slot:slotIndex,rule:id(rule.id)}]]])};
    }
    function* term(rule,slot,state){
        budget();
        if(rule.kind==='choice'){
            for(const choice of sequence(rule.choice))yield* term(compiled.termGroups.get(id(choice)),slot,state);
            return;
        }
        if(rule.kind!==slot.kind)return;
        if(rule.literal!==undefined&&!unify(rule.literal,slot.value))return;
        const next=capture(state,rule.capture,slot.kind,slot.value);
        if(!next)return;
        if(rule.kind==='ref')yield* node(compiled.byId.get(id(rule.target)),byId.get(id(slot.value)),next);
        else yield next;
    }
    function captureList(role,wire,actualSlots,state){
        if(!bounded(actualSlots.length,role.minimum,role.maximum)||actualSlots.some(row=>row.slot.kind!==role.kind))return null;
        let next=capture(state,role.capture,'list:'+role.kind,actualSlots.map(row=>row.slot.value));
        if(!next)return null;
        for(const {position} of actualSlots)next=take(next,wire,position,role);
        return next;
    }
    function* items(role,wire,actualSlots,state,index=0,used=new Set()){
        budget();
        if(index===role.items.length){
            const next=role.capture===undefined?state:captureList(role,wire,actualSlots.filter((_,at)=>!used.has(at)),state);
            if(next)yield next;
            return;
        }
        for(const [at,current] of actualSlots.entries()){
            if(used.has(at)||role.order==='sequence'&&at!==index)continue;
            for(const next of term(role.items[index],current.slot,state))
                yield* items(role,wire,actualSlots,take(next,wire,current.position,role.items[index]),index+1,new Set([...used,at]));
        }
    }
    function* group(roles,wire,inventory,state,at=0){
        budget();
        if(at===roles.length){yield state;return;}
        const role=roles[at];
        const slots=inventory.get(role.key)??[];
        if(role.capture!==undefined){
            if(!bounded(slots.length-role.items.length,role.minimum,role.maximum))return;
            for(const next of items(role,wire,slots,state))yield* group(roles,wire,inventory,next,at+1);
        }else if(!slots.length&&role.minimum===0){
            yield* group(roles,wire,inventory,state,at+1);
        }else if(slots.length===role.items.length){
            for(const next of items(role,wire,slots,state))yield* group(roles,wire,inventory,next,at+1);
        }
    }
    function* node(rule,wire,state){
        budget();
        if(!wire||rule.wire_kind!==wire.type)return;
        const pattern=id(rule.id);
        if(state.pairs.has(pattern)){if(state.pairs.get(pattern)===wire.id)yield state;return;}
        if(state.used.has(wire.id))return;
        const roles=compiled.nodeRoles.get(pattern)??[];
        const inventory=new Map();
        for(const [position,slot] of wire.slots.entries()){
            if(!roles.some(role=>role.key===slot.key))return;
            const bucket=inventory.get(slot.key)??[];
            bucket.push({position,slot});
            inventory.set(slot.key,bucket);
        }
        yield* group(roles,wire.id,inventory,{...state,pairs:new Map([...state.pairs,[pattern,wire.id]]),used:new Set([...state.used,wire.id])});
    }
    const matches=new Map();
    try{
        for(const [pattern,root] of compiled.roots){
            if(active&&!active.has(pattern))continue;
            const seed={pairs:new Map(),used:new Set(),captures:new Map(),slots:new Map()};
            for(const state of node(root,byId.get(checked.root),seed)){
                if(state.used.size!==actual.length||actual.some(wire=>(state.slots.get(wire.id)?.length??0)!==wire.slots.length))continue;
                const captures=Object.fromEntries(state.captures);
                const witness=[...state.pairs].map(([name,wire])=>({node:name,wire,slots:state.slots.get(wire)??[]}));
                const key=stableKey({pattern,captures,pairs:Object.fromEntries(state.pairs)});
                if(!matches.has(key))matches.set(key,{pattern,captures,witness});
                if(matches.size>1)return {status:'ambiguous'};
            }
        }
    }catch(error){if(error===exhausted)return {status:'budget'};throw error;}
    return matches.size?{status:'matched',...matches.values().next().value}:{status:'unmatched'};
}

/** Compile symbolic circuit patterns. This API consumes checked SOP rather than utterances. */
export function compileSemanticMatcher(source,{namespace='semantic-match'}={}){
    if(!name(namespace)||typeof source!=='string'||source.length>120000)throw Error('Invalid semantic matcher input');
    const compiled=compile(parseSop(source).wires,namespace);
    const captureNames=[...new Set([...compiled.byId.values()].filter(row=>row.capture!==undefined).map(row=>row.capture))];
    return Object.freeze({patterns:[...compiled.roots.keys()],captures:captureNames,match:(checked,{patterns}={})=>
        match(compiled,checked,patterns&&new Set(patterns))});
}
