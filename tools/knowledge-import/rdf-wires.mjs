import {createHash} from 'node:crypto';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';

export const rdfSchemaUrl=new URL('../../schemas/rdf-import.sop',import.meta.url);
export const contentHash=value=>createHash('sha256').update(value).digest('hex');
export const ref=id=>({$ref:id});
const row=(id,kind,fields)=>({id:ref(id),type:'rdf-import.'+kind,...fields});
export const documentWire=source=>row('document','document',source);

function absoluteIri(value){
    if(!/^[a-z][a-z0-9+.-]*:/iu.test(value))throw Error('RDF term has an unresolved relative IRI');
    return value;
}
export function rdfTerm(term,originalLanguages){
    switch(term.termType){
        case 'NamedNode': return ['iri',absoluteIri(term.value)];
        case 'BlankNode': return ['blank',term.value];
        case 'Literal': return ['literal',term.value,absoluteIri(term.datatype.value),term.language,originalLanguages.get(term)??term.language];
        case 'Quad':
            if(term.graph.termType!=='DefaultGraph')throw Error('Quoted graph is outside Turtle-star');
            return ['quoted',rdfTerm(term.subject,originalLanguages),rdfTerm(term.predicate,originalLanguages),
                rdfTerm(term.object,originalLanguages)];
        default: throw Error('Unsupported RDF term '+term.termType);
    }
}

export function createShard(source,{maxWires=2000,maxBytes=300_000}={}){
    const heading='# Source: '+source.publisher.replace(/[\r\n]/gu,' ')+' · '+source.release.replace(/[\r\n]/gu,' ')+
        '\n# License: '+source.license.replace(/[\r\n]/gu,' ')+'\n# Importer: tools/knowledge-import/import-rdf.mjs\n';
    const start=heading+serializeCircuit([documentWire(source)]);
    let rows=[], terms=new Map(), bytes=Buffer.byteLength(start), quads=0;
    const key=value=>JSON.stringify(value);
    function add(ordinal,triple){
        const staged=[], local=new Map();
        function intern(term){
            const signature=key(term);
            if(terms.has(signature))return terms.get(signature);
            if(local.has(signature))return local.get(signature);
            let fields;
            if(term[0]==='iri')fields={value:term[1]};
            else if(term[0]==='blank')fields={document:ref('document'),local:term[1]};
            else if(term[0]==='literal')fields={lexical:term[1],datatype:intern(['iri',term[2]]),
                ...(term[3]&&{language:term[3]}),...(term[4]!==term[3]&&{original_language:term[4]})};
            else if(term[0]==='quoted')fields={subject:intern(term[1]),predicate:intern(term[2]),object:intern(term[3])};
            else throw Error('Unsupported RDF term projection');
            const id='t'+(terms.size+local.size+1);
            staged.push(row(id,term[0],fields));
            const reference=ref(id);
            local.set(signature,reference);
            return reference;
        }
        const termsOf=triple.map(intern);
        staged.push(row('occurrence_'+ordinal,'occurrence',{document:ref('document'),ordinal,
            subject:termsOf[0],predicate:termsOf[1],object:termsOf[2]}));
        const rendered=serializeCircuit(staged), size=Buffer.byteLength(rendered);
        if(terms.size+quads+staged.length+1>maxWires||bytes+size>maxBytes){
            if(!quads)throw Error('RDF occurrence exceeds the shard bounds at '+ordinal);
            return false;
        }
        rows.push(rendered); bytes+=size; quads++;
        for(const [text,id] of local)terms.set(text,id);
        return true;
    }
    function drain(){
        if(!quads)return null;
        const value={text:start+rows.join(''),quads,wires:terms.size+quads+1,bytes};
        rows=[];terms=new Map();bytes=Buffer.byteLength(start);quads=0;
        return value;
    }
    return {add,drain};
}

export function decodeShard(text){
    const {wires}=parseSop(text);
    const [head,...rest]=wires;
    if(head?.type!=='rdf-import.document')throw Error('Missing RDF document header');
    const {id:document,type,...source}=head;
    const terms=new Map();
    const value=reference=>{
        if(!terms.has(reference?.$ref))throw Error('Invalid RDF term wire link');
        return terms.get(reference.$ref);
    };
    const quads=[];
    for(const item of rest){
        const {id}=item;
        switch(item.type){
            case 'rdf-import.iri': terms.set(id.$ref,['iri',absoluteIri(item.value)]);break;
            case 'rdf-import.blank':
                if(item.document?.$ref!==document.$ref)throw Error('Foreign blank node document');
                terms.set(id.$ref,['blank',item.local]);break;
            case 'rdf-import.literal':{
                const dt=value(item.datatype);
                if(dt[0]!=='iri')throw Error('RDF datatype must be an IRI');
                const language=item.language??'', raw=item.original_language??language;
                if(raw.toLowerCase()!==language)throw Error('Invalid raw language spelling');
                terms.set(id.$ref,['literal',item.lexical,dt[1],language,raw]);break;
            }
            case 'rdf-import.quoted': terms.set(id.$ref,['quoted',value(item.subject),value(item.predicate),value(item.object)]);break;
            case 'rdf-import.occurrence':
                if(item.document?.$ref!==document.$ref||!Number.isSafeInteger(item.ordinal)||item.ordinal<1)
                    throw Error('Invalid occurrence source');
                quads.push({ordinal:item.ordinal,triple:[value(item.subject),value(item.predicate),value(item.object)]});break;
            default: throw Error('Unexpected RDF import wire '+item.type);
        }
    }
    return {source,quads,wires:wires.length};
}
