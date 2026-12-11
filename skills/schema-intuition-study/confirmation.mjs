import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {confirmationStudy,loadStudy} from './dataset.mjs';

export const digest=value=>createHash('sha256').update(value).digest('hex');
export function confirmationManifest(study){
    const {selected,excluded}=confirmationStudy(study);
    const manifest={format:'schema-intuition-confirmation-v1',release:study.store.metadata.release,
        exclusionCount:excluded.length,exclusionDigest:digest(JSON.stringify(excluded)),
        selections:selected.map(({group,key,form,requestedType})=>({group,key,form,typed:Boolean(requestedType)}))};
    return {selected,manifest,text:JSON.stringify(manifest)+'\n'};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    const [database,output]=process.argv.slice(2);
    if(!database||!output)throw Error('Usage: node confirmation.mjs PROPERTY_SQLITE OUTPUT_MANIFEST');
    const study=loadStudy(database);
    try{
        const {manifest,text}=confirmationManifest(study);
        await writeFile(output,text,{flag:'wx'});
        console.log(JSON.stringify({count:manifest.selections.length,excluded:manifest.exclusionCount,digest:digest(text)}));
    }finally{study.store.close();}
}
