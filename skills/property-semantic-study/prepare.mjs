import {readFile,writeFile} from 'node:fs/promises';
import {loadStudy,hash} from '../schema-intuition-study/dataset.mjs';
import {confirmationManifest,digest} from '../schema-intuition-study/confirmation.mjs';
import {chooseUnmasked} from '../schema-intuition-study/unmasked.mjs';

const [database,wordnet,output]=process.argv.slice(2);
if(!output)throw Error('Usage: node prepare.mjs PROPERTY_SQLITE WORDNET_ZIP OUTPUT_JSON');
const study=loadStudy(database);
try{
    const prior=[...study.selected.filter(row=>row.split==='heldout'),...confirmationManifest(study).selected,
        ...chooseUnmasked(study,await readFile(wordnet)).selected];
    const excluded=new Set(prior.map(row=>row.group));
    const records=[...study.records.values()].map(({id,iri,lexical,types})=>({
        id,iri,lexical,types:[...types].sort(),...study.groups.groups.get(id),
        promptFields:{label:lexical.find(row=>row.role==='label')?.term??null,
            description:lexical.find(row=>row.role==='description')?.term??null,
            datatype:[...types].sort().map(type=>type.split('#').at(-1))},
    }));
    const confirm=[], used=new Set(excluded);
    for(const record of records.filter(row=>row.split==='heldout').sort((a,b)=>
        hash('semantic-v1/'+a.iri).localeCompare(hash('semantic-v1/'+b.iri)))){
        if(used.has(record.opaque))continue;
        confirm.push(record.id);
        used.add(record.opaque);
        if(confirm.length===320)break;
    }
    if(confirm.length!==320)throw Error('Insufficient unseen source families');
    const serialized=JSON.stringify({release:study.store.metadata.release,excluded:excluded.size,confirm,records})+'\n';
    await writeFile(output,serialized,{flag:'wx'});
    console.log(JSON.stringify({release:study.store.metadata.release,properties:records.length,
        terms:records.reduce((sum,row)=>sum+row.lexical.length,0),excluded:excluded.size,
        confirmation:confirm.length,digest:digest(serialized)}));
}finally{study.store.close();}
