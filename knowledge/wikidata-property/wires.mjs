import {parseSop,serializeCircuit,validateWires} from '../../lib/sop.mjs';

const shape=(required,optional={})=>({open:false,fields:Object.fromEntries([
    ...Object.entries(required).map(([key,type])=>[key,{type,required:true}]),
    ...Object.entries(optional).map(([key,type])=>[key,{type,required:false}]),
])});
export const schemas={
    'wd-property.source':shape({name:'string',digest:'string',publisher:'string',license:'string'}),
    'wd-property.row':shape({source:'ref',ordinal:'number',subject:'string'}),
    'wd-property.cell':shape({row:'ref',binding:'string',kind:'string',lexical:'string'},{language:'string',datatype:'string'}),
};
const names=new Set(['properties','vocabulary','direct-claims']);
const termKinds=new Set(['uri','literal','typed-literal','bnode']);
const ref=id=>({$ref:id});
export const propertyId=iri=>typeof iri==='string'&&/^http:\/\/www\.wikidata\.org\/entity\/P[1-9][0-9]*$/u.test(iri);

function validateTerm(term){
    if(!term||!termKinds.has(term.type)||typeof term.value!=='string'||
        Object.keys(term).some(key=>!['type','value','xml:lang','datatype'].includes(key))||
        ['xml:lang','datatype'].some(key=>Object.hasOwn(term,key)&&typeof term[key]!=='string')||
        (term.type==='uri'||term.type==='bnode')&&Object.keys(term).length!==2)
        throw Error('Invalid SPARQL binding term');
}

export function encodeShard(bindingRows,source,offset=0){
    if(!names.has(source.name))throw Error('Unexpected source export');
    const rows=[{id:ref('source'),type:'wd-property.source',name:source.name,digest:source.sha256,
        publisher:source.publisher,license:source.license}];
    for(const [index,binding] of bindingRows.entries()){
        const ordinal=offset+index+1, id='row_'+ordinal;
        const subject=binding.property;
        if(subject?.type!=='uri'||!propertyId(subject.value))throw Error('Invalid source property subject');
        validateTerm(subject);
        rows.push({id:ref(id),type:'wd-property.row',source:ref('source'),ordinal,subject:subject.value});
        for(const [name,term] of Object.entries(binding).filter(([name])=>name!=='property').sort(([a],[b])=>a<b?-1:1)){
            validateTerm(term);
            rows.push({id:ref(id+'_'+name),type:'wd-property.cell',row:ref(id),binding:name,kind:term.type,
                lexical:term.value,...(Object.hasOwn(term,'xml:lang')&&{language:term['xml:lang']}),
                ...(Object.hasOwn(term,'datatype')&&{datatype:term.datatype})});
        }
    }
    return serializeCircuit(rows);
}

export function decodeShard(sop,source,offset=0){
    const wires=parseSop(sop).wires, findings=validateWires(wires,schemas);
    if(findings.length)throw Error('Invalid vocabulary shard: '+findings[0]);
    const [header,...body]=wires;
    if(header?.type!=='wd-property.source'||header.id.$ref!=='source'||
        header.digest!==source.sha256||['name','publisher','license'].some(key=>header[key]!==source[key]))
        throw Error('Unexpected vocabulary provenance');
    const rows=[], ids=new Set();
    let active;
    for(const wire of body){
        const id=wire.id.$ref;
        if(ids.has(id))throw Error('Duplicate vocabulary wire');
        ids.add(id);
        if(wire.type==='wd-property.row'){
            if(wire.ordinal!==offset+rows.length+1||wire.source.$ref!=='source'||!propertyId(wire.subject))
                throw Error('Invalid vocabulary row');
            active={id,binding:{property:{type:'uri',value:wire.subject}}};
            rows.push(active.binding);
            continue;
        }
        if(wire.type!=='wd-property.cell'||wire.row.$ref!==active?.id||Object.hasOwn(active.binding,wire.binding))
            throw Error('Invalid vocabulary cell');
        const term={type:wire.kind,value:wire.lexical,...(Object.hasOwn(wire,'language')&&{'xml:lang':wire.language}),
            ...(Object.hasOwn(wire,'datatype')&&{datatype:wire.datatype})};
        validateTerm(term);
        Object.defineProperty(active.binding,wire.binding,{value:term,enumerable:true});
    }
    return {rows,wires:wires.length};
}
