import {parseSop,validateWires} from '../../lib/sop.mjs';
import {fragmentSchemas} from './schema.mjs';

/** Decode closed provider-free fragment syntax. Consumers check port semantics. */
export function readFragmentArchive(source,{maxOperations=5}={}){
    if(typeof source!=='string'||source.length>512000)throw Error('Oversized fragment declarations');
    const {wires}=parseSop(source);
    if(wires.length>2048)throw Error('Large fragment library');
    const ids=new Map(wires.map(row=>[row.id.$ref,row]));
    if(ids.size!==wires.length)throw Error('Duplicate fragment wire');
    const get=(value,type)=>{
        const row=ids.get(value?.$ref);
        if(row?.type!==type)throw Error('Invalid fragment reference');
        return row;
    };
    const issues=validateWires(wires,fragmentSchemas);
    if(issues.length)throw Error(issues[0]);
    for(const row of wires){
        if(!row.type.startsWith('fragment.'))throw Error('Unexpected fragment wire');
        if(row.type!=='fragment.pattern')get(row.owner,'fragment.pattern');
    }
    const accounted=new Set();
    const archive=wires.filter(row=>row.type==='fragment.pattern').map(root=>{
        if(root.wireType!=='semantic-goal.query'||!Number.isSafeInteger(root.checks)||root.checks<1)
            throw Error('Invalid fragment provenance');
        const owned=wires.filter(row=>row.owner?.$ref===root.id.$ref);
        if(owned.length>40)throw Error('Exceeded fragment extent');
        const slots=owned.filter(row=>row.type==='fragment.slot').map(({id,role,kind,literal})=>{
            accounted.add(id.$ref);
            return {role,kind,...(literal!==undefined&&{literal})};
        });
        if(new Set(slots.map(slot=>slot.role)).size!==slots.length)throw Error('Duplicate capture');
        const visited=new Set();
        function step(id){
            const row=get(id,'fragment.step');
            if(row.owner.$ref!==root.id.$ref||visited.has(row.id.$ref)||visited.size>=maxOperations)
                throw Error('Invalid fragment operation');
            visited.add(row.id.$ref);accounted.add(row.id.$ref);
            const ports=owned.filter(port=>port.type==='fragment.port'&&port.step?.$ref===row.id.$ref);
            if(new Set(ports.map(port=>port.name)).size!==ports.length)throw Error('Invalid fragment port arity');
            const args=Object.fromEntries(ports.map(port=>{
                if(Boolean(port.from)===Boolean(port.capture))throw Error('Invalid fragment argument');
                accounted.add(port.id.$ref);
                return [port.name,port.capture?{role:port.capture}:step(port.from)];
            }));
            return {effect:row.effect,args};
        }
        const expression=step(root.entry);
        if(visited.size<2)throw Error('Expected connected learned method');
        accounted.add(root.id.$ref);
        return {id:root.id.$ref,shape:{type:root.wireType,slots},expression,output:root.output,checks:root.checks};
    });
    if(accounted.size!==wires.length)throw Error('Orphan fragment wire');
    return archive;
}
