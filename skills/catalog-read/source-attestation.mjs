import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {catalogName} from './store.mjs';

export const mentionConcept='attested-source-mention';
export const mentionScope='public-reference';
const query='semantic-goal.query';
const privateLanguage=/\b(?:i|me|my|mine|we|our|ours|you|your|yours|private|attached|uploaded)\b/iu;
const sensitiveScope=new Set(['given','depends','condition','concession','exception','modality','polarity']);
const ownerRoles=new Set(['agent','theme','topic','possessor','location','source','whole']);
const list=value=>value===undefined?[]:[value].flat();

function graph(sop) {
    const checked=checkSemanticGoal(sop);
    if(!checked.ok||checked.wires.length>8||checked.wires.some(row=>row.type!==query||
        row.slots.some(slot=>sensitiveScope.has(slot.key))))return null;
    const {wires}=parseSop(sop), indexed=new Map(wires.map(row=>[row.id.$ref,row]));
    const used=new Set();
    function walk(row) {
        if(!row||used.has(row.id.$ref))return;
        used.add(row.id.$ref);
        for(const [key,value]of Object.entries(row))if(key!=='id')
            for(const item of list(value))if(item?.$ref)walk(indexed.get(item.$ref));
    }
    walk(wires[0]);
    return used.size===wires.length?{root:wires[0],indexed}:null;
}

/** Store only a user-attested reference candidate. It cannot prove a property. */
export function collectSourceMentions({sop,text,turn,scope}={}) {
    if(scope!==mentionScope||!Number.isSafeInteger(turn)||turn<1||
        typeof text!=='string'||text.length>500||!text.trim().endsWith('?')||privateLanguage.test(text))return [];
    const checked=typeof sop==='string'&&sop.length<8192?graph(sop):null;
    if(!checked)return [];
    const mentions=new Map();
    const {root,indexed}=checked;
    for(const [role,value]of Object.entries(root)) {
        if(!ownerRoles.has(role)||Array.isArray(value)||!value?.$ref)continue;
        const row=indexed.get(value.$ref);
        const name=list(row?.name);
        if(!name.length||name.length>6||!name.every(part=>typeof part==='string'&&part.length&&
            /^[\p{L}\p{M}\p{N}.'’‐-]+$/u.test(part)))continue;
        const label=name.join(' ');
        const escaped=label.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
        const located=[...text.matchAll(new RegExp('(?<![\\p{L}\\p{M}\\p{N}])'+escaped+
            '(?![\\p{L}\\p{M}\\p{N}])','giu'))];
        if(located.length!==1)continue;
        const [match]=located, lookup=catalogName(label);
        mentions.set(lookup,{concept:mentionConcept,scope,turn,lookup,attestation:{
            name:match[0],lookup,scope,turn,role,origin:row.id.$ref,start:match.index,end:match.index+match[0].length,
            original:text,semanticGoal:sop,epistemic:'user-attested'
        }});
    }
    return [...mentions.values()].map((mention,slot)=>({...mention,bucket:turn%3,slot}));
}
