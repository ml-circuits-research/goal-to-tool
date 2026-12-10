import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {accepts,name,selectedTable} from './source.mjs';

const only = (wire,keys) => wire && wire.slots.every(slot=>keys.includes(slot.key));
const slot = (wire,key) => wire.slots.find(field=>field.key===key);
const slots = (wire,key) => wire.slots.filter(field=>field.key===key);
const textOf = field => field?.kind==='string' ? field.value : null;
const noun = value => typeof value==='string' ? name(value) : '';
const roles=['source','location'];

function sourceName(field,wires,used) {
    if(field.kind==='string') return field.value;
    if(field.kind!=='ref') return null;
    const wire=wires.get(field.value.$ref);
    if(!only(wire,['concept','property','name'])||wire.type!=='semantic-goal.query'||used.has(wire.id)) return null;
    const properties=[...slots(wire,'property'),...slots(wire,'name')];
    if(properties.length>1||properties.some(value=>value.kind!=='string')) return null;
    used.add(wire.id);
    return [...properties.map(value=>value.value),wire.attrs.concept].join(' ');
}


export function tableQuery(sop,table,{allowSelectedSource=false}={}) {
    if(!selectedTable(table)||typeof sop!=='string'||sop.length>4096) return null;
    const checked=checkSemanticGoal(sop);
    if(!checked.ok||checked.wires.length>10) return null;
    const wires=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const root=wires.get(checked.root);
    if(!['semantic-goal.query','semantic-goal.task'].includes(root?.type)) return null;
    const used=new Set([root.id]);
    const rootConcept=noun(root.attrs.concept);
    const scoped=roles.flatMap(role=>slots(root,role));
    const selectedOnly=scoped.length===0;
    if(scoped.length>1||selectedOnly&&allowSelectedSource!==true) return null;
    if(!selectedOnly){
        const source=noun(sourceName(scoped[0],wires,used));
        if(![noun(table.id),noun(table.title)].includes(source)) return null;
    }
    const byRef=field=>field?.kind==='ref' ? wires.get(field.value.$ref) : null;
    let subject=root;
    let extraFilter;
    if(rootConcept==='list'){
        const agent=slots(root,'agent'), theme=slots(root,'theme');
        if(!only(root,['concept','agent','theme',...roles])||agent.length!==1||agent[0].kind!=='atom'||
            agent[0].value!=='assistant'||theme.length!==1) return null;
        subject=byRef(theme[0]);
    } else if(rootConcept==='be'||rootConcept==='have'){
        const agents=slots(root,'agent'), themes=slots(root,'theme');
        if(root.type!=='semantic-goal.query'||!only(root,['concept','agent','tense','theme',...roles])||
            slot(root,'tense')?.value!=='present'||agents.length!==1||
            (rootConcept==='have'?themes.length!==1:themes.length!==0)) return null;
        subject=byRef(agents[0]);
        extraFilter=themes[0];
        if(extraFilter&&extraFilter.kind!=='ref') return null;
    }
    if(!only(subject,['concept','property','possessor','quantity',...(subject===root?roles:[])])||
        subject.type!=='semantic-goal.query'||subject!==root&&used.has(subject.id)) return null;
    used.add(subject.id);
    const column=concept=>table.schema.find(item=>item.access!=='private'&&item.aliases.includes(noun(concept)));
    const concept=noun(subject.attrs.concept);
    if(subject!==root&&concept!==table.record) return null;
    const properties=slots(subject,'property');
    const requested=properties.filter(value=>value.kind==='string').map(value=>column(value.value));
    const filters=[];
    const refs=properties.filter(value=>value.kind==='ref');
    if(requested.length+refs.length!==properties.length||requested.some(value=>!value)) return null;
    for(const value of [...refs,...(extraFilter?[extraFilter]:[])]){
        const wire=wires.get(value.value.$ref);
        if(!only(wire,['concept','property','quantity','minimum','maximum'])||
            !['semantic-goal.query','semantic-goal.constraint'].includes(wire.type)||used.has(wire.id)) return null;
        const field=column(wire.attrs.concept);
        if(!field) return null;
        used.add(wire.id);
        const literal=slots(wire,'property');
        const numeric=slot(wire,'quantity');
        const minimum=slot(wire,'minimum');
        const maximum=slot(wire,'maximum');
        if(minimum||maximum) {
            if(field.type!=='integer'||numeric||literal.length) return null;
            const min=minimum ? Number(minimum.value) : undefined, max=maximum ? Number(maximum.value) : undefined;
            if(minimum&&!Number.isSafeInteger(min)||maximum&&!Number.isSafeInteger(max)||min>max) return null;
            filters.push({column:field.id,minimum:min,maximum:max});
        } else {
            if(literal.length+Number(Boolean(numeric))!==1) return null;
            let expected=numeric?.kind==='integer'?Number(numeric.value):textOf(literal[0]);
            if(field.type==='boolean'&&['true','false'].includes(expected)) expected=expected==='true';
            if(field.type==='integer'&&typeof expected==='string'&&/^-?(?:0|[1-9][0-9]*)$/u.test(expected))
                expected=Number(expected);
            if(!accepts(field.type,expected)) return null;
            filters.push({column:field.id,equals:expected});
        }
    }
    const owners=slots(subject,'possessor');
    if(owners.length>1) return null;
    if(owners.length){
        const [owner]=owners;
        let value=textOf(owner);
        if(owner.kind==='ref'){
            const wire=wires.get(owner.value.$ref);
            if(!only(wire,['concept','name'])||wire.type!=='semantic-goal.query'||used.has(wire.id)) return null;
            const names=slots(wire,'name');
            if(names.length>1||names.length&&noun(wire.attrs.concept)!==table.record) return null;
            value=names.length?textOf(names[0]):wire.attrs.concept;
            used.add(wire.id);
        }
        if(!accepts('text',value)) return null;
        filters.push({column:table.identity,equals:value});
    }
    if(used.size!==wires.size||filters.length>8) return null;
    const quantity=slot(subject,'quantity');
    if(quantity&&(quantity.kind!=='atom'||!['asked','all','several'].includes(quantity.value))) return null;
    const op=quantity?.value==='asked'?'count':owners.length?'cell':'list';
    if(concept!==table.record){
        const target=column(concept);
        if(!target||requested.length||op==='count') return null;
        requested.push(target);
    }
    if(op==='count'&&(requested.length||owners.length||rootConcept==='list')) return null;
    if(op==='cell'&&(requested.length!==1||quantity)) return null;
    if(op==='list'&&!requested.length) requested.push(table.schema.find(col=>col.id===table.identity));
    if(new Set(requested).size!==requested.length||requested.length>4) return null;
    const query={op,columns:requested.map(item=>item.id),filters,selectedOnly};
    if(selectedOnly&&(subject!==root||op!=='cell'||filters.length!==1||
        query.columns[0]===table.identity||matchingRows(table,query).length!==1)) return null;
    return query;
}

export function matchingRows(table, query) {
    if(query.alternatives){
        const ids=new Set(query.alternatives.flatMap(option=>
            matchingRows(table,{filters:[...query.filters,option]}).map(row=>row.id)));
        return table.rows.filter(row=>ids.has(row.id));
    }
    return table.rows.filter(row=>query.filters.every(filter=>{
        const value=row.cells[filter.column];
        if(Object.hasOwn(filter,'equals')) {
            return typeof value==='string'&&typeof filter.equals==='string' ?
                name(value)===name(filter.equals) : value===filter.equals;
        }
        return (filter.minimum===undefined||value>=filter.minimum) &&
            (filter.maximum===undefined||value<=filter.maximum);
    }));
}
