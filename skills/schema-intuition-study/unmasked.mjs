import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {strFromU8,unzipSync} from 'fflate';
import {normalize} from '../../knowledge/wikidata-property/index.mjs';
import {digest,confirmationManifest} from './confirmation.mjs';
import {hash,loadStudy} from './dataset.mjs';

export const wordnetSha='2a9e7da7d0c17ad875e4171a4d28ae17ab6969c7d67f1cf0f59d65c66d0fdd37';
const cleanWord=/^[a-z]{3,}$/u;
const offensive=/\b(?:offensive|slur|derogatory|vulgar)\b/u;
function nounVariants(buffer){
    if(digest(buffer)!==wordnetSha)throw Error('Unpinned WordNet archive');
    const files=unzipSync(buffer,{filter:file=>file.name==='wordnet31/data.noun'});
    const data=strFromU8(files['wordnet31/data.noun']),senses=new Map();
    for(const line of data.split('\n')){
        if(!/^\d{8} /u.test(line))continue;
        const [notation,gloss='']=line.split('|');
        const terms=notation.trim().split(/\s+/u),count=Number.parseInt(terms[3],16);
        const words=Array.from({length:count},(_,index)=>terms[4+index*2]).filter(word=>cleanWord.test(word));
        for(const word of words){
            const existing=senses.get(word);
            if(existing===undefined)
                senses.set(word,offensive.test(gloss)?null:words.filter(other=>other!==word));
            else senses.set(word,null);
        }
    }
    return senses;
}
export function chooseUnmasked(study,wordnet){
    const {excluded,selected:prior}=(()=>{const {selected,manifest}=confirmationManifest(study);
        return {selected,excluded:manifest.exclusionDigest};})();
    const blocked=new Set([...study.selected.filter(row=>row.split==='heldout'),...prior].map(row=>row.group));
    const initialExcluded=blocked.size;
    const spellings=new Set([...study.records.values()].flatMap(row=>row.lexical.map(term=>term.key)));
    const senses=nounVariants(wordnet), chosen=[];
    const ordered=[...study.records.values()].filter(record=>study.groups.groups.get(record.id).split==='heldout')
        .map(target=>({target,key:hash('unmasked-confirmation/'+target.iri)})).sort((a,b)=>a.key.localeCompare(b.key));
    for(const {target,key} of ordered){
        const group=study.groups.groups.get(target.id).opaque;
        if(blocked.has(group))continue;
        const source=target.lexical.find(row=>row.role==='label'&&/^[a-z][a-z ]{4,100}$/u.test(row.term)&&row.key.includes(' '));
        if(!source)continue;
        const words=source.key.split(' ');
        let phrase;
        for(let index=words.length-1;index>=0&&!phrase;index--){
            const options=senses.get(words[index])?.slice().sort((a,b)=>hash(key+'/'+a).localeCompare(hash(key+'/'+b)))??[];
            for(const replacement of options){
                const variant=words.with(index,replacement).join(' ');
                if(variant!==source.key&&!spellings.has(variant)){phrase=variant;break;}
            }
        }
        if(!phrase)continue;
        const control=target.lexical.find(row=>row.role==='alias'&&row.key!==source.key&&row.term.length<=240)??source;
        const typed=Number.parseInt(hash('unmasked-type/'+key).slice(0,4),16)%2===0;
        const requestedType=typed&&target.types.size===1?[...target.types][0]:null;
        const query=(variant,text,term)=>({split:'unmasked-confirmation',variant,group,key:hash(key+'/'+variant),source:term,
            target,phrase:text,queryKey:normalize(text),queryTokens:[...new Set(normalize(text).split(' '))],
            requestedType,form:term.role,expectedRole:'property-identity'});
        chosen.push({group,key,novel:query('novel',phrase,source),literal:query('literal',control.term,control)});
        blocked.add(group);
        if(chosen.length===200)break;
    }
    const manifest={format:'source-wordnet-unmasked-v1',release:study.store.metadata.release,wordnet:wordnetSha,
        excluded,maskedConfirmationExcluded:prior.length,totalExcluded:initialExcluded,
        families:chosen.map(row=>({group:row.group,key:row.key,novel:digest(row.novel.phrase),literal:digest(row.literal.phrase),
            typed:Boolean(row.novel.requestedType)}))};
    return {manifest,text:JSON.stringify(manifest)+'\n',selected:chosen.flatMap(row=>[row.novel,row.literal])};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    const [database,wordnet,output]=process.argv.slice(2);
    if(!database||!wordnet||!output)throw Error('Usage: node unmasked.mjs PROPERTY_SQLITE WORDNET_ZIP NEW_MANIFEST');
    const study=loadStudy(database);
    try{
        const {manifest,text}=chooseUnmasked(study,await readFile(wordnet));
        await writeFile(output,text,{flag:'wx'});
        console.log(JSON.stringify({families:manifest.families.length,excluded:manifest.totalExcluded,digest:digest(text)}));
    }finally{study.store.close();}
}
