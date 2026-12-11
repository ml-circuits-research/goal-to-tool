import {isVar,walk} from './terms.mjs';

const scalar=value=>typeof value==='string'||typeof value==='boolean'||Number.isFinite(value);

// The planner's fresh variable names are used internally to reconstruct links.
// Neither those names nor grounded values leave the projection.
export function projectBranchShape(branch,catalog){
    if(branch.tree.size+branch.pending.length>32||branch.pending.some(item=>item.guards))return null;
    const pending=new Map(branch.pending.map(item=>[item.path,item.wanted]));
    const nodes=[],links=new Map();
    let fields=0;

    function origin(part){
        const parent=links.get(part);
        if(!parent)return part;
        const head=origin(parent);
        links.set(part,head);
        return head;
    }
    function join(left,right){
        const a=origin(left),b=origin(right);
        if(a.datatype!==b.datatype)throw Error('Incompatible branch binding type');
        if(a!==b)links.set(b,a);
    }
    const variables=new Map();
    function represent(term,datatype){
        const type=catalog.types.get(datatype),value=walk(term,branch.env);
        if(!type||!['primitive','scalar'].includes(type.kind)||++fields>256||!isVar(value)&&!scalar(value))
            throw Error('Unsupported branch term');
        const part={datatype,grounded:!isVar(value)};
        if(isVar(term)){
            if(variables.has(term.$var))join(variables.get(term.$var),part);
            else variables.set(term.$var,part);
        }
        return part;
    }
    function visit(path,incoming){
        if(nodes.length>=32)throw Error('Branch projection size exceeded');
        const entry=branch.tree.get(path);
        if(entry&&entry.kind!=='fact'&&entry.kind!=='tool')throw Error('Unsupported branch rule');
        const active=entry?.kind==='tool',tool=entry?.tool,instance=entry?.instance;
        if(active&&(!['read','pure'].includes(tool.kind)||tool.executable||instance.locals.length||
            instance.outputs.some(port=>port.scope!=='call')))throw Error('Unsupported branch provider');
        const pattern=active?instance.promise:incoming??entry?.wanted??pending.get(path);
        if(!pattern||typeof pattern.concept!=='string'||pattern.polarity&&pattern.polarity!=='positive')
            throw Error('Unsupported branch obligation');
        const schema=catalog.facts.get(pattern.concept);
        const slots=Object.entries(pattern).filter(([role])=>role!=='concept'&&role!=='polarity')
            .sort(([a],[b])=>a.localeCompare(b)).map(([role,term])=>{
                if(active&&!isVar(term))throw Error('Unsupported contract constant');
                const part=represent(term,schema?.slots[role]?.datatype);
                part.role=role;
                const need=incoming?.[role];
                if(active&&isVar(need))join(part,represent(need,part.datatype));
                return part;
            });
        if(active&&incoming&&Object.keys(incoming).some(role=>role!=='concept'&&role!=='polarity'&&
            !Object.hasOwn(pattern,role)))throw Error('Unsupported additional requirement');
        const node={concept:pattern.concept,polarity:pattern.polarity??'positive',
            kind:active?tool.kind:entry?'observed':'pending',cost:active?tool.cost:0,slots,ports:[],children:[]};
        const index=nodes.push(node)-1;
        if(active){
            for(const [direction,ports] of [['input',instance.params],['output',instance.outputs]]){
                for(const [ordinal,port] of ports.entries()){
                    const part=represent(port.term,port.datatype);
                    part.direction=direction;
                    part.ordinal=ordinal;
                    node.ports.push(part);
                }
            }
            node.children=entry.paths.map((child,offset)=>visit(child,instance.needs[offset]));
        }
        return index;
    }
    try{
        visit('root');
        const identities=new Map();
        for(const node of nodes)for(const part of [...node.slots,...node.ports]){
            const group=origin(part);
            if(!identities.has(group))identities.set(group,identities.size);
            part.binding=identities.get(group);
            Object.freeze(part);
        }
        for(const node of nodes){
            Object.freeze(node.slots);
            Object.freeze(node.ports);
            Object.freeze(node.children);
            Object.freeze(node);
        }
        return Object.freeze({lower:branch.lower,nodes:Object.freeze(nodes)});
    }catch{return null;}
}
