import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {serializeCircuit} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';
import {normalizeKey} from '../factual/keys.mjs';
import {readRdfPropertyProfile} from './property.mjs';
import {openRdfSource} from './store.mjs';

const datatypePath='http://www.w3.org/ns/shacl#datatype';
const byKey=(a,b)=>a<b?-1:a>b?1:0;
const ref=id=>({$ref:id});

export function buildRdfFieldCapabilities(profileText,{directory,manifestSha256}){
    const profile=readRdfPropertyProfile(profileText);
    const profileHash=contentHash(profileText);
    const store=openRdfSource({directory,manifestSha256,requiredComponents:profile.requiredComponents});
    try{
        if(store.release!==profile.version)throw Error('RDF profile and release version differ');
        const rows=new Map(), ranges=new Map();
        const add=row=>{
            const key=stableKey([row.field,row.predicate,row.range,row.language]);
            if(!rows.has(key))rows.set(key,row);
            if(rows.size>4096)throw Error('RDF ontology needs a larger capability format');
        };
        for(const {alias,proof} of store.propertySchemaRows({components:profile.ontology,languages:profile.languages,
            path:profile.path,propertyType:profile.property_type})){
            const field=normalizeKey(alias.object[1]);
            if(!field||alias.object[1].length>220)continue;
            if(!ranges.has(proof.shape)){
                const observed=store.readPredicate({iri:proof.shape,release:store.release,manifestSha256},datatypePath,{limit:16,components:profile.ontology});
                const values=observed.complete?observed.rows.filter(row=>row.object[0]==='iri'&&row.qualifiersComplete&&
                    !row.qualifiers.length).map(row=>({range:row.object[1],range_witness:row.citation.id})):[];
                ranges.set(proof.shape,values.length?values:[{range:'unspecified',range_witness:''}]);
            }
            for(const range of ranges.get(proof.shape)){
                add({field,predicate:proof.predicate,...range,language:alias.object[3],attestation:alias.citation.recordId,
                    ordinal:alias.citation.ordinal,witness:proof.citation.id});
            }
        }
        for(const row of profile.fields.values()){
            add({field:normalizeKey(row.alias),predicate:row.predicate,range:'unspecified',range_witness:'',language:row.language??'',
                attestation:profileHash,ordinal:0,witness:row.id.$ref});
        }
        const text=serializeCircuit([{id:ref('index'),type:'rdf-source.field-index',profile:profileHash,
            release_digest:manifestSha256,coverage:'complete',entries:rows.size},...[...rows.entries()].sort(([a],[b])=>byKey(a,b))
            .map(([,row],index)=>({id:ref('field_'+index),type:'rdf-source.field-capability',...row}))]);
        return {text,sha256:contentHash(text),fields:new Set([...rows.values()].map(row=>row.field)).size,entries:rows.size};
    }finally{store.close();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
    const [profile,directory,manifestSha256,output]=process.argv.slice(2);
    if(!output)throw Error('Usage: node build-field-capabilities.mjs PROFILE_SOP RELEASE_DIR RELEASE_SHA256 OUTPUT_SOP');
    const {text,...summary}=buildRdfFieldCapabilities(await readFile(profile,'utf8'),{directory,manifestSha256});
    await writeFile(output,text,{flag:'wx'});
    console.log(JSON.stringify(summary));
}
