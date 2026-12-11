import {readFile,writeFile} from 'node:fs/promises';
import {loadStudy,hash} from '../schema-intuition-study/dataset.mjs';
import {confirmationManifest,digest} from '../schema-intuition-study/confirmation.mjs';
import {chooseUnmasked} from '../schema-intuition-study/unmasked.mjs';

const [database,wordnet,output,previousPath]=process.argv.slice(2);
if(!output)throw Error('Usage: node prepare.mjs PROPERTY_SQLITE WORDNET_ZIP OUTPUT_JSON');
const study=loadStudy(database);
try{
    const prior=[...study.selected.filter(row=>row.split==='heldout'),...confirmationManifest(study).selected,
        ...chooseUnmasked(study,await readFile(wordnet)).selected];
    const excluded=new Set(prior.map(row=>row.group));
    if(previousPath){
        const previousText=await readFile(previousPath,'utf8');
        if(digest(previousText)!=='38aabfe92facc934219a82095271245be1df76e14ddbe23be9350dc0e79b459c')
            throw Error('Previous confirmation manifest differs');
        const previous=JSON.parse(previousText);
        for(const id of previous.confirm)excluded.add(study.groups.groups.get(id).opaque);
    }
    const records=[...study.records.values()].map(({id,iri,lexical,types})=>({
        id,iri,lexical,types:[...types].sort(),...study.groups.groups.get(id),
        promptFields:{label:lexical.find(row=>row.role==='label')?.term??null,
            description:lexical.find(row=>row.role==='description')?.term??null,
            datatype:[...types].sort().map(type=>type.split('#').at(-1))},
    }));
    const confirm=[], used=new Set(excluded);
    for(const record of records.filter(row=>row.split==='heldout').sort((a,b)=>
        hash((previousPath?'semantic-v2/':'semantic-v1/')+a.iri).localeCompare(hash((previousPath?'semantic-v2/':'semantic-v1/')+b.iri)))){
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
