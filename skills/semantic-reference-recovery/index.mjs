import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {emitSemantic} from '../../lib/values.mjs';

const list=value=>value===undefined?[]:[value].flat();
const roles=['agent','theme','possessor','location'];
const nameKey=value=>value.normalize('NFC').trim().toLowerCase().replace(/[’‘]/gu,"'").replace(/\s+/gu,' ');
export const sameName=(a,b)=>typeof a==='string'&&typeof b==='string'&&nameKey(a)===nameKey(b);

export function compileReferenceForms(source) {
    const forms=new Map();
    for(const row of parseSop(source).wires) {
        if(row.type!=='w.lang.en.pron'||row.person!==3&&!list(row.case).includes('demonstrative'))continue;
        if(typeof row.text!=='string'||!/^[a-z]+$/u.test(row.text)||forms.has(row.text))
            throw TypeError('Invalid declared English reference form');
        forms.set(row.text,{roles:list(row.case),gender:row.gender,number:row.number,refers:list(row.refers)});
    }
    return forms;
}
export function grammarRoles(marker,entry,syntax) {
    const options=entry.roles;
    if(options.includes('demonstrative'))return roles;
    const possessive=options.includes('possessive');
    if(!possessive)return options.includes('subject')?['agent','theme']:['theme'];
    if(options.length===1)return ['possessor'];
    // A form such as 'her' is a determiner only when the upstream syntax says so.
    const {wires}=parseSop(syntax);
    const uses=wires.filter(row=>row.type==='syntax.nominal'&&
       [...list(row.dependent),...list(row.determiner),row.head].some(term=>sameName(term,marker)));
    if(uses.length!==1)return [];
    return sameName(uses[0].head,marker)?['theme']:['possessor'];
}

const query='semantic-goal.query';
const only=(wire,slots)=>Object.keys(wire).every(key=>key==='id'||key==='type'||slots.includes(key));
const named=wire=>only(wire,['name'])&&list(wire.name).every(term=>typeof term==='string'&&term.length>0)
    ?list(wire.name).join(' '):'';

function isConnected(root,index) {
    const visited=new Set(), pending=[root];
    while(pending.length) {
        const row=pending.pop();
        if(visited.has(row.id.$ref))continue;
        visited.add(row.id.$ref);
        for(const [role,value]of Object.entries(row))if(role!=='id')for(const term of list(value)) {
            if(term?.$ref&&index.has(term.$ref))pending.push(index.get(term.$ref));
        }
    }
    return visited.size===index.size;
}

/** Optional owner proposals. The caller still checks the requested field and scope. */
export function createSemanticReferenceRecovery(referenceGrammar) {
    const forms=compileReferenceForms(referenceGrammar);
    function inspect(original,{text,syntax,mode='tolerant',enabled=true}={}) {
        const state=(status,references=[])=>({status,original,references});
        if(enabled!==true||mode!=='tolerant')return state('disabled');
        if(typeof original!=='string'||original.length>8192||typeof text!=='string'||text.length>600||
            !text.trim().endsWith('?'))return state('unmatched');
        const markers=text.toLowerCase().match(/\b[a-z]+\b/gu)?.filter(word=>forms.has(word))??[];
        if(markers.length!==1)return state(markers.length?'ambiguous':'unmatched');
        const marker=markers[0], grammar=forms.get(marker);
        if(grammar.roles.includes('demonstrative'))return state('unmatched');
        const validated=checkSemanticGoal(original);
        if(!validated.ok||validated.wires.length>4)return state('unmatched');
        const {wires}=parseSop(original), [root]=wires;
        const index=new Map(wires.map(wire=>[wire.id.$ref,wire]));
        if(root?.type!==query||!isConnected(root,index))return state('unmatched');
        const syntaxText=Array.isArray(syntax)?syntax.join('\n'):syntax??'';
        let witnessed;
        try {witnessed=grammarRoles(marker,grammar,syntaxText);}
        catch {return state('unmatched');}
        const kinds=[
            ...(grammar.refers.some(kind=>['f','m','any'].includes(kind))?['human']:[]),
            ...(grammar.refers.includes('thing')?['nonhuman']:[])
        ];
        const references=witnessed.flatMap(role=>{
            const owner=index.get(root[role]?.$ref);
            if(owner?.type!==query)return [];
            const knownName=named(owner);
            const open=!knownName&&only(owner,['quantity','animacy'])&&owner.quantity===1;
            if(!knownName&&!open)return [];
            const compatibleKinds=owner.animacy?kinds.filter(kind=>kind===owner.animacy):kinds;
            return compatibleKinds.length?[{role,knownName,ownerWire:owner.id.$ref,marker,kinds:compatibleKinds}]:[];
        });
        return state(references.length?'reference':'unmatched',references);
    }

    function propose(original,{mentions=[],role,kind,...input}={}) {
        const inspected=inspect(original,input);
        if(inspected.status!=='reference')return inspected;
        const references=inspected.references.filter(ref=>(!role||ref.role===role)&&(!kind||ref.kinds.includes(kind)));
        if(!Array.isArray(mentions)||mentions.length>16)return {status:'ambiguous',original};
        const candidates=mentions.filter(mention=>typeof mention?.name==='string'&&mention.name.length<=220&&
            mention.name.trim()&&(!kind||!mention.kind||mention.kind===kind));
        if(references.length!==1||candidates.length!==1)
            return {status:references.length>1||candidates.length>1?'ambiguous':'missing',original,
                evidence:{references,candidates}};
        const [ref]=references,[mention]=candidates;
        if(ref.knownName&&!sameName(ref.knownName,mention.name))
            return {status:'conflict',original,evidence:{reference:ref,mention}};
        let sop=original;
        if(!ref.knownName) {
            const wires=parseSop(original).wires.map(row=>row.id.$ref===ref.ownerWire?
                {...row,name:mention.name.split(/\s+/u)}:row);
            sop=emitSemantic(wires);
            if(!checkSemanticGoal(sop).ok)return {status:'unmatched',original};
        }
        return {status:'proposed',original,sop,evidence:{reference:ref,mention}};
    }
    return Object.freeze({inspect,propose});
}
