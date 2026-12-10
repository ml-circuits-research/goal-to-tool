import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {createTableSource,groundTableQuery} from '../structured-table/index.mjs';
import {selectedTable} from '../structured-table/source.mjs';

export const featureCount=32;
const projectedRoles=new Set(['theme','property','concept','name','quantity','possessor','agent','recipient','location']);
const reserved=/\b(?:at least|at most|less than|greater than|no more than|more than|fewer than|higher than|lower than|highest|lowest|largest|smallest|earliest|latest|maximum|minimum|average|sum|instead of|except|without|either|neither|or)\b/iu;
const tokenize=text=>String(text??'').normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)??[];
const normalize=value=>tokenize(value).join(' ');
const includes=(text,term)=>!!term&&(' '+text+' ').includes(' '+term+' ');
const stops=new Set(['a','an','the','of','to','is','are','was','were','for','that','with','what','which','who','where','when','how','many','in']);
const distinctive=words=>new Set(words.filter(word=>!stops.has(word)).map(word=>word.length>3?word.replace(/s$/u,''):word));
const overlap=(a,b)=>[...a].filter(word=>b.has(word)).length/Math.max(1,a.size);
const common=(a,b)=>{let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;return i/Math.max(1,a.length,b.length);};
const sig=x=>1/(1+Math.exp(-x));
const marker=index=>'wikisql-field-'+(index+1);
export const fieldIndex=id=>Number(id.slice('wikisql-field-'.length))-1;
const compare=(a,b)=>typeof a==='string'&&typeof b==='string'?a.normalize('NFC').trim().toLowerCase()===b.normalize('NFC').trim().toLowerCase():a===b;
const pureString=value=>typeof value==='string'&&value.trim()&&value.length<=160&&!/[\u0000-\u001f\u007f]/u.test(value);

export async function wikiTable(raw) {
    if (!raw) return {reason:'missing-table'};
    if (raw.header.length>23 || raw.rows.length>256 || !raw.rows.length)
        return {reason:'bounded-table-size'};
    if (raw.header.some(label=>!pureString(label)) ||
        new Set(raw.header.map(label=>label.normalize('NFC').trim().toLowerCase())).size!==raw.header.length)
        return {reason:'ambiguous-or-unusable-schema'};
    const columns=raw.header.map((label,index)=>({id:marker(index),label,terms:[marker(index)],
        type:raw.types[index]==='real'?'integer':'text',bind:true}));
    const rows=[];
    for (const [index,original] of raw.rows.entries()){
        if (original.length!==columns.length) return {reason:'incomplete-row'};
        const values=original.map((value,i)=>columns[i].type==='integer'&&String(value).trim()!==''?Number(value):value);
        if (values.some((value,i)=>columns[i].type==='integer'?!Number.isSafeInteger(value):!pureString(value)))
            return {reason:'unsupported-scalar'};
        rows.push({id:'row-'+index,cells:Object.fromEntries(columns.map((column,i)=>[column.id,values[i]]))});
    }
    let identity=columns.find(column=>column.type==='text');
    if (!identity){
        identity={id:'transport-identity',label:'Transport identity',type:'text'};
        columns.push(identity);
        for (const row of rows) row.cells[identity.id]=row.id;
    }
    try{
        return {table:await createTableSource({id:raw.id,title:'Selected table',record:'row',
            identity:identity.id,columns,rows})};
    }catch{return {reason:'unusable-table'};}
}

function labelsOf(reading,text) {
    if (reading?.error||reading?.unread?.length||reading?.goals?.length!==1||
        !text||!/[?]$/u.test(text)&&!/^(?:list|give|show|name|what|who|which|where|when|how)\b/iu.test(text.trim()))
        return {reason:'incomplete-or-nonquery-reading'};
    if (reserved.test(text)||/\b(?:not|never)\b|n['’]t\b|[?]\s*\S/iu.test(text))
        return {reason:'explicit-comparison-or-other-scope'};
    const checked=checkSemanticGoal(reading.goals[0]);
    const root=checked.wires.find(wire=>wire.id===checked.root);
    if (!checked.ok||checked.wires.length>12||
        !['semantic-goal.query','semantic-goal.info','semantic-goal.task'].includes(root?.type)||
        root?.type==='semantic-goal.task'&&!['show','list','give','name'].includes(root.attrs.concept))
        return {reason:'no-checked-public-query'};
    const blocked=new Set(['modality','polarity','exception','concession','condition','given','depends','either','minimum','maximum']);
    if (checked.wires.some(wire=>wire.slots.some(slot=>blocked.has(slot.key)&&!(slot.key==='polarity'&&slot.value==='asked'))))
        return {reason:'unpreserved-semantic-constraint'};
    const atoms=[],asked=[],concept=normalize(root.attrs.concept);
    for (const wire of checked.wires){
        const refName=wire.slots.filter(slot=>slot.key==='name'&&slot.kind==='string').map(slot=>slot.value).join(' ');
        if(refName) atoms.push({value:refName,role:'name'});
        const asks=wire.slots.some(slot=>slot.kind==='atom'&&slot.value==='asked'&&slot.key!=='polarity');
        for(const slot of wire.slots)
            if(projectedRoles.has(slot.key)&&['string','integer'].includes(slot.kind)){
                atoms.push({value:slot.value,role:slot.key});
                if(asks||wire===root&&(slot.key==='concept'||slot.key==='property')) asked.push(slot.value);
            }
    }
    if (!atoms.length) return {reason:'missing-semantic-literals'};
    return {concept,atoms,asked,checked,root};
}

function numericLiteral(value,text) {
    if (!Number.isSafeInteger(value)) return false;
    return (text.match(/[-+]?\p{N}+(?:[.,]\p{N}+)*/gu)??[]).some(raw=>Number(raw.replaceAll(',',''))===value);
}
function matchingValue(atom,value,text,question) {
    if (typeof value==='number') return Number(atom.value)===value&&String(atom.value).trim()!==''&&numericLiteral(value,question);
    const term=normalize(value);
    return term.length>=2&&normalize(atom.value)===term&&includes(text,term);
}
function wordsFor(candidates){return distinctive(candidates.flatMap(tokenize));}

export function candidatePlans(reading,question,table) {
    if (!selectedTable(table)) return {reason:'unselected-table',candidates:[]};
    const analysis=labelsOf(reading,question);
    if (analysis.reason) return {...analysis,candidates:[]};
    const {atoms,asked,concept,root}=analysis;
    const text=normalize(question), questionWords=tokenize(question);
    const lexical=distinctive(questionWords), first=distinctive(questionWords.slice(0,7));
    const semantic=wordsFor(atoms.map(atom=>atom.value)), goal=wordsFor(asked);
    const whCount=/^\s*how many\b/iu.test(question), countConcept=concept==='count'||concept==='number';
    const countAsked=root.attrs.quantity==='asked';
    const fields=table.schema.filter(column=>column.access==='public'&&column.id.startsWith('wikisql-field-'));
    const filters=[];
    for(const column of fields){
        const distinct=[];
        for(const row of table.rows){
            const value=row.cells[column.id];
            if(distinct.some(known=>compare(known,value)))continue;
            distinct.push(value);
            const anchor=atoms.find(atom=>matchingValue(atom,value,text,question));
            if(!anchor)continue;
            filters.push({column:column.id,equals:value,anchor:anchor.role,field:column,
                matches:table.rows.filter(entry=>compare(entry.cells[column.id],value)).length});
        }
    }
    if(filters.length>16) return {reason:'too-many-grounded-value-roles',candidates:[]};
    if(new Set(filters.map(filter=>normalize(filter.equals))).size>1)
        return {reason:'more-than-one-restriction-value',candidates:[]};
    const proposals=[];
    for(const operation of ['list','count']){
        if(operation==='count'&&!whCount&&!countConcept&&!countAsked) continue;
        for(const column of operation==='list'?fields:[null]){
            const heading=normalize(column?.label), columnWords=wordsFor([heading]);
            for(const filter of filters.length?filters:[null]){
                if(column&&filter?.column===column.id) continue;
                const filterTerm=normalize(filter?.field.label), filterWords=wordsFor([filterTerm]);
                const value=normalize(filter?.equals), valuePosition=value?text.indexOf(value):-1;
                const beforeValue=wordsFor([valuePosition>=0?text.slice(0,valuePosition):'']);
                const removeValue=wordsFor([text.replace(value,'')]);
                const selectedHeadingPosition=heading?text.indexOf(heading):-1;
                const matches=filter?.matches??table.rows.length;
                const features=[
                    Number(column!==null),Number(whCount),Number(countConcept),Number(countAsked),
                    Number(operation==='count'&&whCount),Number(operation==='count'&&(countConcept||countAsked)),
                    Number(includes(text,heading)),overlap(columnWords,lexical),overlap(columnWords,first),
                    overlap(columnWords,goal),overlap(columnWords,semantic),Number(heading!==''&&heading===concept),
                    Math.max(0,...asked.map(item=>common(heading,normalize(item)))),
                    Number(selectedHeadingPosition>=0&&valuePosition>=0&&selectedHeadingPosition<valuePosition),
                    overlap(columnWords,beforeValue),Number(Boolean(filter)),Number(filters.length===0),
                    Math.min(filters.length,6)/6,Number(includes(text,filterTerm)),
                    overlap(filterWords,lexical),overlap(filterWords,beforeValue),overlap(filterWords,semantic),
                    Number(filter?.anchor==='possessor'),Number(filter?.anchor==='name'),Number(filter?.anchor==='theme'),
                    Number(filter?.anchor==='property'),Number(filter?.anchor==='quantity'),Number(filter?.field.type==='integer'),
                    Number(matches===1),Math.min(matches,25)/25,Math.min(value.split(' ').length,6)/6,
                    overlap(columnWords,removeValue)
                ];
                proposals.push({op:operation,column:column?.id??null,
                    filter:filter?{column:filter.column,equals:filter.equals}:null,features});
            }
        }
    }
    return {candidates:proposals};
}

export function rankCandidates(candidates,model) {
    return candidates.map((candidate,index)=>({candidate,index,score:sig(candidate.features.reduce((acc,value,i)=>acc+value*model.weights[i],model.bias))}))
        .sort((a,b)=>b.score-a.score||a.index-b.index);
}

export function lowerCandidate(candidate,table) {
    if(!candidate||!selectedTable(table)||!['list','count'].includes(candidate.op)) return null;
    const constraint=candidate.filter;
    const target=candidate.op==='count'?table.record:candidate.column;
    const input='@g semantic-goal.query concept='+JSON.stringify(target)+(constraint?' property=$f':'')+
        (candidate.op==='count'?' quantity=asked':'')+' source='+JSON.stringify(table.id)+
        (constraint?'\n@f semantic-goal.constraint concept='+JSON.stringify(constraint.column)+
            (typeof constraint.equals==='number'?' quantity='+constraint.equals:' property='+JSON.stringify(constraint.equals)):'');
    const plan=groundTableQuery(input,{table});
    return plan?{...plan,projectedSemanticGoal:input}:null;
}
