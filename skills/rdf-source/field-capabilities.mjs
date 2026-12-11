import {parseSop} from '../../lib/sop.mjs';
import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';

const concept='rdf-field-capability';
const fields={scope:'string',field:'string',predicate:'string',range:'string',language:'string',
    attestation:'string',ordinal:'integer',witness:'string',range_witness:'string'};
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const limited=(value,size)=>typeof value==='string'&&value.length<=size;

export function compileFieldCapabilities({text,sha256},{profileText,manifestSha256}){
    if(!limited(text,1_000_000)||!hash(sha256)||contentHash(text)!==sha256)throw Error('RDF field capability fingerprint mismatch');
    const [header,...rows]=parseSop(text).wires;
    const profile=contentHash(profileText);
    const headerFields=new Set(['id','type','profile','release_digest','coverage','entries']);
    const rowFields=new Set(['id','type',...Object.keys(fields).filter(name=>name!=='scope')]);
    if(!hash(manifestSha256)||header?.type!=='rdf-source.field-index'||Object.keys(header).some(key=>!headerFields.has(key))||
        header.profile!==profile||header.release_digest!==manifestSha256||
        header.coverage!=='complete'||header.entries!==rows.length||rows.length>4096)
        throw Error('RDF field capabilities do not describe the installed release and profile');
    const scope=contentHash(profile+manifestSha256);
    const catalogFacts=rows.map(row=>{
        if(row.type!=='rdf-source.field-capability'||Object.keys(row).some(key=>!rowFields.has(key))||
            !limited(row.field,256)||!row.field.trim()||!limited(row.predicate,2048)||!/^[a-z][a-z0-9+.-]*:/iu.test(row.predicate)||
            !limited(row.range,2048)||!limited(row.language,40)||!hash(row.attestation)||!limited(row.witness,110)||!limited(row.range_witness,110)||
            !Number.isSafeInteger(row.ordinal)||row.ordinal<0)
            throw Error('Invalid RDF field capability row');
        const {id,type,...entry}=row;
        return {concept,scope,...entry};
    });
    return {catalogFacts,parameterNeeds:[{concept,parameters:{field:'field'},constants:{scope}}],
        observedFacts:[{concept,fields,mode:'state',keys:['scope','field','predicate','range','language'],provide:false,outcomes:[]}]};
}
