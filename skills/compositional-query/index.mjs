import {checkSemanticGoal,queriedTarget} from '../../lib/semantic-goal.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {parseSop} from '../../lib/sop.mjs';

const kinds=new Set(['semantic-goal.query','semantic-goal.info']);
const uses=new Set(['property-owner','pending-edge','identity-name','head','provenance','criterion']);

export function compileQueryRoles(text){
    const roles=new Map(), frames=new Map();
    for(const row of parseSop(text).wires){
        if(row.type==='compositional.frame'){
            const {predicate,anchor_role,answer_role}=row;
            if(Object.keys(row).length!==5||typeof predicate!=='string'||!predicate.trim()||
                !['agent','theme','recipient','beneficiary','location','source','destination'].includes(anchor_role)||
                !['agent','theme','recipient','beneficiary','location','source','destination'].includes(answer_role)||
                anchor_role===answer_role||frames.has(predicate))throw Error('Invalid compositional frame declaration');
            frames.set(predicate,{predicate,anchorRole:anchor_role,answerRole:answer_role});
            continue;
        }
        if(row.type!=='compositional.role'||Object.keys(row).length!==4||
            !/^[a-z][a-z0-9-]*$/u.test(row.key)||!uses.has(row.use)||roles.has(row.key))
            throw Error('Invalid compositional query role declaration');
        roles.set(row.key,row.use);
    }
    for(const use of ['property-owner','identity-name','head'])
        if([...roles.values()].filter(value=>value===use).length!==1)
            throw Error('Expected one declared '+use+' role');
    return {roles,frames};
}

const one=values=>values.length===1?values[0]:null;
const text=slot=>slot?.kind==='string'&&slot.value.trim()&&slot.value.length<=220?slot.value:null;

function bindFrame(clause,frames,describedId,graph,{explicit=false}={}){
    if(!clause||!kinds.has(clause.type))return null;
    const head=one(clause.slots.filter(slot=>slot.key==='concept'));
    const frame=frames.get(text(head));
    if(!frame)return null;
    const roles=[[frame.anchorRole,frame.answerRole],[frame.answerRole,frame.anchorRole]];
    const candidates=[];
    for(const [anchorRole,answerRole] of roles){
        const anchor=one(clause.slots.filter(slot=>slot.key===anchorRole));
        const answers=clause.slots.filter(slot=>slot.key===answerRole);
        const gap=one(answers);
        const target=queriedTarget(gap,graph);
        const self=gap?.kind==='ref'&&gap.value.$ref===describedId;
        if(!anchor||!(anchor.kind==='ref'&&anchor.value.$ref!==describedId||text(anchor))||
            !(target||!explicit&&(self||answers.length===0)))continue;
        const used=new Set([head,anchor,...(gap?[gap]:[])]);
        candidates.push({
            anchor:anchor.kind==='ref'?{node:anchor.value.$ref}:{label:anchor.value},
            predicate:frame.predicate,anchorRole,answerRole,used,target,
        });
    }
    return one(candidates);
}

function bindCountedFrame(clause,frames,graph){
    const frame=frames.get(text(one(clause.slots.filter(slot=>slot.key==='concept'))));
    if(!frame)return null;
    const candidates=[];
    for(const role of [frame.anchorRole,frame.answerRole]){
        const slot=one(clause.slots.filter(value=>value.key===role));
        const value=slot?.kind==='ref'&&graph.get(slot.value.$ref);
        if(value?.type!=='semantic-goal.query')continue;
        const quantity=one(value.slots.filter(entry=>entry.key==='quantity'));
        if(quantity?.kind!=='atom'||quantity.value!=='asked')continue;
        const head=one(value.slots.filter(entry=>entry.key==='concept'));
        const className=text(head);
        // An explicit class is a condition, while a fragment without a
        // class may still ask for the cardinality of the frame's open role.
        if(!className&&value.slots.some(entry=>entry.key==='concept'))continue;
        const binding=bindFrame(clause,frames,value.id,graph);
        if(!binding||binding.answerRole!==role||binding.used.has(slot)===false)continue;
        const slots=value.slots.map((entry,index)=>({role:entry.key,kind:entry.kind,value:entry.value,index,
            state:entry===quantity||entry===head?'bound':'pending'}));
        candidates.push({...binding,count:{node:value.id,slots,...(className&&{className})}});
    }
    return one(candidates);
}

/** Interpret a checked query graph without substituting entities or discarding constraints. */
export function readCompositionalQuery(sop,{roles:program}={}){
    if(typeof sop!=='string'||sop.length>8192||!(program?.roles instanceof Map))return null;
    const {roles,frames}=program;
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
        let operation='unresolved',selector,anchor,criterion;
        const relationSlot=one(role('criterion').filter(slot=>slot.kind==='ref'));
        const linked=relationSlot&&graph.get(relationSlot.value.$ref);
        const relative=text(head)&&bindFrame(linked,frames,wire.id,graph);
        const counted=wire.type==='semantic-goal.query'&&bindCountedFrame(wire,frames,graph);
        const direct=wire.type==='semantic-goal.query'&&bindFrame(wire,frames,wire.id,graph,{explicit:true});
        const binding=[relative,direct,counted].filter(Boolean).length===1?(relative||direct||counted):null;
        if(wire.type==='semantic-goal.query'&&binding&&!owner&&!name.length){
            const parent=relative?linked:wire;
            operation=counted?'cardinality':'described';
            selector=binding.predicate;
            anchor=binding.anchor;
            const requested=binding.target?.kind==='noun'?binding.target:null;
            const targetClass=relative?head.value:requested?.noun;
            criterion={node:parent.id,...(targetClass&&{className:targetClass}),...(counted&&{count:counted.count}),
                ...(requested&&{requestedTarget:requested}),predicate:binding.predicate,
                anchorRole:binding.anchorRole,answerRole:binding.answerRole,frameSlots:[
                    ...parent.slots.map(slot=>({
                        role:slot.key,kind:slot.kind,value:slot.value,state:binding.used.has(slot)?'bound':'pending'})),
                    ...(requested?.constraints??[]).map(slot=>({
                        node:requested.node,role:slot.key,kind:slot.kind,value:slot.value,state:'pending'}))
                ]};
            if(relative){
                used.add(relationSlot);
                used.add(head);
            }else wire.slots.forEach((slot,index)=>{
                // Direct event scope is retained in frameSlots. Its root
                // witness still reports the actual pending disposition.
                if(binding.used.has(slot))used.add(slots[index]);
            });
        }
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
        nodes.push({id:wire.id,kind:wire.type,operation,selector,anchor,criterion,pending,witness});
    }
    return {root:check.root,nodes,originalSemanticGoal:sop};
}

const ref=id=>({$ref:id});
export const composedPropertyIntent='answer.composed-source-property';
export const composedEntityIntent='answer.composed-entity-query';
export const countedRelationIntent='answer.recorded-relation-cardinality';
export const countedClassIntent='answer.recorded-class-cardinality';

/** Lower reachable value-producing nodes to the native query binding protocol. */
export function lowerCompositionalQuery(ir){
    const graph=new Map(ir?.nodes.map(node=>[node.id,node]));
    const root=graph.get(ir?.root);
    if(!['property','described','cardinality'].includes(root?.operation))return null;
    const writer=createValueWriter('composed');
    const rows=[], visited=new Map(), visiting=new Set();
    const lower=(key,value)=>writer.lower(key,value);
    // Scope keeps every checked slot and referenced query node available to providers.
    // Only the original reader supplies its contents.
    const criteria=node=>({originalSemanticGoal:ir.originalSemanticGoal,node:node.id,pending:node.pending,
        ...(node.selector&&{selector:node.selector}),...(node.criterion&&{criterion:node.criterion})});
    function bind(node){
        if(node&&visited.has(node.id))return visited.get(node.id);
        if(!node||visiting.has(node.id))return null;
        visiting.add(node.id);
        const id=ref('query_'+(visited.size+visiting.size));
        const row={id,type:'semantic-goal.query'};
        if(['property','described'].includes(node.operation)){
            const subject=bindAnchor(node.anchor,node);
            if(!subject)return null;
            Object.assign(row,{concept:node.operation==='described'?'composed-described-identity':'composed-relation-identity',possessor:subject,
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
    const counting=root.operation==='cardinality';
    const className=counting&&root.criterion.count.className;
    const intent=counting?(className?countedClassIntent:countedRelationIntent):
        root.operation==='described'?composedEntityIntent:composedPropertyIntent;
    const requestText=emitSemantic([{id:ref('task'),type:'semantic-goal.task',concept:intent,
        agent:'assistant',topic:subject,property:lower('property',root.selector),source:lower('source',criteria(root)),
        ...(className&&{theme:lower('theme',className)}),...(counting&&{given:ref('partial_frontier')})},...rows.reverse(),...writer.wires,
        ...(counting?[{id:ref('partial_frontier'),type:'semantic-goal.preference',concept:'planning',
            property:'partial-frontier',theme:'required'}]:[])]);
    return checkSemanticGoal(requestText).ok?requestText:null;
}
