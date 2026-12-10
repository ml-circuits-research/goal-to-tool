import {parseSop} from '../../lib/sop.mjs';

const many = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const only = (wire,fields) => wire && Object.keys(wire).every(key=>key==='id'||key==='type'||fields.includes(key));
const normalize = value => value.normalize('NFKC').toLowerCase().replaceAll('’',"'");
const tokens = value => normalize(value).match(/[\p{L}\p{M}\p{N}_-]+|'s\b|[^\s]/gu) ?? [];

/** Align quoted syntax slots in circuit order, matching the upstream earliest free occurrence rule. */
function cover(text,wires) {
    const input=tokens(text);
    const punctuation=['?','.'].includes(input.at(-1)) ? input.pop() : undefined;
    const occupied=Array(input.length).fill(false), assigned=new Map();
    for (const wire of wires) {
        const spans=new Map();
        assigned.set(wire.id.$ref,spans);
        for (const [key,values] of Object.entries(wire)) {
            if (key==='type'||key==='form') continue;
            for (const value of many(values)) {
                if (typeof value!=='string') continue;
                const wanted=tokens(value);
                const start=input.findIndex((_,i)=>wanted.length &&
                    wanted.every((token,j)=>input[i+j]===token && !occupied[i+j]));
                if (start<0) return null;
                occupied.fill(true,start,start+wanted.length);
                const span={start,end:start+wanted.length};
                spans.set(key,[...spans.get(key)??[],span]);
            }
        }
    }
    return occupied.every(Boolean) ? {assigned,punctuation} : null;
}

const touches = (left,right) => left?.end===right?.start;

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
    const clause=clauses[0];
    if (!only(clause,['form','verb','subject','complement','auxiliary']) ||
        typeof clause.verb!=='string' || clause.auxiliary!==undefined && typeof clause.auxiliary!=='string') return null;
    const roles=[...(clause.subject?[clause.subject.$ref]:[]),...many(clause.complement).map(ref=>ref?.$ref)];
    const parents=roles.filter(id=>wires.some(wire=>wire.type==='syntax.relation'&&wire.from?.$ref===id));
    if (new Set(roles).size!==roles.length || parents.length!==1) return null;
    const root=parents[0], other=roles.filter(id=>id!==root);
    const used=new Set([clause.id.$ref]), path=[];
    const coverage=cover(text,wires);
    if (!coverage) return null;
    const {assigned,punctuation}=coverage;
    function nominal(id,fields) {
        const wire=byId.get(id);
        if (wire?.type!=='syntax.nominal' || !only(wire,fields) || typeof wire.head!=='string' ||
            !many(wire.dependent).every(word=>typeof word==='string') || used.has(id)) return null;
        const fieldsSpans=assigned.get(id), pieces=[...fieldsSpans.get('dependent')??[],...fieldsSpans.get('head')??[]];
        if (!pieces.length || pieces.slice(1).some((part,i)=>!touches(pieces[i],part))) return null;
        used.add(id);
        return {start:pieces[0].start,end:pieces.at(-1).end,wire};
    }
    function read(id) {
        if (path.length>maxHops) return null;
        const phrase=nominal(id,['head','dependent']);
        if (!phrase) return null;
        const {wire,...span}=phrase;
        const label=[...many(wire.dependent),wire.head].join(' ').replace(/^the\s+/iu,'');
        if (!validatePart(label)) return null;
        path.push(label);
        const relations=wires.filter(edge=>edge.type==='syntax.relation'&&edge.from?.$ref===id);
        if (!relations.length) return span;
        if (relations.length!==1) return null;
        const edge=relations[0];
        if (!only(edge,['marker','from','to']) || typeof edge.marker!=='string') return null;
        const marker=normalize(edge.marker), connector=assigned.get(edge.id.$ref).get('marker')?.[0];
        used.add(edge.id.$ref);
        const owner=read(edge.to?.$ref);
        if (!owner) return null;
        const [left,right]=marker==='of'?[span,owner]:marker==="'s"?[owner,span]:[];
        return left&&touches(left,connector)&&touches(connector,right) ? {start:left.start,end:right.end} : null;
    }
    const property=read(root);
    const arguments_=other.map(id=>nominal(id,['head']));
    if (!property || arguments_.some(value=>!value) || used.size!==wires.length || path.length<3) return null;
    return {witness:path.reverse(), form:clause.form, punctuation,
        verb:normalize(clause.verb), auxiliary:clause.auxiliary===undefined?undefined:normalize(clause.auxiliary),
        arguments:arguments_.map(({wire})=>({
            role:wire.id.$ref===clause.subject?.$ref?'subject':'complement',word:normalize(wire.head)}))};
}
