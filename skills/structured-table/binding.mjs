import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {accepts,name,selectedTable} from './source.mjs';
import {matchingRows} from './query.mjs';

const fields=(wire,key)=>wire.slots.filter(slot=>slot.key===key);
const single=(wire,key)=>fields(wire,key).length===1 ? fields(wire,key)[0] : undefined;
const fits=(wire,allowed)=>wire && wire.slots.every(slot=>allowed.includes(slot.key));
const concept=wire=>typeof wire?.attrs.concept==='string' ? name(wire.attrs.concept):null;
const is= (wire,key,kind,value)=>single(wire,key)?.kind===kind && single(wire,key)?.value===value;
const present=wire=>!fields(wire,'tense').length||is(wire,'tense','enum','present')||
    single(wire,'tense')?.value==='present';
const spokenRead=new Set(['show','list','tell','know']);

function typed(field,column) {
    if(!field||!['string','integer'].includes(field.kind)) return undefined;
    let value=field.value;
    if(column.type==='integer'&&(field.kind==='integer'||/^-?(?:0|[1-9][0-9]*)$/u.test(value))) value=Number(value);
    if(column.type==='boolean'&&['true','false'].includes(value)) value=value==='true';
    return accepts(column.type,value)?value:undefined;
}

export function bindTableQuery(sop,table) {
    if(!selectedTable(table)||typeof sop!=='string'||sop.length>4096) return null;
    const parsed=checkSemanticGoal(sop);
    if(!parsed.ok||parsed.wires.length>7||
        parsed.wires.some(row=>row.slots.some(({key})=>key==='source'||key==='location')))
        return null;
    const all=new Map(parsed.wires.map(row=>[row.id,row]));
    const used=new Set();
    const take=field=>{
        const wire=field?.kind==='ref'?all.get(field.value.$ref):undefined;
        if(!wire||used.has(wire.id)||wire.type!=='semantic-goal.query') return null;
        used.add(wire.id);
        return wire;
    };
    const filterColumns=table.schema.filter(col=>col.bind===true);
    const candidates=table.schema.filter(col=>col.access!=='private');
    const column=value=>typeof value==='string'?candidates.find(col=>col.aliases.includes(name(value))):undefined;
    const filters=[],projections=[];
    let ambiguous;
    const literal=(field,requestedColumn)=>{
        if(field?.kind==='string'&&!requestedColumn&&column(field.value)) return false;
        const choices=(requestedColumn?[requestedColumn]:filterColumns).flatMap(candidate=>{
            const value=typed(field,candidate);
            if(!candidate.bind||value===undefined) return [];
            const filter={column:candidate.id,equals:value};
            return matchingRows(table,{filters:[filter]}).length?[filter]:[];
        });
        if(!choices.length||choices.length>4||choices.length>1&&ambiguous) return false;
        if(choices.length>1) ambiguous=choices;
        else filters.push(choices[0]);
        return true;
    };
    const byIdentity=field=>{
        const identity=candidates.find(col=>col.id===table.identity);
        return identity&&literal(field,identity);
    };
    const quantity=wire=>{
        const value=single(wire,'quantity');
        return !value ? 'unspecified' : value.kind==='atom'&&['asked','all','several'].includes(value.value)
            ? value.value : null;
    };
    const record=function(wire) {
        if(!fits(wire,['concept','property','name','manner','quantity'])||concept(wire)!==table.record||
            !quantity(wire)||fields(wire,'name').length>1) return false;
        const identity=single(wire,'name');
        if(identity&&!byIdentity(identity)) return false;
        for(const field of [...fields(wire,'property'),...fields(wire,'manner')]){
            if(field.kind==='ref'){
                const restriction=take(field);
                if(!fits(restriction,['concept','theme','tense'])||concept(restriction)!=='have'||!present(restriction))
                    return false;
                const argument=take(single(restriction,'theme'));
                if(!fits(argument,['concept','property','quantity'])) return false;
                const col=column(argument.attrs.concept);
                const values=[...fields(argument,'property'),...fields(argument,'quantity')];
                if(!col||values.length!==1||!literal(values[0],col)) return false;
            } else if(!literal(field)) return false;
        }
        return true;
    };
    let root=all.get(parsed.root);
    used.add(root.id);
    if(spokenRead.has(concept(root))){
        if(!['semantic-goal.task','semantic-goal.query'].includes(root.type)||
            !fits(root,['concept','agent','theme','recipient','polarity','tense'])||
            !is(root,'agent','atom','assistant')||!present(root)||
            fields(root,'recipient').length&&!is(root,'recipient','atom','user')||
            fields(root,'polarity').length&&single(root,'polarity')?.value!=='asked')return null;
        root=take(single(root,'theme'));
    }
    if(root?.type!=='semantic-goal.query') return null;
    const target=column(root.attrs.concept);
    let op;
    if(concept(root)==='have'&&fits(root,['concept','tense','agent','theme'])&&present(root)&&
        is(root,'agent','atom','user')){
        const child=take(single(root,'theme'));
        if(!record(child)||quantity(child)!=='asked') return null;
        op='count';
    } else if(concept(root)===table.record) {
        const requested=fields(root,'property').filter(field=>field.kind==='string'&&column(field.value));
        if(requested.some(field=>filterColumns.some(col=>
            matchingRows(table,{filters:[{column:col.id,equals:field.value}]}).length))) return null;
        for(const field of requested) projections.push(column(field.value).id);
        const scoped={...root,slots:root.slots.filter(field=>!requested.includes(field))};
        if(!record(scoped)) return null;
        op=quantity(root)==='asked'?'count':projections.length&&quantity(root)==='unspecified'?'cell':'list';
    } else if(target&&fits(root,['concept','property','possessor','topic','theme','agent','manner','quantity','tense'])&&present(root)){
        const role=root.slots.filter(field=>!['concept','quantity','tense'].includes(field.key));
        const argument=role.find(field=>['possessor','topic'].includes(field.key));
        if(argument&&role.length===1) {
            if(argument.kind==='ref'){
                if(!record(take(argument))) return null;
            } else if(!byIdentity(argument)) return null;
        } else if(role.length===1&&role[0].key==='property'){
            const relative=take(role[0]);
            if(!fits(relative,['concept','agent','tense'])||concept(relative)!=='have'||!present(relative)||
                !byIdentity(single(relative,'agent'))) return null;
        } else if(role.length===2&&is(root,'manner','atom','asked')) {
            if(!byIdentity(single(root,'theme'))) return null;
        } else if(role.length===2&&is(root,'theme','atom','asked')) {
            if(!byIdentity(single(root,'agent'))) return null;
        } else return null;
        projections.push(target.id);
        const number=quantity(root);
        if(!number||number==='asked') return null;
        op=number==='unspecified'?'cell':'list';
    } else return null;
    if(used.size!==all.size||filters.length+(ambiguous?1:0)<1||filters.length>6||
        (op==='count'&&projections.length)||new Set(projections).size!==projections.length||
        projections.length>4||op==='cell'&&projections.length!==1) return null;
    if(op==='list'&&!projections.length) projections.push(table.identity);
    if(ambiguous){
        const alternatives=ambiguous.filter(option=>matchingRows(table,{filters:[...filters,option]}).length);
        if(!alternatives.length) return null;
        if(alternatives.length===1) filters.push(alternatives[0]);
        else return {op,columns:projections,filters,alternatives,selectedOnly:true,schemaBinding:true};
    }
    return {op,columns:projections,filters,selectedOnly:true,schemaBinding:true};
}
