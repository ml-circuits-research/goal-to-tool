import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [demoPath,fixture,output,partText='0',totalText='1']=process.argv.slice(2);
const part=Number(partText), parts=Number(totalText);
if(!demoPath||!fixture||!output||![part,parts].every(Number.isSafeInteger)||part<0||part>=parts){
    throw Error('Pass a demo checkout, fixture path, new output, and optional shard index/count.');
}
const demo=pathToFileURL(resolve(demoPath)+'/');
const [{createWorkspacePipeline},{createLanguage}]=await Promise.all([
    import(new URL('scripts/node-pipeline.mjs',demo)),import(new URL('docs/language.mjs',demo)),
]);
const {data}=JSON.parse(await readFile(fixture));
const resources={readers:new Map()};
globalThis.fetch=async()=>{throw Error('Original-reading benchmark blocks external network access');};
const setup=createWorkspacePipeline({resources,goalToToolRoot:new URL('../../',import.meta.url)});
const outputs=[];
try {
    for(const [index,{key,text}] of data.entries()){
        if(index%parts!==part)continue;
        const language=await createLanguage('rvss',resources);
        try{
            const start=performance.now();
            const reading=await language.preview(text);
            outputs.push({key,goals:reading.goals,syntax:reading.syntax,error:reading.error,
                unread:reading.unread,ms:performance.now()-start});
            await reading.close();
        }finally{await language.close();}
    }
}finally{
    await setup.close();
    await Promise.all([...resources.readers.values()].map(reader=>reader.close()));
}
await writeFile(output,JSON.stringify(outputs,null,2)+'\n',{flag:'wx'});
