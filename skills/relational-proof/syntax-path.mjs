import {parseSop} from '../../lib/sop.mjs';

const many = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const only = (wire,fields) => wire && Object.keys(wire).every(key=>key==='id'||key==='type'||fields.includes(key));
const surface = value => typeof value==='string' ? value.normalize('NFKC').trim().toLowerCase()
    .replaceAll('’',"'").replace(/\s+/gu,' ') : '';

/** Read a complete clause with one property nominal and its chain of owners. */
export function readRelationalSyntax(text,syntax,validatePart,maxHops) {
    const readings=typeof syntax==='string' ? [syntax] : syntax;
    if (!Array.isArray(readings) || readings.length!==1 || typeof readings[0]!=='string' ||
        readings[0].length>8192 || typeof text!=='string' || text.length>400) return null;
    let wires;
    try { wires=parseSop(readings[0]).wires; } catch { return null; }
    const byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
    if (byId.size!==wires.length) return null;
    const clauses=wires.filter(wire=>wire.type==='syntax.clause');
    if (clauses.length!==1) return null;
    const clause=clauses[0], verb=surface(clause.verb);
    if (!only(clause,['form','verb','subject','complement','auxiliary'])) return null;

    const complements=many(clause.complement).map(ref=>ref?.$ref);
    const subject=clause.subject?.$ref;
    const name=id=>{
        const nominal=byId.get(id);
        return nominal?.type==='syntax.nominal' && only(nominal,['head']) ? surface(nominal.head) : '';
    };
    let root, envelope;
    const order=[];
    if (clause.form==='interrogative' && ['is','are'].includes(verb) && clause.auxiliary===undefined) {
        const roles=[...(subject?[subject]:[]),...complements];
        if (roles.length!==2 || roles.filter(id=>name(id)==='what').length!==1) return null;
        const question=roles.find(id=>name(id)==='what');
        root=roles.find(id=>id!==question);
        order.push(question);
        envelope='copula';
    } else if (verb==='tell' && complements.length===2 && name(complements[0])==='me') {
        root=complements[1];
        order.push(complements[0]);
        if (clause.form==='imperative' && !subject && clause.auxiliary===undefined) envelope='imperative';
        else if (clause.form==='interrogative' && name(subject)==='you' &&
            ['can','could','would','will'].includes(surface(clause.auxiliary))) {
            envelope='polite';
            order.push(subject);
        } else return null;
    } else return null;

    const used=new Set([clause.id.$ref,...order]), path=[];
    function read(id) {
        if (used.has(id) || path.length>maxHops) return null;
        const nominal=byId.get(id);
        if (nominal?.type!=='syntax.nominal' || !only(nominal,['head','dependent']) ||
            typeof nominal.head!=='string' || !many(nominal.dependent).every(word=>typeof word==='string')) return null;
        const rendered=[...many(nominal.dependent),nominal.head].join(' ');
        const label=rendered.replace(/^the\s+/iu,'');
        if (!validatePart(label)) return null;
        used.add(id);
        path.push(label);
        const relations=wires.filter(wire=>wire.type==='syntax.relation'&&wire.from?.$ref===id);
        if (!relations.length) return rendered;
        if (relations.length!==1) return null;
        const edge=relations[0], marker=surface(edge.marker);
        if (!only(edge,['marker','from','to']) || !['of',"'s"].includes(marker)) return null;
        used.add(edge.id.$ref);
        const owner=read(edge.to?.$ref);
        if (!owner) return null;
        return marker==='of' ? rendered+' of '+owner : owner+"'s "+rendered;
    }
    const phrase=read(root);
    if (!phrase || used.size!==wires.length || path.length<3) return null;
    const reconstructed=envelope==='copula' ? ['what '+verb+' '+phrase+'?',phrase+' '+verb+' what?'] :
        envelope==='polite' ? [clause.auxiliary+' you tell me '+phrase+'?'] : ['tell me '+phrase+'.','tell me '+phrase];
    if (!reconstructed.some(value=>surface(value)===surface(text))) return null;
    return {witness:path.reverse(),envelope};
}
