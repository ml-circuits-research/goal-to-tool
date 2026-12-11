// Offline feasibility experiment. This module is deliberately outside the runtime registry.
import {decodeSelectedCall} from '../../lib/calls.mjs';
import {parseObservation} from '../../lib/observations.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {matchRecord,stableKey} from '../../lib/terms.mjs';

const scalar=value=>typeof value==='string'||typeof value==='boolean'||Number.isFinite(value);
const ref=$ref=>({$ref});
const same=(a,b)=>stableKey(a)===stableKey(b);

// Follow one actually used active fact through accepted operation receipts.
// Unsupported proof kinds are an abstention, rather than discarded conditions.
export function witnessedShape(run,catalog,verify){
    if(typeof verify!=='function'||run?.status!=='solved'||run.reportMode!=='full'||run.calls?.length>16||run.history?.length>512)return null;
    const goals=run.assessments?.at(-1)?.objective?.trace?.filter(row=>row.kind==='want');
    const root=goals?.length===1&&goals[0];
    if(!root||root.state!=='supported'||root.support?.length!==1)return null;
    try{
        if(verify(run)!==true)return null;
        const active=new Map(run.history.filter(row=>row.active).map(row=>[row.id,row]));
        const operations=new Set(parseSop(run.traceText).wires.filter(row=>row.type==='agent.event'&&row.kind==='observed')
            .map(row=>row.operation));
        const producers=new Map();
        for(const change of run.changes){
            for(const id of change.added??[]){
                if(producers.has(id))return null;
                producers.set(id,change.iteration);
            }
        }
        const nodes=[],indices=new Map();
        function visit(id,ancestors){
            if(ancestors.has(id))throw Error('Cyclic active proof');
            if(indices.has(id))return indices.get(id);
            if(nodes.length>=32)throw Error('Unsupported proof extent');
            const row=active.get(id),fact=row?.fact;
            if(!fact||fact.polarity!=='positive')throw Error('Unsupported active fact');
            const definition=catalog.facts.get(fact.concept);
            const slots=Object.entries(fact).filter(([key])=>key!=='concept'&&key!=='polarity')
                .sort(([a],[b])=>a.localeCompare(b)).map(([role,value])=>{
                    const datatype=definition?.slots[role]?.datatype;
                    if(!datatype||!scalar(value))throw Error('Unsupported non-scalar role');
                    return {role,datatype,value};
                });
            const node={concept:fact.concept,polarity:fact.polarity,slots,kind:'premise',children:[]};
            const index=nodes.push(node)-1;
            indices.set(id,index);
            if(row.source==='context')return index;
            const iteration=producers.get(id);
            const calls=run.calls.filter(call=>call.iteration===iteration&&call.tool===row.source&&operations.has(call.operation));
            if(calls.length!==1||calls[0].recoveryOf)throw Error('Operation provenance unavailable');
            const call=calls[0];
            const plan=run.plans.find(plan=>plan.iteration===iteration);
            const receipt=run.observations.filter(observation=>observation.operation===call.operation&&observation.tool===call.tool);
            if(!plan?.proof||receipt.length!==1)throw Error('Missing checked receipt');
            const selected=decodeSelectedCall(plan.text,catalog);
            const planWires=parseSop(plan.text).wires;
            const compiledPlan=planWires.find(wire=>wire.type==='agent.plan');
            const selectedWire=planWires.find(wire=>wire.type==='agent.call'&&wire.selected);
            const callPrefix='p'+compiledPlan.revision+'_';
            if(!selectedWire.id.$ref.startsWith(callPrefix))throw Error('Unknown proof operation identity');
            const selectedProofCall=selectedWire.id.$ref.slice(callPrefix.length);
            if(selected.operation!==call.operation||selected.tool.name!==call.tool||
                !['read','pure'].includes(selected.tool.kind)||selected.tool.executable||
                !same(selected.args,call.args))throw Error('Unsupported selected operation');
            const checked=parseObservation(receipt[0].text,{operation:call.operation,tool:call.tool,catalog});
            if(checked.outcome!=='ok'||!checked.facts.some(candidate=>same(candidate,fact)))
                throw Error('Missing accepted assertion');
            const applicable=new Map();
            function find(proof){
                if(proof.kind==='tool'&&proof.call===selectedProofCall&&proof.provider===selected.tool.id&&matchRecord(proof.wanted,fact,new Map())&&
                    proof.children?.every(child=>child.kind==='fact')){
                    if(applicable.has(proof.call)&&!same(applicable.get(proof.call),proof))
                        throw Error('Merged proof has different prerequisites');
                    applicable.set(proof.call,proof);
                }
                proof.children?.forEach(find);
            }
            find(plan.proof);
            const [claimed]=applicable.values();
            if(applicable.size!==1||claimed.policies?.length)
                throw Error('Unsupported policies or non-fact premises');
            node.kind=selected.tool.kind;
            node.children=claimed.children.map(child=>{
                const support=active.get(child.fact);
                if(!support||!matchRecord(child.wanted,support.fact,new Map()))throw Error('Stale premise');
                return visit(child.fact,new Set([...ancestors,id]));
            });
            return index;
        }
        visit(root.support[0],new Set());
        if(!matchRecord(root.pattern,active.get(root.support[0]).fact,new Map()))return null;
        return nodes;
    }catch{return null;}
}

const structure=nodes=>nodes.map(({concept,polarity,kind,children,slots})=>({
    concept,polarity,kind,children,slots:slots.map(({role,datatype})=>({role,datatype}))
}));

/** Generalize examples with the same ordered proof shape. Values never leave
 * the mining step. Role equality is a repeated-hole hypothesis, not a rule. */
export function antiUnifyWitnesses(examples){
    if(examples.length<2||examples.length>16||examples.some(nodes=>!nodes?.length||nodes.length>32))return null;
    const shape=structure(examples[0]);
    if(examples.some(nodes=>!same(structure(nodes),shape)))return null;
    const holes=new Map();
    const wires=[];
    const nodeId=index=>ref('n'+index);
    for(const [index,node] of shape.entries()){
        wires.push({id:nodeId(index),type:'proof-schema.obligation',concept:node.concept,
            polarity:node.polarity,kind:node.kind,...(node.children.length&&{need:node.children.map(nodeId)})});
        for(const [slotIndex,slot] of node.slots.entries()){
            const signature=stableKey([slot.role,slot.datatype,...examples.map(nodes=>nodes[index].slots[slotIndex].value)]);
            if(!holes.has(signature)){
                const id=ref('h'+holes.size);
                holes.set(signature,id);
                wires.push({id,type:'proof-schema.hole',datatype:slot.datatype});
            }
            wires.push({id:ref('s'+index+'_'+slotIndex),type:'proof-schema.slot',owner:nodeId(index),role:slot.role,
                hole:holes.get(signature)});
        }
    }
    return serializeCircuit(wires);
}

function readTemplate(template){
    const {wires}=parseSop(template);
    if(!wires.length||wires.length>1024)return null;
    const only=(wire,keys)=>Object.keys(wire).every(key=>key==='id'||key==='type'||keys.includes(key));
    const text=value=>typeof value==='string'&&value.length>0;
    const shapes=[],slots=[],holes=new Map();
    for(const wire of wires){
        if(wire.type==='proof-schema.obligation'&&only(wire,['concept','polarity','kind','need'])&&text(wire.concept)&&
            wire.polarity==='positive'&&['premise','read','pure'].includes(wire.kind)){
            const refs=Array.isArray(wire.need)?wire.need:wire.need===undefined?[]:[wire.need];
            const needs=refs.map(item=>item?.$ref);
            if(needs.some(id=>typeof id!=='string')||
                wire.kind==='premise'&&needs.length)return null;
            shapes.push({...wire,needs});
        }else if(wire.type==='proof-schema.slot'&&only(wire,['owner','role','hole'])&&
            typeof wire.owner?.$ref==='string'&&text(wire.role)&&typeof wire.hole?.$ref==='string'){
            slots.push(wire);
        }else if(wire.type==='proof-schema.hole'&&only(wire,['datatype'])&&text(wire.datatype)){
            holes.set(wire.id.$ref,wire.datatype);
        }else return null;
    }
    if(!shapes.length||shapes.length>32)return null;
    const owners=new Map(shapes.map(shape=>[shape.id.$ref,shape]));
    const visited=new Set(),active=new Set();
    function visit(id){
        if(active.has(id)||!owners.has(id))return false;
        if(visited.has(id))return true;
        active.add(id);
        if(!owners.get(id).needs.every(visit))return false;
        active.delete(id);
        visited.add(id);
        return true;
    }
    if(!visit(shapes[0].id.$ref)||visited.size!==shapes.length)return null;
    const references=new Set(),owned=new Set();
    for(const slot of slots){
        const owner=slot.owner.$ref,hole=slot.hole.$ref,key=stableKey([owner,slot.role]);
        if(!owners.has(owner)||!holes.has(hole)||owned.has(key))return null;
        references.add(hole);
        owned.add(key);
    }
    if(references.size!==holes.size)return null;
    return {shapes,slots,holes};
}

// Match a learned SOP description against a separately checked witness.
// This function cannot add premises or select/execute a tool.
export function recognizesWitness(template,nodes){
    if(!nodes?.length||typeof template!=='string'||template.length>65536)return false;
    try{
        const checked=readTemplate(template);
        if(!checked)return false;
        const {shapes,slots,holes}=checked;
        if(shapes.length!==nodes.length||slots.length!==nodes.reduce((n,node)=>n+node.slots.length,0))return false;
        const bindings=new Map();
        return shapes.every((shape,index)=>{
            const node=nodes[index];
            return shape.id.$ref==='n'+index&&shape.concept===node.concept&&shape.kind===node.kind&&
                shape.polarity===node.polarity&&same(shape.needs,node.children.map(child=>'n'+child))&&
                node.slots.every(({role,datatype,value})=>{
                    const found=slots.find(row=>row.owner.$ref===shape.id.$ref&&row.role===role);
                    if(!found)return false;
                    const key=found.hole.$ref;
                    if(holes.get(key)!==datatype||bindings.has(key)&&!same(bindings.get(key),value))return false;
                    bindings.set(key,value);
                    return true;
                });
        });
    }catch{return false;}
}
