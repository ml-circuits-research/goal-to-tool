import {parseSop,validateWires} from '../../lib/sop.mjs';
const world='k.schema-vocabulary';
const shape=(required,optional={})=>({fields:Object.fromEntries([
    ...Object.entries(required).map(([key,type])=>[key,{type,required:true}]),
    ...Object.entries(optional).map(([key,type])=>[key,{type,required:false}]),
    ['core.source',{type:'string',required:true}]
])});
export const schemaVocabularyWireTypes=Object.freeze({
    [world+'.snapshot']:shape({release:'string',origin:'string',revision:'string',digest:'string',bytes:'number',nodes:'number'}),
    [world+'.term']:shape({identifier:'string',iri:'string',ordinal:'number'}),
    [world+'.reference']:shape({iri:'string',resolved:'boolean'}),
    [world+'.relation']:shape({subject:'ref',predicate:'string',target:'ref',identifier:'string',ordinal:'number'}),
    [world+'.value']:shape({owner:'ref',ordinal:'number',mode:'string'},{predicate:'string',lexical:'string'})
});

const ordinal=value=>Number.isSafeInteger(value)&&value>0;
function exactOrder(rows) {
    const ordered=rows.slice().sort((a,b)=>a.ordinal-b.ordinal);
    if(ordered.some((row,index)=>row.ordinal!==index+1)) throw Error('Noncontiguous vocabulary value order');
    return ordered;
}

export function decodeSchemaVocabulary(shards,{source,allowPartial=false}={}) {
    const wires=shards.flatMap(text=>parseSop(text).wires);
    const findings=validateWires(wires,schemaVocabularyWireTypes);
    if(findings.length) throw Error('Invalid vocabulary wire: '+findings[0]);
    const byId=new Map(), branches=new Map(), terms=[], relations=[];
    let anchors=0;
    let snapshot;
    for(const wire of wires) {
        const id=wire.id.$ref;
        if(wire['core.source']!==source) throw Error('Unexpected vocabulary wire source');
        const previous=byId.get(id);
        if(previous) {
            if(wire.type!==world+'.reference'||JSON.stringify(wire)!==JSON.stringify(previous))
                throw Error('Duplicate vocabulary wire '+id);
            anchors++;
            continue;
        }
        byId.set(id,wire);
        if(wire.type===world+'.snapshot') {
            if(snapshot) throw Error('Multiple vocabulary manifests');
            snapshot=wire;
        } else if(wire.type===world+'.reference') {
            anchors++;
        } else {
            if(!ordinal(wire.ordinal)) throw Error('Invalid vocabulary ordinal');
            if(wire.type===world+'.term') terms.push(wire);
            else if(wire.type===world+'.relation') relations.push(wire);
            else {
                const parent=wire.owner.$ref;
                const list=branches.get(parent)??[];
                list.push(wire);
                branches.set(parent,list);
            }
        }
    }
    if(!snapshot||!Number.isSafeInteger(snapshot.nodes)||!Number.isSafeInteger(snapshot.bytes)) throw Error('Missing or invalid snapshot');
    const visited=new Set();
    function decode(wire,depth) {
        if(depth>32||visited.has(wire.id.$ref)) throw Error('Cyclic or deep vocabulary value');
        visited.add(wire.id.$ref);
        const children=exactOrder(branches.get(wire.id.$ref)??[]);
        const tagged=Object.hasOwn(wire,'lexical');
        if(wire.mode==='object'||wire.mode==='list'||wire.mode==='null') {
            if(tagged||wire.mode==='null'&&children.length) throw Error('Invalid composite vocabulary value');
            if(wire.mode==='object') return object(children,depth+1);
            if(wire.mode==='null') return null;
            if(children.some(child=>Object.hasOwn(child,'predicate'))) throw Error('List items cannot use vocabulary predicates');
            return children.map(child=>decode(child,depth+1));
        }
        if(!tagged||children.length) throw Error('Invalid vocabulary scalar');
        if(wire.mode==='string'||wire.mode==='iri') return wire.lexical;
        if(wire.mode==='boolean'&&['true','false'].includes(wire.lexical)) return wire.lexical==='true';
        if(wire.mode==='number'&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(wire.lexical)&&Number.isFinite(Number(wire.lexical)))
            return Number(wire.lexical);
        throw Error('Unknown or malformed vocabulary scalar');
    }
    function object(children,depth) {
        const keys=new Set();
        return Object.fromEntries(children.map(child=>{
            const key=child.predicate;
            if(typeof key!=='string'||keys.has(key)) throw Error('Missing or duplicate vocabulary predicate');
            keys.add(key);
            if((key==='@id'||key==='@type')&&['string','number','boolean','null'].includes(child.mode))
                throw Error('JSON-LD identifier must preserve its IRI mode');
            return [key,decode(child,depth)];
        }));
    }
    const root=object(exactOrder(branches.get(snapshot.id.$ref)??[]),0);
    if(Object.hasOwn(root,'@graph')||!root['@context']||!allowPartial&&terms.length!==snapshot.nodes)
        throw Error('Incomplete vocabulary graph');
    const ordinals=new Set();
    const nodes=terms.sort((a,b)=>a.ordinal-b.ordinal).map(term=>{
        if(ordinals.has(term.ordinal)||term.ordinal>snapshot.nodes) throw Error('Duplicate or invalid graph order');
        ordinals.add(term.ordinal);
        const value=object(exactOrder(branches.get(term.id.$ref)??[]),0);
        if(Object.hasOwn(value,'@id')||!Object.hasOwn(value,'@type')) throw Error('Invalid vocabulary term header');
        return {iri:term.iri,record:{'@id':term.identifier,...value}};
    });
    if(visited.size!==wires.length-terms.length-relations.length-anchors-1) throw Error('Orphaned vocabulary values');
    const edges=relations.map(wire=>{
        const subject=byId.get(wire.subject.$ref), target=byId.get(wire.target.$ref);
        if(subject?.type!==world+'.term'||target?.type!==world+'.reference') throw Error('Unbound vocabulary relation');
        return {subject:subject.iri,predicate:wire.predicate,target:target.iri,identifier:wire.identifier,ordinal:wire.ordinal,
            resolved:target.resolved,subjectWire:subject.id.$ref,targetWire:target.id.$ref,wireId:wire.id.$ref};
    });
    const document={...root,'@graph':nodes.map(term=>term.record)};
    return {snapshot,document,nodes,edges,anchors,wires:wires.length,values:visited.size};
}
