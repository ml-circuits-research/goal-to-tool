import {parseSop,validateWires} from '../sop.mjs';
import {isGround,isRef} from '../terms.mjs';

const fields=Object.fromEntries([['feature','string'],['weight','number']].map(([key,type])=>[key,{type,required:true}]));
const schema={'intuition.plan-weight':{open:false,fields}};
const features=new Set(['calls','ready','reads','groundedInputs','observedPremises','observedRoles']);
const ready=({depends,args})=>depends.length===0&&Object.values(args).every(value=>!isRef(value)&&isGround(value));

export function planFeatures(plan,catalog) {
    const premises=plan.nodes.flatMap(node=>node.support??[]);
    const observedRoles=new Set();
    function visit(proof) {
        if(proof.kind==='fact') {
            for(const [role,value]of Object.entries(proof.wanted))
                if(catalog.facts.get(proof.wanted.concept)?.slots[role]&&isGround(value))
                    observedRoles.add(proof.fact+'/'+role);
        }
        for(const child of proof.children??[])visit(child);
    }
    visit(plan.proof);
    return Object.freeze({
        calls:plan.nodes.length,ready:plan.nodes.filter(ready).length,
        reads:plan.nodes.filter(node=>node.tool.kind==='read').length,
        groundedInputs:plan.nodes.reduce((n,node)=>n+Object.values(node.args).filter(value=>!isRef(value)&&isGround(value)).length,0),
        observedPremises:new Set(premises).size,observedRoles:observedRoles.size
    });
}

/** An additive structural profile scores only feasible plans. It cannot add a
 * premise, change a cost, invoke a tool, or see a provider/domain name. */
export function compilePlanIntuition(source,{name='declared-plan-structure'}={}) {
    if(typeof source!=='string'||source.length>4096||typeof name!=='string'||!name||name.length>100)
        throw TypeError('Expected bounded plan ranking policy');
    const {wires}=parseSop(source);
    if(!wires.length||validateWires(wires,schema).length||
        new Set(wires.map(row=>row.feature)).size!==wires.length||
        wires.some(row=>!features.has(row.feature)||!Number.isFinite(row.weight)||Math.abs(row.weight)>100))
        throw TypeError('Invalid plan ranking policy');
    return Object.freeze({name,policy:source,score(values) {
        return wires.reduce((total,{feature,weight})=>total+weight*values[feature],0);
    }});
}
