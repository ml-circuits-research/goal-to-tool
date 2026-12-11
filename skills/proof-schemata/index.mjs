// Offline feasibility experiment. This module is deliberately outside the runtime registry.
import {describeContractProof} from '../../lib/contract-proof.mjs';
import {decodeSelectedCall} from '../../lib/calls.mjs';
import {inputBindings} from '../../lib/execution-protocol.mjs';
import {validateOutcomeFacts} from '../../lib/outcomes.mjs';
import {parseObservation} from '../../lib/observations.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {isVar,matchRecord,stableKey} from '../../lib/terms.mjs';

const scalar=value=>typeof value==='string'||typeof value==='boolean'||Number.isFinite(value);
const ref=$ref=>({$ref});
const same=(a,b)=>stableKey(a)===stableKey(b);

function contractBindings(tool,args,fact,receipt,claimed,history,revision,catalog,accepted){
    const outcome=tool.outcomes.get(receipt.outcome);
    if(!Number.isSafeInteger(revision)||tool.needs.length!==claimed.children.length||tool.locals?.length||
        tool.outputs.some(port=>port.scope!=='call')||!outcome||outcome.action!=='continue'||outcome.applied!=='none'||
        outcome.invalidate.length||(!claimed.contractProof&&receipt.facts.length!==1))
        throw Error('Unsupported contract binding');
    let env=inputBindings(tool,args);
    for(const [index,need] of tool.needs.entries()){
        // Even a currently inactive record may have matched before the call.
        // Only learn a link when the checked proof premise was the unique
        // match at that revision. Freshness or redaction may cause abstention.
        const matches=history.flatMap(row=>{
            if(row.revision>revision||row.removedRevision!==undefined&&row.removedRevision<=revision)return [];
            const next=new Map(env);
            return matchRecord(need,row.fact,next)?[{id:row.id,env:next}]:[];
        });
        if(matches.length!==1||matches[0].id!==claimed.children[index].fact)
            throw Error('Historical prerequisite binding is ambiguous');
        env=matches[0].env;
    }
    if(claimed.contractProof||accepted){
        const ordinal=claimed.contractProof?.provide?.ordinal;
        if(!Number.isSafeInteger(ordinal)||!tool.provides[ordinal]||accepted?.outcome!==receipt.outcome||
            !same(accepted.needs,claimed.children.map(child=>child.fact))||
            !same(claimed.contractProof,describeContractProof(tool,ordinal,catalog.facts)))
            throw Error('Inconsistent captured contract provenance');
        const effect=tool.provides[ordinal];
        const observeOrdinals=Array.from(outcome.observe.keys()).filter(i=>same(outcome.observe[i].pattern,effect));
        const factOrdinals=Array.from(receipt.facts.keys()).filter(i=>same(receipt.facts[i],fact));
        const checked=validateOutcomeFacts(receipt.facts,tool,outcome,catalog,env,{captureWitness:true});
        if(observeOrdinals.length!==1||factOrdinals.length!==1||!same(checked.witness,accepted.witness)||
            ![...checked.witness.required,...checked.witness.coverage].some(entry=>
                entry.observeOrdinal===observeOrdinals[0]&&entry.factOrdinal===factOrdinals[0]))
            throw Error('Ambiguous effect receipt');
        return {needs:tool.needs,effect,env:checked.bindings};
    }
    const effects=outcome.observe.filter(spec=>spec.required&&matchRecord(spec.pattern,fact,new Map(env)));
    if(effects.length!==1||tool.provides.filter(pattern=>same(pattern,effects[0].pattern)).length!==1)
        throw Error('Ambiguous effect binding');
    const checked=validateOutcomeFacts(receipt.facts,tool,outcome,catalog,env);
    return {needs:tool.needs,effect:effects[0].pattern,env:checked.bindings};
}

function contractGroups(){
    const parent=new Map();
    function root(slot){
        const p=parent.get(slot);
        if(!p)return slot;
        const origin=root(p);
        if(origin!==p)parent.set(slot,origin);
        return origin;
    }
    function join(left,right){
        const a=root(left),b=root(right);
        if(a===b)return;
        if(a.datatype!==b.datatype||!same(a.value,b.value))throw Error('Incompatible checked variable group');
        parent.set(b,a);
    }
    return {root,join};
}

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
        const nodes=[],indices=new Map(),groups=contractGroups();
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
            const node={concept:fact.concept,polarity:fact.polarity,slots,kind:'premise',children:[],ports:[]};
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
            if(run.contractProofCapture&&(!claimed.contractProof||!receipt[0].contractObservation))
                throw Error('Selected operation has no captured contract provenance');
            const binding=contractBindings(selected.tool,selected.args,fact,checked,claimed,run.history,compiledPlan.beliefRevision,catalog,receipt[0].contractObservation);
            node.kind=selected.tool.kind;
            node.children=claimed.children.map(child=>{
                const support=active.get(child.fact);
                if(!support||!matchRecord(child.wanted,support.fact,new Map()))throw Error('Stale premise');
                return visit(child.fact,new Set([...ancestors,id]));
            });
            const terms=new Map();
            function connect(variable,part){
                if(terms.has(variable))groups.join(terms.get(variable),part);
                else terms.set(variable,part);
            }
            function connectPattern(pattern,owner){
                const fields=Object.entries(pattern).filter(([name])=>name!=='concept'&&name!=='polarity');
                if(fields.length!==owner.slots.length)throw Error('Unsupported unbound effect or prerequisite field');
                for(const [name,term] of fields){
                    const slot=owner.slots.find(slot=>slot.role===name);
                    if(!slot||!isVar(term))throw Error('Unsupported constraint or opaque role');
                    connect(term.$var,slot);
                }
            }
            connectPattern(binding.effect,node);
            binding.needs.forEach((need,offset)=>connectPattern(need,nodes[node.children[offset]]));
            for(const [direction,ports] of [['input',selected.tool.params],['output',selected.tool.outputs]]){
                for(const [ordinal,port] of ports.entries()){
                    const value=binding.env.get(port.variable);
                    if(!terms.has(port.variable)||!scalar(value))throw Error('Unresolved tool port binding');
                    const part={direction,ordinal,datatype:port.datatype,value};
                    connect(port.variable,part);
                    node.ports.push(part);
                }
            }
            return index;
        }
        visit(root.support[0],new Set());
        if(!matchRecord(root.pattern,active.get(root.support[0]).fact,new Map()))return null;
        const identity=new Map();
        for(const node of nodes)for(const part of [...node.slots,...node.ports]){
            const binding=groups.root(part);
            if(!identity.has(binding))identity.set(binding,identity.size);
            part.binding=identity.get(binding);
        }
        return nodes;
    }catch{return null;}
}

const structure=nodes=>nodes.map(({concept,polarity,kind,children,slots,ports})=>({
    concept,polarity,kind,children,slots:slots.map(({role,datatype})=>({role,datatype})),
    ports:ports.map(({direction,ordinal,datatype})=>({direction,ordinal,datatype}))
}));

/** Keep only equality links independently established by every example's
 * checked operation bindings. Ground values never participate in learning. */
export function antiUnifyWitnesses(examples){
    if(examples.length<2||examples.length>16||examples.some(nodes=>!nodes?.length||nodes.length>32))return null;
    const shape=structure(examples[0]);
    if(examples.some(nodes=>!same(structure(nodes),shape)))return null;
    const holes=new Map(),wires=[];
    const nodeId=index=>ref('n'+index);
    for(const [index,node] of shape.entries()){
        wires.push({id:nodeId(index),type:'proof-schema.obligation',concept:node.concept,
            polarity:node.polarity,kind:node.kind,...(node.children.length&&{need:node.children.map(nodeId)})});
        for(const field of ['slots','ports']){
            for(const [partIndex,part] of node[field].entries()){
                const bindings=examples.map(nodes=>nodes[index][field][partIndex].binding);
                if(bindings.some(binding=>!Number.isSafeInteger(binding)))return null;
                const signature=stableKey([part.datatype,...bindings]);
                if(!holes.has(signature)){
                    const id=ref('h'+holes.size);
                    holes.set(signature,id);
                    wires.push({id,type:'proof-schema.hole',datatype:part.datatype});
                }
                const owner=nodeId(index),hole=holes.get(signature);
                wires.push(field==='slots'?
                    {id:ref('s'+index+'_'+partIndex),type:'proof-schema.slot',owner,role:part.role,hole}:
                    {id:ref('p'+index+'_'+partIndex),type:'proof-schema.port',owner,direction:part.direction,ordinal:part.ordinal,hole});
            }
        }
    }
    return serializeCircuit(wires);
}

function readTemplate(template){
    const {wires}=parseSop(template);
    if(!wires.length||wires.length>1024)return null;
    const only=(wire,keys)=>Object.keys(wire).every(key=>key==='id'||key==='type'||keys.includes(key));
    const text=value=>typeof value==='string'&&value.length>0;
    const shapes=[],slots=[],ports=[],holes=new Map();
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
        }else if(wire.type==='proof-schema.port'&&only(wire,['owner','direction','ordinal','hole'])&&
            typeof wire.owner?.$ref==='string'&&['input','output'].includes(wire.direction)&&
            Number.isSafeInteger(wire.ordinal)&&wire.ordinal>=0&&typeof wire.hole?.$ref==='string'){
            ports.push(wire);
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
    for(const wire of [...slots,...ports]){
        const owner=wire.owner.$ref,hole=wire.hole.$ref,key=stableKey([owner,wire.role??null,wire.direction??null,wire.ordinal??null]);
        if(!owners.has(owner)||!holes.has(hole)||owned.has(key)||
            wire.type==='proof-schema.port'&&owners.get(owner).kind==='premise')return null;
        references.add(hole);
        owned.add(key);
    }
    if(references.size!==holes.size)return null;
    return {shapes,slots,ports,holes};
}

// Match a learned SOP description against a separately checked witness.
// This function cannot add premises or select/execute a tool.
export function recognizesWitness(template,nodes){
    if(!nodes?.length||typeof template!=='string'||template.length>65536)return false;
    try{
        const checked=readTemplate(template);
        if(!checked)return false;
        const {shapes,slots,ports,holes}=checked;
        if(shapes.length!==nodes.length||slots.length!==nodes.reduce((n,node)=>n+node.slots.length,0)||
            ports.length!==nodes.reduce((n,node)=>n+node.ports.length,0))return false;
        const bindings=new Map();
        function checkPart(found,part){
            if(!found||!Number.isSafeInteger(part.binding))return false;
            const key=found.hole.$ref;
            if(holes.get(key)!==part.datatype||
                bindings.has(key)&&!same(bindings.get(key),[part.binding,part.value]))return false;
            bindings.set(key,[part.binding,part.value]);
            return true;
        }
        return shapes.every((shape,index)=>{
            const node=nodes[index];
            return shape.id.$ref==='n'+index&&shape.concept===node.concept&&shape.kind===node.kind&&
                shape.polarity===node.polarity&&same(shape.needs,node.children.map(child=>'n'+child))&&
                node.slots.every(part=>checkPart(slots.find(row=>row.owner.$ref===shape.id.$ref&&row.role===part.role),part))&&
                node.ports.every(part=>checkPart(ports.find(row=>row.owner.$ref===shape.id.$ref&&row.direction===part.direction&&
                    row.ordinal===part.ordinal),part));
        });
    }catch{return false;}
}


/** Bounded deterministic search-order hint. A compatible prefix is only a
 * suggestion about which equal-cost branch to explore first. */
export function compileProofSchemeHint(templates){
    if(!Array.isArray(templates)||templates.length>8||templates.some(text=>typeof text!=='string'||text.length>65536)||
        templates.reduce((total,text)=>total+text.length,0)>131072)
        throw TypeError('Expected a bounded collection of proof schemes');
    const compiled=templates.map(text=>{
        const {shapes,slots,ports,holes}=readTemplate(text)??{};
        if(!shapes)throw TypeError('Invalid proof scheme');
        const byId=new Map(shapes.map(node=>[node.id.$ref,{...node,slots:new Map(),ports:new Map()}]));
        for(const slot of slots)byId.get(slot.owner.$ref).slots.set(slot.role,slot.hole.$ref);
        for(const port of ports)byId.get(port.owner.$ref).ports.set(port.direction+':'+port.ordinal,port.hole.$ref);
        return {root:shapes[0].id.$ref,byId,holes};
    });
    return Object.freeze({name:'checked-proof-scheme-prefix',score(shape){
        const nodes=shape?.nodes;
        if(!Array.isArray(nodes)||!nodes.length||nodes.length>32)return 0;
        let fields=0;
        for(const node of nodes){
            if(!Array.isArray(node?.children)||node.children.length>32||
                !Array.isArray(node.slots)||!Array.isArray(node.ports))return 0;
            fields+=node.slots.length+node.ports.length;
            if(fields>256)return 0;
            for(const child of node.children)
                if(!Number.isSafeInteger(child)||child<0||child>=nodes.length)return 0;
            for(const parts of [node.slots,node.ports])for(const part of parts)
                if(!part||typeof part.datatype!=='string'||!Number.isSafeInteger(part.binding)||part.binding<0)return 0;
        }
        let best=0,remainingVisits=512,exhausted=false;
        for(const template of compiled){
            const bindings=new Map();
            let planned=0,observed=0;
            function bind(hole,part){
                if(template.holes.get(hole)!==part.datatype||
                    bindings.has(hole)&&bindings.get(hole)!==part.binding)return false;
                bindings.set(hole,part.binding);
                return true;
            }
            function match(index,id){
                if(remainingVisits===0){
                    exhausted=true;
                    return false;
                }
                remainingVisits--;
                const candidate=nodes[index],expected=template.byId.get(id);
                if(!candidate||!expected||candidate.concept!==expected.concept||candidate.polarity!==expected.polarity)return false;
                const active=candidate.kind==='pure'||candidate.kind==='read';
                if(!active&&candidate.kind!=='pending'&&candidate.kind!=='observed')return false;
                if(active&&(candidate.kind!==expected.kind||candidate.slots.length!==expected.slots.size||
                    candidate.ports.length!==expected.ports.size||candidate.children.length!==expected.needs.length))return false;
                if(!candidate.slots.every(part=>bind(expected.slots.get(part.role),part))||
                    !candidate.ports.every(part=>bind(expected.ports.get(part.direction+':'+part.ordinal),part)))return false;
                if(active)planned++;
                else if(candidate.kind==='observed')observed++;
                return !active||candidate.children.every((child,i)=>match(child,expected.needs[i]));
            }
            if(match(0,template.root)&&planned>0)best=Math.max(best,planned*64+observed);
            if(exhausted)return 0;
        }
        return best;
    }});
}
