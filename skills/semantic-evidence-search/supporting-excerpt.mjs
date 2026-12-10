import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
const roles=new Set(['concept','name','agent','theme','property','possessor','patient','recipient','location','destination','source','instrument','time','value']);
const literal=text=>text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ');
function atoms(reading) {
    const checked=checkSemanticGoal(reading);
    const terms=new Set();
    if (checked.ok) for (const wire of checked.wires) for (const slot of wire.slots) {
        if (!roles.has(slot.key)||slot.kind!=='string') continue;
        const value=literal(slot.value);
        if (value?.length>=3) terms.add(value);
    }
    return terms;
}
export function propose(source,assertions,reading,ranked) {
    if (ranked.status!=='ranked'||!ranked.candidates.length||!reading) return null;
    const [first,next]=ranked.candidates;
    if (first.components.semantic<=0||first.signal!=='matched'||first.score-(next?.score??0)<0.10) return null;
    const at=assertions.findIndex(a=>a.start===first.start&&a.end===first.end);
    if (at<0) return null;
    const sentence=assertions[at];
    if(sentence.text.length>450||sentence.text.length<10||source.text.slice(first.start,first.end)!==sentence.text) return null;
    const query=atoms(reading);
    const documents=assertions.map(a=>new Set(a.goals.flatMap(s=>[...atoms(s)])));
    const matched=[...query].filter(t=>documents[at].has(t));
    const rare=matched.filter(t=>documents.filter(d=>d.has(t)).length<=Math.max(1,Math.floor(documents.length/5)));
    if(rare.length<2)return null;
    return {sourceId:source.id,start:first.start,end:first.end,excerpt:sentence.text,anchors:rare};
}
