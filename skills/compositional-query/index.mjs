import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {parseSop} from '../../lib/sop.mjs';

const kinds=new Set(['semantic-goal.query','semantic-goal.info']);
const uses=new Set(['property-owner','pending-edge','identity-name','head','provenance']);

export function compileQueryRoles(text){
    const roles=new Map();
    for(const row of parseSop(text).wires){
        if(row.type!=='compositional.role'||Object.keys(row).length!==4||
            !/^[a-z][a-z0-9-]*$/u.test(row.key)||!uses.has(row.use)||roles.has(row.key))
            throw Error('Invalid compositional query role declaration');
        roles.set(row.key,row.use);
    }
    for(const use of ['property-owner','identity-name','head'])
        if([...roles.values()].filter(value=>value===use).length!==1)
            throw Error('Expected one declared '+use+' role');
    return roles;
}

const one=values=>values.length===1?values[0]:null;
const text=slot=>slot?.kind==='string'&&slot.value.trim()&&slot.value.length<=220?slot.value:null;

/** Interpret a checked query graph without substituting entities or discarding constraints. */
export function readCompositionalQuery(sop,{roles}={}){
    if(typeof sop!=='string'||sop.length>8192||!(roles instanceof Map))return null;
    const check=checkSemanticGoal(sop);
    if(!check.ok)return null;
    const graph=new Map(check.wires.map(wire=>[wire.id,wire]));
    if(graph.get(check.root)?.type!=='semantic-goal.query')return null;
    const nodes=[];
    for(const wire of graph.values()){
        const slots=wire.slots.map((slot,index)=>({role:slot.key,index,kind:slot.kind,value:slot.value,
            use:roles.get(slot.key)??'pending'}));
        const used=new Set(slots.filter(slot=>slot.use==='provenance'));
        const role=use=>slots.filter(slot=>slot.use===use);
        const owner=one(role('property-owner'));
        const head=one(role('head'));
        const name=role('identity-name');
        let operation='unresolved',selector,anchor;
        if(kinds.has(wire.type)&&owner&&text(head)&&(owner.kind==='ref'||text(owner))){
            operation='property';
            selector=head.value;
            anchor=owner.kind==='ref'?{node:owner.value.$ref}:{label:owner.value};
            used.add(owner);
            used.add(head);
        }else if(kinds.has(wire.type)&&name.length&&name.every(text)){
            operation='identity';
            selector=name.map(slot=>slot.value).join(' ');
            name.forEach(slot=>used.add(slot));
        }
        const pending=[];
        const witness=slots.map(slot=>{
            const state=used.has(slot)?slot.use==='provenance'?'provenance':'bound':'pending';
            if(state==='pending')pending.push(slot);
            return {...slot,state};
        });
        nodes.push({id:wire.id,kind:wire.type,operation,selector,anchor,pending,witness});
    }
    return {root:check.root,nodes,originalSemanticGoal:sop};
}

const ref=id=>({$ref:id});
export const composedPropertyIntent='answer.composed-source-property';

/** Lower reachable value-producing nodes to the native query binding protocol. */
export function lowerCompositionalQuery(ir){
    const graph=new Map(ir?.nodes.map(node=>[node.id,node]));
    const root=graph.get(ir?.root);
    if(root?.operation!=='property')return null;
    const writer=createValueWriter('composed');
    const rows=[], visited=new Map(), visiting=new Set();
    const lower=(key,value)=>writer.lower(key,value);
    // Scope keeps every checked slot and referenced query node available to providers.
    // Only the original reader supplies its contents.
    const criteria=node=>({originalSemanticGoal:ir.originalSemanticGoal,node:node.id,pending:node.pending,
        ...(node.selector&&{selector:node.selector})});
    function bind(node){
        if(node&&visited.has(node.id))return visited.get(node.id);
        if(!node||visiting.has(node.id))return null;
        visiting.add(node.id);
        const id=ref('query_'+(visited.size+visiting.size));
        const row={id,type:'semantic-goal.query'};
        if(node.operation==='property'){
            const subject=bindAnchor(node.anchor,node);
            if(!subject)return null;
            Object.assign(row,{concept:'composed-relation-identity',possessor:subject,
                property:lower('property',node.selector),source:lower('source',criteria(node))});
        }else Object.assign(row,{concept:'composed-query-identity',source:lower('source',criteria(node))});
        rows.push(row);
        visiting.delete(node.id);
        visited.set(node.id,id);
        return id;
    }
    function bindAnchor(anchor,owner){
        if(anchor.node)return bind(graph.get(anchor.node));
        if(!anchor.label)return null;
        const id=ref('literal_'+rows.length+'_'+owner.id);
        rows.push({id,type:'semantic-goal.query',concept:'composed-query-identity',
            source:lower('source',{originalSemanticGoal:ir.originalSemanticGoal,node:owner.id,label:anchor.label,pending:[]})});
        return id;
    }
    const subject=bindAnchor(root.anchor,root);
    if(!subject)return null;
    const requestText=emitSemantic([{id:ref('task'),type:'semantic-goal.task',concept:composedPropertyIntent,
        agent:'assistant',topic:subject,property:lower('property',root.selector),source:lower('source',criteria(root))},
    ...rows.reverse(),...writer.wires]);
    return checkSemanticGoal(requestText).ok?requestText:null;
}
