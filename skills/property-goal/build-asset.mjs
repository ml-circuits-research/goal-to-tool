import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const source=new URL('./patterns.sop',import.meta.url);
const investigation=new URL('./investigation.sop',import.meta.url);
const target=new URL('./patterns.generated.mjs',import.meta.url);
function render(text,discovery){
    const digest=createHash('sha256').update(text).digest('hex');
    return '// Generated from patterns.sop by build-asset.mjs.\n'+
        'export const propertyPatterns='+JSON.stringify(text)+';\n'+
        'export const propertyPatternsSha256='+JSON.stringify(digest)+';\n'+
        'export const propertyInvestigation='+JSON.stringify(discovery)+';\n';
}
export async function readPropertyPatterns(){
    const text=await readFile(source,'utf8');
    if(await readFile(target,'utf8')!==render(text,await readFile(investigation,'utf8')))throw Error('The property pattern asset is stale.');
    return text;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await writeFile(target,render(await readFile(source,'utf8'),await readFile(investigation,'utf8')));
